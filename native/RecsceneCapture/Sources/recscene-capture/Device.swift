import AVFoundation
import CoreMedia
import CoreMediaIO
import Foundation

/// A USB-connected iPhone or iPad the picker can record (spec 6).
struct DeviceInfo: Codable {
    var id: String
    var name: String
    var model: String
}

enum Devices {
    /// CoreMediaIO hides iOS devices until a process opts in; this is per process and harmless to repeat.
    static func allowScreenCaptureDevices() {
        var address = CMIOObjectPropertyAddress(
            mSelector: CMIOObjectPropertySelector(kCMIOHardwarePropertyAllowScreenCaptureDevices),
            mScope: CMIOObjectPropertyScope(kCMIOObjectPropertyScopeGlobal),
            mElement: CMIOObjectPropertyElement(kCMIOObjectPropertyElementMain))
        var allow: UInt32 = 1
        CMIOObjectSetPropertyData(CMIOObjectID(kCMIOObjectSystemObject), &address, 0, nil, UInt32(MemoryLayout<UInt32>.size), &allow)
    }

    private static func discovery() -> AVCaptureDevice.DiscoverySession {
        allowScreenCaptureDevices()
        return AVCaptureDevice.DiscoverySession(deviceTypes: [.external], mediaType: .muxed, position: .unspecified)
    }

    /// iOS devices arrive as muxed external devices whose model id names iOS.
    static func all() -> [AVCaptureDevice] {
        discovery().devices.filter { $0.hasMediaType(.muxed) && ($0.modelID.localizedCaseInsensitiveContains("iOS") || $0.modelID.localizedCaseInsensitiveContains("iPhone") || $0.modelID.localizedCaseInsensitiveContains("iPad")) }
    }

    static func list() -> [DeviceInfo] {
        all().map { DeviceInfo(id: $0.uniqueID, name: $0.localizedName, model: $0.modelID) }
    }

    static func find(id: String) -> AVCaptureDevice? {
        all().first { $0.uniqueID == id }
    }
}

/// Records a connected iPhone or iPad as the screen recording (spec 6) and its
/// own audio as device.m4a (spec 19). Timing follows the camera recorder:
/// the first video frame is time zero, pauses are cut out, and audio before
/// the first frame is dropped so both files line up.
final class DeviceRecorder: NSObject, ScreenSource, AVCaptureVideoDataOutputSampleBufferDelegate, AVCaptureAudioDataOutputSampleBufferDelegate {
    private let device: AVCaptureDevice
    private let videoURL: URL
    private let audioURL: URL
    private let session = AVCaptureSession()
    private let videoOutput = AVCaptureVideoDataOutput()
    private let audioOutput = AVCaptureAudioDataOutput()
    private let queue = DispatchQueue(label: "app.recscene.capture.device")
    private var writer: AVAssetWriter?
    private var videoInput: AVAssetWriterInput?
    private var audioWriter: AVAssetWriter?
    private var audioInput: AVAssetWriterInput?
    private var base: CMTime?
    private var offset = CMTime.zero
    private var paused = false
    private var pausedAt: CMTime?
    private var lastPTS: CMTime?
    private var lastSample: CMSampleBuffer?
    private var idleTimer: DispatchSourceTimer?
    private(set) var width = 0
    private(set) var height = 0
    private(set) var frames = 0
    private(set) var audioSamples = 0
    private var audioWarned = false
    var recordsSystemAudio: Bool { false }
    var hasDeviceAudio: Bool { audioSamples > 0 }
    var onFirstFrame: ((CMTime) -> Void)?
    var onStreamError: ((Error) -> Void)?
    private var disconnectObserver: NSObjectProtocol?

    init(deviceId: String, outputDir: URL) throws {
        guard let device = Devices.find(id: deviceId) else { throw ProtocolError.unreadable("Device not found — make sure it is still connected") }
        self.device = device
        videoURL = outputDir.appendingPathComponent("screen.mov")
        audioURL = outputDir.appendingPathComponent("device.m4a")
        super.init()
        try? FileManager.default.removeItem(at: videoURL)
        try? FileManager.default.removeItem(at: audioURL)
        session.beginConfiguration()
        let input = try AVCaptureDeviceInput(device: device)
        guard session.canAddInput(input) else { throw ProtocolError.unreadable("The device cannot be opened — reconnect your device") }
        session.addInput(input)
        videoOutput.videoSettings = [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA]
        videoOutput.alwaysDiscardsLateVideoFrames = true
        videoOutput.setSampleBufferDelegate(self, queue: queue)
        guard session.canAddOutput(videoOutput) else { throw ProtocolError.unreadable("The device's screen cannot be recorded") }
        session.addOutput(videoOutput)
        audioOutput.setSampleBufferDelegate(self, queue: queue)
        if session.canAddOutput(audioOutput) { session.addOutput(audioOutput) }
        session.commitConfiguration()
        disconnectObserver = NotificationCenter.default.addObserver(forName: .AVCaptureDeviceWasDisconnected, object: device, queue: nil) { [weak self] _ in
            self?.onStreamError?(ProtocolError.unreadable("Device not found — make sure it is still connected"))
        }
    }

    deinit {
        if let disconnectObserver { NotificationCenter.default.removeObserver(disconnectObserver) }
    }

    func start() async throws {
        session.startRunning()
        guard session.isRunning else { throw ProtocolError.unreadable("The device did not start sending its screen — reconnect your device") }
        let timer = DispatchSource.makeTimerSource(queue: queue)
        timer.schedule(deadline: .now() + 1, repeating: 1)
        timer.setEventHandler { [weak self] in self?.repeatLastFrameIfIdle() }
        timer.resume()
        idleTimer = timer
    }

    func pause() {
        queue.sync {
            guard !paused else { return }
            paused = true
            pausedAt = CMClockGetTime(CMClockGetHostTimeClock())
        }
    }

    func resume() {
        queue.sync {
            guard paused, let since = pausedAt else { return }
            offset = CMTimeAdd(offset, CMTimeSubtract(CMClockGetTime(CMClockGetHostTimeClock()), since))
            paused = false
            pausedAt = nil
        }
    }

    func cancel() async {
        idleTimer?.cancel()
        session.stopRunning()
        queue.sync {
            if writer?.status == .writing { writer?.cancelWriting() }
            if audioWriter?.status == .writing { audioWriter?.cancelWriting() }
            writer = nil
            audioWriter = nil
        }
        try? FileManager.default.removeItem(at: videoURL)
        try? FileManager.default.removeItem(at: audioURL)
    }

    func stop() async throws -> Double {
        idleTimer?.cancel()
        session.stopRunning()
        return try await withCheckedThrowingContinuation { cont in
            queue.async { [self] in
                guard let writer, let videoInput, writer.status == .writing else {
                    cont.resume(throwing: ProtocolError.writer("The device sent no frames — reconnect your device"))
                    return
                }
                if let last = lastSample, let lastRaw = lastPTS {
                    let endRaw = CMClockGetTime(CMClockGetHostTimeClock())
                    if CMTimeGetSeconds(CMTimeSubtract(endRaw, lastRaw)) > 0.05, let tail = retimed(last, to: recordingTime(of: endRaw)), videoInput.isReadyForMoreMediaData, videoInput.append(tail) {
                        lastPTS = endRaw
                        frames += 1
                    }
                }
                videoInput.markAsFinished()
                let duration = (lastPTS.map { CMTimeGetSeconds(recordingTime(of: $0)) } ?? 0) * 1000
                let group = DispatchGroup()
                if let audioWriter, let audioInput, audioWriter.status == .writing {
                    audioInput.markAsFinished()
                    group.enter()
                    audioWriter.finishWriting { group.leave() }
                } else {
                    try? FileManager.default.removeItem(at: audioURL)
                }
                group.enter()
                writer.finishWriting { group.leave() }
                group.notify(queue: queue) {
                    if let error = writer.error { cont.resume(throwing: ProtocolError.writer(error.localizedDescription)) } else { cont.resume(returning: duration) }
                }
            }
        }
    }

    // MARK: Samples

    func captureOutput(_ output: AVCaptureOutput, didOutput sample: CMSampleBuffer, from connection: AVCaptureConnection) {
        if output === audioOutput { return appendAudio(sample) }
        guard !paused else { return }
        let raw = hostTime(of: sample)
        if base == nil {
            base = raw
            onFirstFrame?(raw)
        }
        guard let base, CMTimeCompare(raw, base) >= 0 else { return }
        if writer == nil {
            guard let pixels = CMSampleBufferGetImageBuffer(sample) else { return }
            width = CVPixelBufferGetWidth(pixels) & ~1
            height = CVPixelBufferGetHeight(pixels) & ~1
            do { try openWriter() } catch { onStreamError?(error); return }
        }
        guard let videoInput, videoInput.isReadyForMoreMediaData, let shifted = retimed(sample, to: recordingTime(of: raw)), videoInput.append(shifted) else { return }
        frames += 1
        lastPTS = raw
        lastSample = sample
    }

    private func appendAudio(_ sample: CMSampleBuffer) {
        guard !paused, let base else { return }
        let raw = hostTime(of: sample)
        guard CMTimeCompare(raw, base) >= 0 else { return }
        if audioWriter == nil {
            guard let format = CMSampleBufferGetFormatDescription(sample), let asbd = CMAudioFormatDescriptionGetStreamBasicDescription(format) else { return }
            do { try openAudioWriter(sampleRate: asbd.pointee.mSampleRate, channels: Int(asbd.pointee.mChannelsPerFrame)) } catch {
                if !audioWarned { Output.shared.send(.warning(message: "Device audio could not be written: \(error.localizedDescription)")) }
                audioWarned = true
                return
            }
        }
        guard let audioInput, audioInput.isReadyForMoreMediaData, let shifted = retimed(sample, to: recordingTime(of: raw)), audioInput.append(shifted) else { return }
        audioSamples += 1
    }

    private func openWriter() throws {
        let writer = try AVAssetWriter(outputURL: videoURL, fileType: .mov)
        writer.movieFragmentInterval = CMTime(seconds: 1, preferredTimescale: 600)
        let input = AVAssetWriterInput(mediaType: .video, outputSettings: [
            AVVideoCodecKey: AVVideoCodecType.h264,
            AVVideoWidthKey: width,
            AVVideoHeightKey: height,
            AVVideoCompressionPropertiesKey: [
                AVVideoAverageBitRateKey: max(8_000_000, width * height * 6),
                AVVideoExpectedSourceFrameRateKey: 60,
                AVVideoMaxKeyFrameIntervalKey: 120,
                AVVideoProfileLevelKey: AVVideoProfileLevelH264HighAutoLevel
            ]
        ])
        input.expectsMediaDataInRealTime = true
        writer.add(input)
        guard writer.startWriting() else { throw ProtocolError.writer(writer.error?.localizedDescription ?? "device writer failed") }
        writer.startSession(atSourceTime: .zero)
        self.writer = writer
        self.videoInput = input
    }

    private func openAudioWriter(sampleRate: Double, channels: Int) throws {
        let writer = try AVAssetWriter(outputURL: audioURL, fileType: .m4a)
        let input = AVAssetWriterInput(mediaType: .audio, outputSettings: [
            AVFormatIDKey: kAudioFormatMPEG4AAC,
            AVSampleRateKey: sampleRate > 0 ? sampleRate : 48_000,
            AVNumberOfChannelsKey: max(1, min(2, channels)),
            AVEncoderBitRateKey: 192_000
        ])
        input.expectsMediaDataInRealTime = true
        writer.add(input)
        guard writer.startWriting() else { throw ProtocolError.writer(writer.error?.localizedDescription ?? "device audio writer failed") }
        writer.startSession(atSourceTime: .zero)
        audioWriter = writer
        audioInput = input
    }

    private func recordingTime(of raw: CMTime) -> CMTime {
        CMTimeSubtract(CMTimeSubtract(raw, base ?? raw), offset)
    }

    private func hostTime(of sample: CMSampleBuffer) -> CMTime {
        let pts = CMSampleBufferGetPresentationTimeStamp(sample)
        if let clock = session.synchronizationClock, clock != CMClockGetHostTimeClock() {
            return CMSyncConvertTime(pts, from: clock, to: CMClockGetHostTimeClock())
        }
        return pts
    }

    private func repeatLastFrameIfIdle() {
        guard !paused, writer?.status == .writing, let videoInput, let last = lastSample, let lastRaw = lastPTS else { return }
        let now = CMClockGetTime(CMClockGetHostTimeClock())
        guard CMTimeGetSeconds(CMTimeSubtract(now, lastRaw)) >= 1, let tail = retimed(last, to: recordingTime(of: now)), videoInput.isReadyForMoreMediaData, videoInput.append(tail) else { return }
        lastPTS = now
        frames += 1
    }

    /// The same samples at a new presentation time; the per-sample duration is kept, so audio buffers stay intact.
    private func retimed(_ sample: CMSampleBuffer, to pts: CMTime) -> CMSampleBuffer? {
        var original = CMSampleTimingInfo()
        CMSampleBufferGetSampleTimingInfo(sample, at: 0, timingInfoOut: &original)
        var timing = CMSampleTimingInfo(duration: original.duration.isValid && original.duration.value > 0 ? original.duration : CMTime(value: 1, timescale: 60), presentationTimeStamp: pts, decodeTimeStamp: .invalid)
        var copy: CMSampleBuffer?
        let status = CMSampleBufferCreateCopyWithNewTiming(allocator: kCFAllocatorDefault, sampleBuffer: sample, sampleTimingEntryCount: 1, sampleTimingArray: &timing, sampleBufferOut: &copy)
        return status == noErr ? copy : nil
    }
}

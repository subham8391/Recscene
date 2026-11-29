import CoreMedia
import Foundation

/// What a Session needs from whatever writes screen.mov: the display recorder or a connected device (spec 6).
protocol ScreenSource: AnyObject {
    var width: Int { get }
    var height: Int { get }
    var frames: Int { get }
    var recordsSystemAudio: Bool { get }
    var onFirstFrame: ((CMTime) -> Void)? { get set }
    var onStreamError: ((Error) -> Void)? { get set }
    func start() async throws
    func pause()
    func resume()
    func cancel() async
    func stop() async throws -> Double
}

extension Recorder: ScreenSource {}

/// One recording: the screen recorder, event recorder and optional microphone, plus the files they produce.
final class Session {
    let outputDir: URL
    private let recorder: ScreenSource
    private let events: EventRecorder
    /// Spec 6: a device recording has no clicks, cursor or keys to record.
    private let recordsEvents: Bool
    private let deviceRecorder: DeviceRecorder?
    private let microphone: Microphone?
    private let camera: Camera?
    private let clock = SessionClock()

    init(options: StartOptions) async throws {
        outputDir = URL(fileURLWithPath: options.outputDir, isDirectory: true)
        try FileManager.default.createDirectory(at: outputDir, withIntermediateDirectories: true)
        let screenURL = outputDir.appendingPathComponent("screen.mov")
        try? FileManager.default.removeItem(at: screenURL)
        if case .device(let id) = options.target {
            // Spec 6: a connected device is read through AVFoundation, which needs the camera permission.
            let status = await Permissions.camera(request: true)
            guard status == "granted" else { throw ProtocolError.permission("camera") }
            let device = try DeviceRecorder(deviceId: id, outputDir: outputDir)
            deviceRecorder = device
            recorder = device
            events = EventRecorder(region: .zero, clock: clock)
            recordsEvents = false
        } else {
            let resolved = try await Targets.resolve(options.target, excludingProcessIds: options.excludeProcessIds, audioBundleIds: options.systemAudio ? options.audioBundleIds : [])
            deviceRecorder = nil
            recorder = try Recorder(resolved: resolved, options: options, outputURL: screenURL)
            events = EventRecorder(region: resolved.region, clock: clock)
            recordsEvents = true
        }
        if options.mic {
            let status = await Permissions.microphone(request: true)
            guard status == "granted" else { throw ProtocolError.permission("microphone") }
            let micURL = outputDir.appendingPathComponent("mic.m4a")
            try? FileManager.default.removeItem(at: micURL)
            microphone = try Microphone(url: micURL, autoGain: options.micAutoGain, enhance: options.micEnhance)
        } else {
            microphone = nil
        }
        if let cameraId = options.camera {
            let status = await Permissions.camera(request: true)
            guard status == "granted" else { throw ProtocolError.permission("camera") }
            camera = try Camera(deviceId: cameraId, maxHeight: options.cameraMaxHeight, outputURL: outputDir.appendingPathComponent("camera.mov"))
        } else {
            camera = nil
        }
        recorder.onFirstFrame = { [clock, camera] pts in
            clock.start(at: CMTimeGetSeconds(pts))
            camera?.align(to: pts)
        }
        recorder.onStreamError = { error in
            Output.shared.send(.error(code: "stream", message: error.localizedDescription))
        }
    }

    var width: Int { recorder.width }
    var height: Int { recorder.height }

    func start() async throws {
        if recordsEvents { events.start() }
        try microphone?.start()
        camera?.start()
        try await recorder.start()
    }

    func pause() throws -> OutEvent {
        guard let t = clock.pause(at: ProcessInfo.processInfo.systemUptime) else { throw ProtocolError.alreadyPaused }
        recorder.pause()
        microphone?.pause()
        camera?.pause()
        return .paused(timeMs: t * 1000)
    }

    func resume() throws -> OutEvent {
        guard let t = clock.resume(at: ProcessInfo.processInfo.systemUptime) else { throw ProtocolError.notPaused }
        recorder.resume()
        microphone?.resume()
        camera?.resume()
        return .resumed(timeMs: t * 1000)
    }

    func mark(kind: String) -> OutEvent {
        .marked(kind: kind, timeMs: (clock.now() ?? 0) * 1000)
    }

    /// Stops and deletes everything this session wrote (specs 23–24).
    func cancel() async -> OutEvent {
        microphone?.discard()
        camera?.cancel()
        await recorder.cancel()
        _ = events.stop()
        for name in ["screen.mov", "mic.m4a", "camera.mov", "device.m4a", "events.json"] {
            try? FileManager.default.removeItem(at: outputDir.appendingPathComponent(name))
        }
        return .cancelled
    }

    func stop() async throws -> OutEvent {
        if clock.isPaused { _ = try? resume() }
        microphone?.stop()
        let cameraMs = await camera?.stop()
        let durationMs = try await recorder.stop()
        let eventsFile = events.stop()
        let eventsURL = outputDir.appendingPathComponent("events.json")
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys]
        try encoder.encode(eventsFile).write(to: eventsURL)
        var micOffsetMs: Double?
        if let microphone, let offset = clock.time(at: microphone.startedAt) {
            micOffsetMs = offset * 1000
        } else if let microphone, clock.isStarted {
            micOffsetMs = -((clock.now() ?? 0) - (ProcessInfo.processInfo.systemUptime - microphone.startedAt)) * 1000
        }
        return .stopped(
            durationMs: durationMs,
            files: StoppedFiles(
                screen: outputDir.appendingPathComponent("screen.mov").path,
                events: eventsURL.path,
                mic: microphone == nil ? nil : outputDir.appendingPathComponent("mic.m4a").path,
                camera: cameraMs == nil ? nil : outputDir.appendingPathComponent("camera.mov").path,
                deviceAudio: deviceRecorder?.hasDeviceAudio == true ? outputDir.appendingPathComponent("device.m4a").path : nil),
            micOffsetMs: micOffsetMs,
            frames: recorder.frames,
            cameraWidth: cameraMs == nil ? nil : camera?.width,
            cameraHeight: cameraMs == nil ? nil : camera?.height,
            systemAudio: recorder.recordsSystemAudio)
    }
}

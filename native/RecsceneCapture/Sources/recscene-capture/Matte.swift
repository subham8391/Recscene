import AVFoundation
import CoreMedia
import CoreVideo
import Foundation
import Vision

/// Spec 285: a person matte of the webcam video, written as a grey H.264 movie with the same timing.
enum Matte {
    static func run(path: String, output: String) async throws -> Int {
        try await withCheckedThrowingContinuation { (cont: CheckedContinuation<Int, Error>) in
            DispatchQueue.global(qos: .userInitiated).async {
                do { cont.resume(returning: try runBlocking(path: path, output: output)) } catch { cont.resume(throwing: error) }
            }
        }
    }

    private static func runBlocking(path: String, output: String) throws -> Int {
        let asset = AVURLAsset(url: URL(fileURLWithPath: path))
        let sem = DispatchSemaphore(value: 0)
        var tracks: [AVAssetTrack] = []
        var loadError: Error?
        asset.loadTracks(withMediaType: .video) { t, e in tracks = t ?? []; loadError = e; sem.signal() }
        sem.wait()
        if let loadError { throw loadError }
        guard let track = tracks.first else { throw ProtocolError.unreadable("No video track in \(path)") }
        let reader = try AVAssetReader(asset: asset)
        let readerOutput = AVAssetReaderTrackOutput(track: track, outputSettings: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA])
        readerOutput.alwaysCopiesSampleData = false
        reader.add(readerOutput)
        guard reader.startReading() else { throw ProtocolError.unreadable(reader.error?.localizedDescription ?? "cannot read \(path)") }

        let target = URL(fileURLWithPath: output)
        try? FileManager.default.removeItem(at: target)
        var writer: AVAssetWriter?
        var input: AVAssetWriterInput?
        var adaptor: AVAssetWriterInputPixelBufferAdaptor?
        var frames = 0
        let request = VNGeneratePersonSegmentationRequest()
        request.qualityLevel = .balanced
        request.outputPixelFormat = kCVPixelFormatType_OneComponent8
        while let sample = readerOutput.copyNextSampleBuffer() {
            guard let pixels = CMSampleBufferGetImageBuffer(sample) else { continue }
            let pts = CMSampleBufferGetPresentationTimeStamp(sample)
            let handler = VNImageRequestHandler(cvPixelBuffer: pixels, orientation: .up)
            try? handler.perform([request])
            guard let mask = request.results?.first?.pixelBuffer else { continue }
            let w = CVPixelBufferGetWidth(mask)
            let h = CVPixelBufferGetHeight(mask)
            if writer == nil {
                let wr = try AVAssetWriter(outputURL: target, fileType: .mov)
                let inp = AVAssetWriterInput(mediaType: .video, outputSettings: [AVVideoCodecKey: AVVideoCodecType.h264, AVVideoWidthKey: w & ~1, AVVideoHeightKey: h & ~1])
                inp.expectsMediaDataInRealTime = false
                let ad = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: inp, sourcePixelBufferAttributes: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA, kCVPixelBufferWidthKey as String: w & ~1, kCVPixelBufferHeightKey as String: h & ~1])
                wr.add(inp)
                guard wr.startWriting() else { throw ProtocolError.writer(wr.error?.localizedDescription ?? "matte writer failed") }
                wr.startSession(atSourceTime: pts)
                writer = wr; input = inp; adaptor = ad
            }
            guard let input, let adaptor, let pool = adaptor.pixelBufferPool else { continue }
            while !input.isReadyForMoreMediaData { usleep(2000) }
            var out: CVPixelBuffer?
            CVPixelBufferPoolCreatePixelBuffer(nil, pool, &out)
            guard let grey = out else { continue }
            CVPixelBufferLockBaseAddress(mask, .readOnly)
            CVPixelBufferLockBaseAddress(grey, [])
            let src = CVPixelBufferGetBaseAddress(mask)!.assumingMemoryBound(to: UInt8.self)
            let srcStride = CVPixelBufferGetBytesPerRow(mask)
            let dst = CVPixelBufferGetBaseAddress(grey)!.assumingMemoryBound(to: UInt8.self)
            let dstStride = CVPixelBufferGetBytesPerRow(grey)
            let ow = CVPixelBufferGetWidth(grey), oh = CVPixelBufferGetHeight(grey)
            for y in 0..<oh {
                for x in 0..<ow {
                    let v = src[y * srcStride + x]
                    let o = y * dstStride + x * 4
                    dst[o] = v; dst[o + 1] = v; dst[o + 2] = v; dst[o + 3] = 255
                }
            }
            CVPixelBufferUnlockBaseAddress(grey, [])
            CVPixelBufferUnlockBaseAddress(mask, .readOnly)
            if adaptor.append(grey, withPresentationTime: pts) { frames += 1 }
        }
        reader.cancelReading()
        guard let writer, let input else { throw ProtocolError.unreadable("No person found in the webcam video") }
        input.markAsFinished()
        let done = DispatchSemaphore(value: 0)
        writer.finishWriting { done.signal() }
        done.wait()
        if let error = writer.error { throw ProtocolError.writer("Matte finish failed: \(error.localizedDescription)") }
        return frames
    }
}

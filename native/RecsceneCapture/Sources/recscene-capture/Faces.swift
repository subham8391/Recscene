import AVFoundation
import CoreMedia
import Foundation
import Vision

/// Face tracking (Camera board): the largest face in a video, sampled at 5 fps with Vision on device.
enum Faces {
    struct Sample: Codable {
        var timeMs: Double
        /// Fractions of the frame, top-left origin.
        var x: Double, y: Double, width: Double, height: Double
    }

    static func run(path: String, fps: Double = 5) async throws -> [Sample] {
        let asset = AVURLAsset(url: URL(fileURLWithPath: path))
        guard let track = try await asset.loadTracks(withMediaType: .video).first else { throw ProtocolError.unreadable("No video track in \(path)") }
        let reader = try AVAssetReader(asset: asset)
        let output = AVAssetReaderTrackOutput(track: track, outputSettings: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA])
        output.alwaysCopiesSampleData = false
        reader.add(output)
        guard reader.startReading() else { throw ProtocolError.unreadable(reader.error?.localizedDescription ?? "cannot read \(path)") }
        var samples: [Sample] = []
        var nextMs = 0.0
        let stepMs = 1000 / fps
        while let sample = output.copyNextSampleBuffer() {
            let ms = CMTimeGetSeconds(CMSampleBufferGetPresentationTimeStamp(sample)) * 1000
            if ms + 0.5 < nextMs { continue }
            nextMs = ms + stepMs
            guard let pixels = CMSampleBufferGetImageBuffer(sample) else { continue }
            let request = VNDetectFaceRectanglesRequest()
            let handler = VNImageRequestHandler(cvPixelBuffer: pixels, orientation: .up)
            try? handler.perform([request])
            guard let face = (request.results ?? []).max(by: { $0.boundingBox.width * $0.boundingBox.height < $1.boundingBox.width * $1.boundingBox.height }) else { continue }
            let b = face.boundingBox // normalised, origin bottom-left
            samples.append(Sample(timeMs: ms, x: b.origin.x, y: 1 - b.origin.y - b.height, width: b.width, height: b.height))
        }
        reader.cancelReading()
        return samples
    }
}

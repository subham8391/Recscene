import AVFoundation
import Foundation
import whisper

/// Spec 205: transcription with whisper.cpp on this Mac (Metal on Apple silicon).
/// The app downloads the ggml model first; nothing leaves the machine.
enum Whisper {
    /// The progress callback is a C function pointer, so the handler lives here while a run is on.
    private static var onProgress: ((Double) -> Void)?

    static func run(path: String, model: String, language: String?, prompt: String?, progress: @escaping (Double) -> Void) async throws -> (language: String, words: [TranscriptWord]) {
        let samples = try loadSamples(path: path)
        guard !samples.isEmpty else { return (language ?? "en", []) }
        // A silent track (a muted or unplugged mic) makes Whisper invent a whole dialogue; below -60 dBFS RMS there is no speech to find.
        guard rmsDecibels(samples) > silenceFloorDb else { return (language ?? "en", []) }
        return try await Task.detached(priority: .userInitiated) {
            var cparams = whisper_context_default_params()
            cparams.use_gpu = true
            guard let ctx = whisper_init_from_file_with_params(model, cparams) else { throw ProtocolError.unreadable("The Whisper model could not be loaded") }
            defer { whisper_free(ctx) }
            var params = whisper_full_default_params(WHISPER_SAMPLING_GREEDY)
            params.n_threads = Int32(max(2, min(8, ProcessInfo.processInfo.activeProcessorCount - 2)))
            params.print_progress = false
            params.print_realtime = false
            params.print_special = false
            params.print_timestamps = false
            params.token_timestamps = true
            params.max_len = 1
            params.split_on_word = true
            params.suppress_blank = true
            params.no_speech_thold = 0.6
            let lang = strdup((language?.isEmpty == false ? language : nil) ?? "auto")
            defer { free(lang) }
            params.language = UnsafePointer(lang)
            var promptC: UnsafeMutablePointer<CChar>?
            if let prompt, !prompt.trimmingCharacters(in: .whitespaces).isEmpty { promptC = strdup(prompt) }
            defer { free(promptC) }
            params.initial_prompt = promptC.map { UnsafePointer($0) }
            onProgress = progress
            params.progress_callback = { _, _, value, _ in Whisper.onProgress?(Double(value) / 100) }
            defer { onProgress = nil }
            let status = samples.withUnsafeBufferPointer { whisper_full(ctx, params, $0.baseAddress, Int32($0.count)) }
            guard status == 0 else { throw ProtocolError.unreadable("Whisper failed with status \(status)") }
            var words: [TranscriptWord] = []
            let n = whisper_full_n_segments(ctx)
            for i in 0..<n {
                // Segments the model itself rates as probably not speech (room tone, music) are left out.
                guard whisper_full_get_segment_no_speech_prob(ctx, i) < noSpeechLimit else { continue }
                guard let c = whisper_full_get_segment_text(ctx, i) else { continue }
                let text = String(cString: c).trimmingCharacters(in: .whitespacesAndNewlines)
                guard !text.isEmpty else { continue }
                let t0 = Double(whisper_full_get_segment_t0(ctx, i)) * 10
                let t1 = Double(whisper_full_get_segment_t1(ctx, i)) * 10
                words.append(TranscriptWord(text: text, startMs: t0, endMs: max(t0, t1)))
            }
            let detected = whisper_full_lang_id(ctx)
            let code = detected >= 0 ? String(cString: whisper_lang_str(detected)) : (language ?? "en")
            return (code, words)
        }.value
    }

    static let silenceFloorDb: Float = -60
    static let noSpeechLimit: Float = 0.6

    /// The track's RMS level in dBFS; -60 and below is silence for a microphone.
    static func rmsDecibels(_ samples: [Float]) -> Float {
        guard !samples.isEmpty else { return -120 }
        var sum: Double = 0
        for s in samples { sum += Double(s) * Double(s) }
        let rms = (sum / Double(samples.count)).squareRoot()
        return rms > 0 ? Float(20 * log10(rms)) : -120
    }

    /// 16 kHz mono float samples, which is what whisper.cpp expects.
    private static func loadSamples(path: String) throws -> [Float] {
        let file = try AVAudioFile(forReading: URL(fileURLWithPath: path))
        guard let target = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: 16_000, channels: 1, interleaved: false),
              let converter = AVAudioConverter(from: file.processingFormat, to: target) else { throw ProtocolError.unreadable("The microphone file cannot be converted") }
        let frames = AVAudioFrameCount(file.length)
        guard frames > 0, let input = AVAudioPCMBuffer(pcmFormat: file.processingFormat, frameCapacity: frames) else { return [] }
        try file.read(into: input)
        let outFrames = AVAudioFrameCount(Double(frames) * 16_000 / file.processingFormat.sampleRate) + 1024
        guard let output = AVAudioPCMBuffer(pcmFormat: target, frameCapacity: outFrames) else { return [] }
        var consumed = false
        var error: NSError?
        converter.convert(to: output, error: &error) { _, status in
            if consumed { status.pointee = .endOfStream; return nil }
            consumed = true
            status.pointee = .haveData
            return input
        }
        if let error { throw ProtocolError.unreadable(error.localizedDescription) }
        guard let data = output.floatChannelData else { return [] }
        return Array(UnsafeBufferPointer(start: data[0], count: Int(output.frameLength)))
    }
}

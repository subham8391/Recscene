import AppKit
import Foundation

let version = "0.1.0"
var session: Session?
let output = Output.shared

func handle(_ command: Command) async {
    do {
        switch command {
        case .ping:
            output.send(.pong(version: version))
        case .permissions(let request):
            output.send(.permissions(await Permissions.current(request: request)))
        case .list:
            output.send(try await Targets.list())
        case .cameras:
            output.send(.cameras(Camera.list()))
        case .devices:
            output.send(.devices(Devices.list()))
        case .start(let options):
            guard session == nil else { throw ProtocolError.alreadyRecording }
            let s = try await Session(options: options)
            try await s.start()
            session = s
            output.send(.started(outputDir: s.outputDir.path, width: s.width, height: s.height))
        case .stop:
            guard let s = session else { throw ProtocolError.notRecording }
            session = nil
            output.send(try await s.stop())
        case .pause:
            guard let s = session else { throw ProtocolError.notRecording }
            output.send(try s.pause())
        case .resume:
            guard let s = session else { throw ProtocolError.notRecording }
            output.send(try s.resume())
        case .mark(let kind):
            guard let s = session else { throw ProtocolError.notRecording }
            output.send(s.mark(kind: kind))
        case .cancel:
            guard let s = session else { throw ProtocolError.notRecording }
            session = nil
            output.send(await s.cancel())
        case .probe(let path):
            let info = try await Media.probe(path: path)
            output.send(.probed(durationMs: info.durationMs, width: info.width, height: info.height, hasAudio: info.hasAudio))
        case let .mux(video, audio, outputPath, container):
            let ms = try await Media.mux(video: video, audio: audio, output: outputPath, container: container)
            output.send(.muxed(output: outputPath, durationMs: ms))
        case let .encode(pipe, width, height, fps, codec, outputPath):
            guard codec == "prores422hq" else { throw ProtocolError.badCommand("unknown codec \(codec)") }
            let r = try await Media.encodeProRes(pipe: pipe, width: width, height: height, fps: fps, output: outputPath)
            output.send(.encoded(output: outputPath, durationMs: r.durationMs, frames: r.frames))
        case let .transcribe(path, locale):
            let r = try await Transcribe.run(path: path, locale: locale)
            output.send(.transcribed(language: r.language, words: r.words))
        case let .transcribeWhisper(path, model, language, prompt):
            let r = try await Whisper.run(path: path, model: model, language: language, prompt: prompt) { output.send(.progress(task: "transcribing", value: $0)) }
            output.send(.transcribed(language: r.language, words: r.words))
        case .speechLocales:
            output.send(.speechLocales(await Transcribe.supportedLocales()))
        case .faces(let path):
            output.send(.faces(try await Faces.run(path: path)))
        case let .matte(path, outputPath):
            let frames = try await Matte.run(path: path, output: outputPath)
            output.send(.matted(output: outputPath, frames: frames))
        case let .importVideo(path, outputPath):
            let (info, converted) = try await Media.importVideo(path: path, output: outputPath)
            output.send(.imported(output: outputPath, durationMs: info.durationMs, width: info.width, height: info.height, converted: converted))
        }
    } catch {
        output.error(error)
    }
}

// Commands arrive one per line on stdin; they run in order on the main queue so
// the CGEvent tap and ScreenCaptureKit callbacks share the main run loop.
let reader = Thread {
    while let line = readLine(strippingNewline: true) {
        let trimmed = line.trimmingCharacters(in: .whitespaces)
        if trimmed.isEmpty { continue }
        let parsed: Command
        do { parsed = try Command.parse(trimmed) } catch { output.error(error); continue }
        let done = DispatchSemaphore(value: 0)
        Task { @MainActor in
            await handle(parsed)
            done.signal()
        }
        done.wait()
    }
    // stdin closed: stop any recording, then exit.
    let done = DispatchSemaphore(value: 0)
    Task { @MainActor in
        if let s = session { session = nil; output.send((try? await s.stop()) ?? .warning(message: "recording stopped without a file")) }
        done.signal()
    }
    done.wait()
    exit(0)
}
reader.start()
// An NSApplication (never shown in the Dock) is needed for global NSEvent monitors to deliver events.
let app = NSApplication.shared
app.setActivationPolicy(.prohibited)
app.run()

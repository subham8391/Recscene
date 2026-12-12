import Foundation

// MARK: - Commands (stdin, one JSON object per line)

enum CaptureTarget: Codable {
    case display(id: UInt32)
    case window(id: UInt32)
    /// A rectangle in points, relative to the top-left corner of the given display.
    case area(displayId: UInt32, x: Double, y: Double, width: Double, height: Double)
    /// Spec 6: a USB-connected iPhone or iPad from the `devices` command.
    case device(id: String)

    private enum CodingKeys: String, CodingKey { case kind, id, displayId, x, y, width, height }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        switch try c.decode(String.self, forKey: .kind) {
        case "display": self = .display(id: try c.decode(UInt32.self, forKey: .id))
        case "window": self = .window(id: try c.decode(UInt32.self, forKey: .id))
        case "device": self = .device(id: try c.decode(String.self, forKey: .id))
        case "area":
            self = .area(
                displayId: try c.decode(UInt32.self, forKey: .displayId),
                x: try c.decode(Double.self, forKey: .x),
                y: try c.decode(Double.self, forKey: .y),
                width: try c.decode(Double.self, forKey: .width),
                height: try c.decode(Double.self, forKey: .height))
        case let other: throw ProtocolError.badCommand("unknown target kind \(other)")
        }
    }

    func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        switch self {
        case .display(let id):
            try c.encode("display", forKey: .kind); try c.encode(id, forKey: .id)
        case .window(let id):
            try c.encode("window", forKey: .kind); try c.encode(id, forKey: .id)
        case .device(let id):
            try c.encode("device", forKey: .kind); try c.encode(id, forKey: .id)
        case let .area(displayId, x, y, width, height):
            try c.encode("area", forKey: .kind)
            try c.encode(displayId, forKey: .displayId)
            try c.encode(x, forKey: .x); try c.encode(y, forKey: .y)
            try c.encode(width, forKey: .width); try c.encode(height, forKey: .height)
        }
    }
}

struct StartOptions: Codable {
    var target: CaptureTarget
    var outputDir: String
    var mic = false
    var systemAudio = false
    var fps = 60
    var showCursor = false
    /// "h264" (default) or "hevc".
    var codec = "h264"
    /// Processes whose windows are left out of a display or area capture (the app's own overlays).
    var excludeProcessIds: [Int32] = []
    /// Spec 18: record system audio from these apps only (bundle ids); empty means every app.
    var audioBundleIds: [String] = []
    /// Spec 15: automatic gain control on the microphone (default on).
    var micAutoGain = true
    /// Spec 16: voice processing (noise suppression) while recording the microphone.
    var micEnhance = false
    /// Spec 8: a camera uniqueID from the `cameras` command, or "default"; nil records no camera.
    var camera: String?
    /// Spec 10: the camera is recorded at the tallest format at or under this height.
    var cameraMaxHeight = 1080

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        target = try c.decode(CaptureTarget.self, forKey: .target)
        outputDir = try c.decode(String.self, forKey: .outputDir)
        mic = try c.decodeIfPresent(Bool.self, forKey: .mic) ?? false
        systemAudio = try c.decodeIfPresent(Bool.self, forKey: .systemAudio) ?? false
        fps = try c.decodeIfPresent(Int.self, forKey: .fps) ?? 60
        showCursor = try c.decodeIfPresent(Bool.self, forKey: .showCursor) ?? false
        codec = try c.decodeIfPresent(String.self, forKey: .codec) ?? "h264"
        excludeProcessIds = try c.decodeIfPresent([Int32].self, forKey: .excludeProcessIds) ?? []
        audioBundleIds = try c.decodeIfPresent([String].self, forKey: .audioBundleIds) ?? []
        micAutoGain = try c.decodeIfPresent(Bool.self, forKey: .micAutoGain) ?? true
        micEnhance = try c.decodeIfPresent(Bool.self, forKey: .micEnhance) ?? false
        camera = try c.decodeIfPresent(String.self, forKey: .camera)
        cameraMaxHeight = try c.decodeIfPresent(Int.self, forKey: .cameraMaxHeight) ?? 1080
    }
}

enum Command {
    case ping
    case permissions(request: Bool)
    case list
    /// Lists the webcams (spec 8).
    case cameras
    /// Lists USB-connected iPhones and iPads (spec 6).
    case devices
    case start(StartOptions)
    case stop
    case pause
    case resume
    case mark(kind: String)
    case cancel
    /// Reads duration and size of a video file (recovery, import).
    case probe(path: String)
    /// Copies or converts a video or GIF into `output` as H.264 .mov.
    case importVideo(path: String, output: String)
    /// Writes `output` (.mp4) with the video track of `video` passed through and `audio` (.wav) encoded as AAC.
    case mux(video: String, audio: String?, output: String, container: String)
    /// ProRes export: raw BGRA frames arrive on a named pipe and are written with AVAssetWriter.
    case encode(pipe: String, width: Int, height: Int, fps: Int, codec: String, output: String)
    /// Spec 206: transcribes an audio file on device; `locale` like "en-US" or nil.
    case transcribe(path: String, locale: String?)
    /// Spec 205: transcribes with a downloaded whisper.cpp ggml model; `language` is a Whisper code like "en" or nil for auto.
    case transcribeWhisper(path: String, model: String, language: String?, prompt: String?)
    /// The locales the speech model supports.
    case speechLocales
    /// Face tracking: the largest face per sample at 5 fps.
    case faces(path: String)
    /// Spec 285: a person matte of a video as a grey movie.
    case matte(path: String, output: String)

    static func parse(_ line: String) throws -> Command {
        guard let data = line.data(using: .utf8) else { throw ProtocolError.badCommand("not utf-8") }
        let decoder = JSONDecoder()
        struct Head: Decodable { let cmd: String }
        let head = try decoder.decode(Head.self, from: data)
        switch head.cmd {
        case "ping": return .ping
        case "list": return .list
        case "cameras": return .cameras
        case "devices": return .devices
        case "stop": return .stop
        case "pause": return .pause
        case "resume": return .resume
        case "cancel": return .cancel
        case "probe":
            struct P: Decodable { let path: String }
            return .probe(path: try decoder.decode(P.self, from: data).path)
        case "import":
            struct I: Decodable { let path: String; let output: String }
            let i = try decoder.decode(I.self, from: data)
            return .importVideo(path: i.path, output: i.output)
        case "mux":
            struct M: Decodable { let video: String; let audio: String?; let output: String; let container: String? }
            let m = try decoder.decode(M.self, from: data)
            return .mux(video: m.video, audio: m.audio, output: m.output, container: m.container ?? "mp4")
        case "encode":
            struct E: Decodable { let pipe: String; let width: Int; let height: Int; let fps: Int; let codec: String?; let output: String }
            let e = try decoder.decode(E.self, from: data)
            return .encode(pipe: e.pipe, width: e.width, height: e.height, fps: e.fps, codec: e.codec ?? "prores422hq", output: e.output)
        case "transcribe":
            struct T: Decodable { let path: String; let locale: String? }
            let t = try decoder.decode(T.self, from: data)
            return .transcribe(path: t.path, locale: t.locale)
        case "transcribe-whisper":
            struct W: Decodable { let path: String; let model: String; let language: String?; let prompt: String? }
            let w = try decoder.decode(W.self, from: data)
            return .transcribeWhisper(path: w.path, model: w.model, language: w.language, prompt: w.prompt)
        case "speechLocales": return .speechLocales
        case "faces":
            struct F: Decodable { let path: String }
            return .faces(path: try decoder.decode(F.self, from: data).path)
        case "matte":
            struct M: Decodable { let path: String; let output: String }
            let m = try decoder.decode(M.self, from: data)
            return .matte(path: m.path, output: m.output)
        case "mark":
            struct M: Decodable { let kind: String? }
            return .mark(kind: try decoder.decode(M.self, from: data).kind ?? "marker")
        case "permissions":
            struct P: Decodable { let request: Bool? }
            return .permissions(request: try decoder.decode(P.self, from: data).request ?? false)
        case "start": return .start(try decoder.decode(StartOptions.self, from: data))
        case let other: throw ProtocolError.badCommand("unknown command \(other)")
        }
    }
}

enum ProtocolError: Error, LocalizedError {
    case badCommand(String)
    case notRecording
    case alreadyRecording
    case notPaused
    case alreadyPaused
    case targetNotFound
    case permission(String)
    case writer(String)
    case unreadable(String)

    var code: String {
        switch self {
        case .badCommand: return "bad-command"
        case .notRecording: return "not-recording"
        case .alreadyRecording: return "already-recording"
        case .notPaused: return "not-paused"
        case .alreadyPaused: return "already-paused"
        case .targetNotFound: return "target-not-found"
        case .permission(let which): return "permission-\(which)"
        case .writer: return "writer"
        case .unreadable: return "unreadable"
        }
    }

    var errorDescription: String? {
        switch self {
        case .badCommand(let m): return "Bad command: \(m)"
        case .notRecording: return "Nothing is being recorded"
        case .alreadyRecording: return "A recording is already running"
        case .notPaused: return "Cannot resume recording: it is not paused"
        case .alreadyPaused: return "Cannot pause recording: it is already paused"
        case .targetNotFound: return "The display or window to record was not found"
        case .permission(let which): return "Missing \(which) permission"
        case .writer(let m): return "Could not write the recording: \(m)"
        case .unreadable(let m): return m
        }
    }
}

// MARK: - Events (stdout, one JSON object per line)

struct DisplayInfo: Codable {
    var id: UInt32
    var x: Double, y: Double, width: Double, height: Double
    var scale: Double
    var isMain: Bool
}

/// Spec 18: a running app the system-audio picker can choose.
struct AppInfo: Codable {
    var pid: Int32
    var name: String
    var bundleId: String
}

struct WindowInfo: Codable {
    var id: UInt32
    /// False for a window on another Space or minimised; the picker lists those after the visible ones.
    var onScreen: Bool = true
    var title: String
    var app: String
    var bundleId: String
    var pid: Int32
    var x: Double, y: Double, width: Double, height: Double
}

struct PermissionsInfo: Codable {
    var screen: Bool
    var inputMonitoring: Bool
    var accessibility: Bool
    var microphone: String
    var camera: String
}

struct StoppedFiles: Codable {
    var screen: String
    var events: String
    var mic: String?
    var camera: String?
    /// Spec 19: the iPhone or iPad's own audio, for device recordings.
    var deviceAudio: String?
}

/// Everything the helper prints. `event` is the discriminator.
enum OutEvent: Encodable {
    case pong(version: String)
    case permissions(PermissionsInfo)
    case targets(displays: [DisplayInfo], windows: [WindowInfo], apps: [AppInfo])
    case cameras([CameraInfo])
    case devices([DeviceInfo])
    case started(outputDir: String, width: Int, height: Int)
    case stopped(durationMs: Double, files: StoppedFiles, micOffsetMs: Double?, frames: Int, cameraWidth: Int?, cameraHeight: Int?, systemAudio: Bool)
    case paused(timeMs: Double)
    case resumed(timeMs: Double)
    case marked(kind: String, timeMs: Double)
    case cancelled
    case probed(durationMs: Double, width: Int, height: Int, hasAudio: Bool)
    case imported(output: String, durationMs: Double, width: Int, height: Int, converted: Bool)
    case muxed(output: String, durationMs: Double)
    case encoded(output: String, durationMs: Double, frames: Int)
    case transcribed(language: String, words: [TranscriptWord])
    case speechLocales([String])
    case faces([Faces.Sample])
    case matted(output: String, frames: Int)
    /// A long command's progress, 0–1; sent between a command and its answer like a warning.
    case progress(task: String, value: Double)
    case warning(message: String)
    case error(code: String, message: String)

    private enum CodingKeys: String, CodingKey {
        case event, version, screen, inputMonitoring, accessibility, microphone, displays, windows, outputDir, width, height
        case durationMs, files, micOffsetMs, frames, message, code, timeMs, kind, hasAudio, output, converted
        case camera, cameras, cameraWidth, cameraHeight, devices
        case language, words, locales
        case apps, systemAudio, samples, task, value
    }

    func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        switch self {
        case .pong(let version):
            try c.encode("pong", forKey: .event); try c.encode(version, forKey: .version)
        case .permissions(let p):
            try c.encode("permissions", forKey: .event)
            try c.encode(p.screen, forKey: .screen)
            try c.encode(p.inputMonitoring, forKey: .inputMonitoring)
            try c.encode(p.accessibility, forKey: .accessibility)
            try c.encode(p.microphone, forKey: .microphone)
            try c.encode(p.camera, forKey: .camera)
        case .cameras(let list):
            try c.encode("cameras", forKey: .event); try c.encode(list, forKey: .cameras)
        case .devices(let list):
            try c.encode("devices", forKey: .event); try c.encode(list, forKey: .devices)
        case let .targets(displays, windows, apps):
            try c.encode("targets", forKey: .event)
            try c.encode(displays, forKey: .displays); try c.encode(windows, forKey: .windows); try c.encode(apps, forKey: .apps)
        case let .started(outputDir, width, height):
            try c.encode("started", forKey: .event)
            try c.encode(outputDir, forKey: .outputDir)
            try c.encode(width, forKey: .width); try c.encode(height, forKey: .height)
        case let .stopped(durationMs, files, micOffsetMs, frames, cameraWidth, cameraHeight, systemAudio):
            try c.encode("stopped", forKey: .event)
            try c.encode(systemAudio, forKey: .systemAudio)
            try c.encode(durationMs, forKey: .durationMs)
            try c.encode(files, forKey: .files)
            try c.encodeIfPresent(micOffsetMs, forKey: .micOffsetMs)
            try c.encode(frames, forKey: .frames)
            try c.encodeIfPresent(cameraWidth, forKey: .cameraWidth)
            try c.encodeIfPresent(cameraHeight, forKey: .cameraHeight)
        case .paused(let timeMs):
            try c.encode("paused", forKey: .event); try c.encode(timeMs, forKey: .timeMs)
        case .resumed(let timeMs):
            try c.encode("resumed", forKey: .event); try c.encode(timeMs, forKey: .timeMs)
        case let .marked(kind, timeMs):
            try c.encode("marked", forKey: .event); try c.encode(kind, forKey: .kind); try c.encode(timeMs, forKey: .timeMs)
        case .cancelled:
            try c.encode("cancelled", forKey: .event)
        case let .probed(durationMs, width, height, hasAudio):
            try c.encode("probed", forKey: .event)
            try c.encode(durationMs, forKey: .durationMs); try c.encode(width, forKey: .width); try c.encode(height, forKey: .height); try c.encode(hasAudio, forKey: .hasAudio)
        case let .imported(output, durationMs, width, height, converted):
            try c.encode("imported", forKey: .event)
            try c.encode(output, forKey: .output); try c.encode(durationMs, forKey: .durationMs)
            try c.encode(width, forKey: .width); try c.encode(height, forKey: .height); try c.encode(converted, forKey: .converted)
        case let .muxed(output, durationMs):
            try c.encode("muxed", forKey: .event)
            try c.encode(output, forKey: .output); try c.encode(durationMs, forKey: .durationMs)
        case let .encoded(output, durationMs, frames):
            try c.encode("encoded", forKey: .event)
            try c.encode(output, forKey: .output); try c.encode(durationMs, forKey: .durationMs); try c.encode(frames, forKey: .frames)
        case let .transcribed(language, words):
            try c.encode("transcribed", forKey: .event)
            try c.encode(language, forKey: .language); try c.encode(words, forKey: .words)
        case .speechLocales(let locales):
            try c.encode("speechLocales", forKey: .event); try c.encode(locales, forKey: .locales)
        case .faces(let samples):
            try c.encode("faces", forKey: .event); try c.encode(samples, forKey: .samples)
        case let .matted(output, frames):
            try c.encode("matted", forKey: .event); try c.encode(output, forKey: .output); try c.encode(frames, forKey: .frames)
        case let .progress(task, value):
            try c.encode("progress", forKey: .event); try c.encode(task, forKey: .task); try c.encode(value, forKey: .value)
        case .warning(let message):
            try c.encode("warning", forKey: .event); try c.encode(message, forKey: .message)
        case let .error(code, message):
            try c.encode("error", forKey: .event)
            try c.encode(code, forKey: .code); try c.encode(message, forKey: .message)
        }
    }
}

/// Serialised line writer so events from different queues never interleave.
final class Output {
    static let shared = Output()
    private let lock = NSLock()
    private let encoder: JSONEncoder = {
        let e = JSONEncoder()
        e.outputFormatting = [.withoutEscapingSlashes]
        return e
    }()

    func send(_ event: OutEvent) {
        guard var data = try? encoder.encode(event) else { return }
        data.append(0x0A)
        lock.lock(); defer { lock.unlock() }
        FileHandle.standardOutput.write(data)
    }

    func error(_ error: Error) {
        if let p = error as? ProtocolError {
            send(.error(code: p.code, message: p.localizedDescription))
        } else {
            send(.error(code: "internal", message: error.localizedDescription))
        }
    }
}

/**
 * The line-delimited JSON protocol spoken by the native helper
 * (native/RecsceneCapture). Pure parsing and types, shared by main and renderer.
 */
import type { ClickEvent, KeyEvent, Point } from './project'

export interface DisplayTarget {
  id: number
  x: number
  y: number
  width: number
  height: number
  scale: number
  isMain: boolean
}

/** Spec 18: a running app the system-audio picker can choose. */
export interface AppTarget {
  pid: number
  name: string
  bundleId: string
}

export interface WindowTarget {
  id: number
  /** False for a window on another Space or minimised; absent from older helpers, which only list on-screen windows. */
  onScreen?: boolean
  title: string
  app: string
  bundleId: string
  pid: number
  x: number
  y: number
  width: number
  height: number
}

export type CaptureTarget =
  | { kind: 'display'; id: number }
  | { kind: 'window'; id: number }
  | { kind: 'area'; displayId: number; x: number; y: number; width: number; height: number }
  /** Spec 6: a USB-connected iPhone or iPad from the `devices` command. */
  | { kind: 'device'; id: string }

export interface StartOptions {
  target: CaptureTarget
  outputDir: string
  mic?: boolean
  systemAudio?: boolean
  /** Spec 18: record system audio from these apps only (bundle ids); empty means every app. */
  audioBundleIds?: string[]
  fps?: number
  showCursor?: boolean
  codec?: 'h264' | 'hevc'
  /** Process ids whose windows are excluded from a display or area capture. */
  excludeProcessIds?: number[]
  /** Spec 15: automatic gain control on the microphone. */
  micAutoGain?: boolean
  /** Spec 16: voice processing while recording the microphone. */
  micEnhance?: boolean
  /** Spec 8: a camera id from the `cameras` command or "default"; omitted records no camera. */
  camera?: string | null
  /** Spec 10: the camera is recorded at the tallest format at or under this height. */
  cameraMaxHeight?: number
}

/** A webcam the helper can record (spec 8). */
export interface CameraInfo {
  id: string
  name: string
  maxHeight: number
}

/** Spec 6: a USB-connected iPhone or iPad. */
export interface DeviceInfo {
  id: string
  name: string
  /** AVFoundation's model id, e.g. "iOS Device"; used to pick a mockup. */
  model: string
}

export type HelperCommand =
  | { cmd: 'ping' }
  | { cmd: 'permissions'; request?: boolean }
  | { cmd: 'list' }
  | { cmd: 'cameras' }
  | { cmd: 'devices' }
  | ({ cmd: 'start' } & StartOptions)
  | { cmd: 'stop' }
  | { cmd: 'pause' }
  | { cmd: 'resume' }
  | { cmd: 'mark'; kind: 'marker' | 'flag' }
  | { cmd: 'cancel' }
  | { cmd: 'probe'; path: string }
  | { cmd: 'import'; path: string; output: string }
  | { cmd: 'mux'; video: string; audio: string | null; output: string; container?: 'mp4' | 'mov' }
  /** Reads raw BGRA frames from a named pipe and writes them as a QuickTime movie (ProRes export). */
  | { cmd: 'encode'; pipe: string; width: number; height: number; fps: number; codec: 'prores422hq'; output: string }
  | { cmd: 'transcribe'; path: string; locale: string | null }
  /** Spec 205: whisper.cpp with a downloaded ggml model; `language` is a Whisper code or null for auto. */
  | { cmd: 'transcribe-whisper'; path: string; model: string; language: string | null; prompt: string | null }
  /** Face tracking: find the largest face in a video at 5 fps. */
  | { cmd: 'faces'; path: string }
  /** Spec 285: a person matte of a video, written as a grey movie with the same timing. */
  | { cmd: 'matte'; path: string; output: string }
  | { cmd: 'speechLocales' }

export interface Permissions {
  screen: boolean
  /** Needed for keystrokes. Clicks and cursor are captured without it. */
  inputMonitoring: boolean
  accessibility: boolean
  microphone: 'granted' | 'denied' | 'restricted' | 'notDetermined'
  camera: 'granted' | 'denied' | 'restricted' | 'notDetermined'
}

export interface StoppedFiles {
  screen: string
  events: string
  mic?: string
  camera?: string
  /** Spec 19: the iPhone or iPad's own audio, for device recordings. */
  deviceAudio?: string
}

export type HelperEvent =
  | { event: 'pong'; version: string }
  | ({ event: 'permissions' } & Permissions)
  | { event: 'targets'; displays: DisplayTarget[]; windows: WindowTarget[]; apps?: AppTarget[] }
  | { event: 'cameras'; cameras: CameraInfo[] }
  | { event: 'devices'; devices: DeviceInfo[] }
  | { event: 'started'; outputDir: string; width: number; height: number }
  | { event: 'stopped'; durationMs: number; files: StoppedFiles; micOffsetMs?: number; frames: number; cameraWidth?: number; cameraHeight?: number; systemAudio?: boolean }
  | { event: 'paused'; timeMs: number }
  | { event: 'resumed'; timeMs: number }
  | { event: 'marked'; kind: 'marker' | 'flag'; timeMs: number }
  | { event: 'cancelled' }
  | { event: 'probed'; durationMs: number; width: number; height: number; hasAudio: boolean }
  | { event: 'imported'; output: string; durationMs: number; width: number; height: number; converted: boolean }
  | { event: 'muxed'; output: string; durationMs: number }
  | { event: 'encoded'; output: string; durationMs: number; frames: number }
  | { event: 'transcribed'; language: string; words: { text: string; startMs: number; endMs: number }[] }
  /** A long command's progress (0–1), sent before its answer like a warning. */
  | { event: 'progress'; task: string; value: number }
  | { event: 'faces'; samples: { timeMs: number; x: number; y: number; width: number; height: number }[] }
  | { event: 'matted'; output: string; frames: number }
  | { event: 'speechLocales'; locales: string[] }
  | { event: 'warning'; message: string }
  | { event: 'error'; code: string; message: string }

const EVENT_NAMES = new Set(['pong', 'permissions', 'targets', 'cameras', 'devices', 'started', 'stopped', 'paused', 'resumed', 'marked', 'cancelled', 'probed', 'imported', 'muxed', 'encoded', 'transcribed', 'faces', 'matted', 'speechLocales', 'progress', 'warning', 'error'])

/** Parses one stdout line. Returns null for blank lines and anything that is not a helper event. */
export function parseHelperLine(line: string): HelperEvent | null {
  const trimmed = line.trim()
  if (!trimmed) return null
  let value: unknown
  try {
    value = JSON.parse(trimmed)
  } catch {
    return null
  }
  if (typeof value !== 'object' || value === null) return null
  const event = (value as { event?: unknown }).event
  if (typeof event !== 'string' || !EVENT_NAMES.has(event)) return null
  return value as HelperEvent
}

/** Splits a stdout chunk into complete lines, keeping any partial trailing line for the next chunk. */
export function splitLines(buffer: string, chunk: string): { lines: string[]; rest: string } {
  const parts = (buffer + chunk).split('\n')
  const rest = parts.pop() ?? ''
  return { lines: parts, rest }
}

export function serializeCommand(command: HelperCommand): string {
  return JSON.stringify(command) + '\n'
}

/** The events.json file the helper writes next to screen.mov. */
export interface EventsFile {
  version: 1
  region: { x: number; y: number; width: number; height: number }
  clicks: { timeMs: number; position: Point; button: 'left' | 'right' | 'middle' }[]
  keys: { timeMs: number; label: string }[]
  cursor: { timeMs: number; x: number; y: number }[]
  /** Specs 134–136: system cursor type changes; absent in older recordings. */
  cursorTypes?: { timeMs: number; type: string }[]
}

export interface RecordedEvents {
  clicks: ClickEvent[]
  keys: KeyEvent[]
  cursor: { timeMs: number; x: number; y: number }[]
  cursorTypes: { timeMs: number; type: string }[]
}

/**
 * Validates and normalises an events file into the project model: drops
 * anything outside the recording in time or in space (a click on another
 * display must not create a zoom), and sorts by time.
 */
export function normaliseEvents(file: EventsFile, durationMs: number): RecordedEvents {
  const inRange = (t: number): boolean => Number.isFinite(t) && t >= 0 && t <= durationMs
  const inRegion = (x: number, y: number): boolean => x >= 0 && x <= 1 && y >= 0 && y <= 1
  const byTime = <T extends { timeMs: number }>(a: T, b: T): number => a.timeMs - b.timeMs
  return {
    clicks: file.clicks
      .filter((c) => inRange(c.timeMs) && inRegion(c.position.x, c.position.y))
      .map((c) => ({ timeMs: c.timeMs, position: { x: c.position.x, y: c.position.y }, button: c.button }))
      .sort(byTime),
    keys: file.keys
      .filter((k) => inRange(k.timeMs) && k.label.length > 0)
      .map((k) => ({ timeMs: k.timeMs, label: k.label }))
      .sort(byTime),
    cursor: file.cursor
      .filter((s) => inRange(s.timeMs) && inRegion(s.x, s.y))
      .map((s) => ({ timeMs: s.timeMs, x: s.x, y: s.y }))
      .sort(byTime),
    cursorTypes: (file.cursorTypes ?? [])
      .filter((c) => inRange(c.timeMs) && typeof c.type === 'string' && c.type.length > 0)
      .map((c) => ({ timeMs: c.timeMs, type: c.type }))
      .sort(byTime)
  }
}

/** What the app reports after a recording was turned into a project bundle. */
export interface RecordingResult {
  projectDir: string
  projectFile: string
  durationMs: number
  frames: number
  width: number
  height: number
  clicks: number
  keys: number
  cursorSamples: number
  /** Spec 8: true when a webcam track was recorded. */
  camera?: boolean
}

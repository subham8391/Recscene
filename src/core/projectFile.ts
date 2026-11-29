import type { RecordedEvents } from './captureProtocol'
import type { RecordingMarker } from './recordingSession'
import { defaultClip } from './editor/clips'
import { automaticZooms } from './editor/zooms'
import { deviceFrameFor } from './editor/deviceFrames'
import { defaultProjectConfig, type Project, type ProjectConfig } from './project'

/** The folder name for a new recording, e.g. "Recording 2026-11-17 at 15.09.recscene". */
export function recordingFolderName(date: Date): string {
  const p = (n: number): string => String(n).padStart(2, '0')
  const stamp = `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())} at ${p(date.getHours())}.${p(date.getMinutes())}`
  return `Recording ${stamp}.recscene`
}

export interface NewProjectInput {
  id: string
  name: string
  createdAt: string
  durationMs: number
  screen: { width: number; height: number; file: string }
  mic?: { file: string }
  /** Spec 8: the webcam track, when one was recorded. */
  camera?: { width: number; height: number; file: string }
  /** Spec 94: whether screen.mov carries a system-audio track. */
  systemAudio?: boolean
  /** Spec 6: the recorded iPhone or iPad; the project then starts in a matching mockup. */
  device?: { name: string; model: string }
  /** Spec 19. */
  deviceAudio?: { file: string }
  events: RecordedEvents
  flags?: number[]
  /** Spec 102–103: zoom level for the generated zooms; null skips generation. */
  autoZoomLevel?: number | null
  /** Specs 227, 232: the config the project starts with (the default preset or the last project's). */
  config?: ProjectConfig
}

/** Builds the project document written as project.json after a recording stops. */
export function newProject(input: NewProjectInput): Project {
  return {
    version: 1,
    name: input.name,
    meta: { recordingFlags: input.flags ?? [] },
    config: { ...(input.config ?? defaultProjectConfig), ...(input.device ? { deviceFrameKey: deviceFrameFor(input.device.model, input.screen) } : {}) },
    recording: {
      id: input.id,
      createdAt: input.createdAt,
      durationMs: input.durationMs,
      screen: input.screen,
      ...(input.mic ? { microphone: input.mic } : {}),
      ...(input.camera ? { camera: input.camera } : {}),
      ...(input.systemAudio !== undefined ? { systemAudio: input.systemAudio } : {}),
      ...(input.device ? { device: input.device } : {}),
      ...(input.deviceAudio ? { deviceAudio: input.deviceAudio } : {}),
      clicks: input.events.clicks,
      keys: input.events.keys
    },
    zooms: input.autoZoomLevel === null ? [] : automaticZooms(input.events.clicks, input.durationMs, input.autoZoomLevel ?? 2),
    clips: [defaultClip(input.durationMs)],
    layouts: [],
    masks: [],
    transcript: null,
    voiceOvers: []
  }
}

/** A project as the editor receives it: the document, its markers and media URLs the renderer may load. */
export interface OpenedProject {
  projectDir: string
  project: Project
  markers: RecordingMarker[]
  /** Cursor positions from events.json (fractions of the frame), for zooms that follow the mouse. */
  cursor: { timeMs: number; x: number; y: number }[]
  /** Specs 134–136: cursor type changes from events.json. */
  cursorTypes: { timeMs: number; type: string }[]
  media: { screen: string; mic?: string; systemAudio?: string; camera?: string; deviceAudio?: string; assets: string; library: string }
}

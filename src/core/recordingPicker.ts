/**
 * Pure logic behind the recording picker (specs 1–5, 13, 17, 21, 31, 39).
 * Rectangles are in display points with a top-left origin, matching the helper.
 */
import type { AppTarget, CameraInfo, DeviceInfo, Permissions, WindowTarget } from './captureProtocol'
import { isPurposeId, type PurposeId } from './recordingPurpose'

export type SourceKind = 'display' | 'window' | 'area' | 'device'

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export interface Size {
  width: number
  height: number
}

export interface DisplayInfo {
  id: number
  bounds: Rect
  scale: number
  isMain: boolean
}

/** Spec 21: no countdown, 3 s, 5 s or 10 s. */
export const COUNTDOWN_OPTIONS: readonly (number | null)[] = [null, 3000, 5000, 10000]

/** Spec 3: the smaller of the two minimums the bundle mentions. */
export const MIN_AREA_SIZE = 150

export type SystemAudioMode = 'all' | 'none' | 'apps'

export interface PickerPrefs {
  source: SourceKind
  recordingCountdownDuration: number | null
  recordingAreaCropPresets: Size[]
  recordMicrophone: boolean
  systemAudio: SystemAudioMode
  /** Spec 18: bundle ids recorded when systemAudio is 'apps'. */
  systemAudioApps: string[]
  recordingAreaCover: boolean
  lastArea: Rect | null
  /** Spec 27: whether the speaker notes window is shown while recording. */
  showSpeakerNotes: boolean
  /** Spec 29: also exposed in Settings › Recording. */
  hideDesktopContentWhileRecording: boolean
  /** Spec 15: on by default; the picker shows "Disable auto gain control". */
  enableAutoGainControl: boolean
  /** Spec 16: enhancement applied while the microphone is captured. */
  enableVoiceRecordingEnhancements: boolean
  /** Spec 8: record the webcam as a second track. */
  recordCamera: boolean
  /** Spec 8: the chosen camera's id, or null for the first one. */
  cameraDeviceId: string | null
  /** Spec 8: the live preview bubble while recording is on screen only, never in the output. */
  hideCameraPreview: boolean
  /** Spec 11: the preview bubble is cropped square or shows the full sensor frame. */
  webcamPreviewType: WebcamPreviewType
  /** Spec 10. */
  maximumWebcamHeight: WebcamHeight
  /** Spec 41: the quick export widget (42–47) after a recording instead of the editor. */
  showQuickExportWidget: boolean
  /** Design system (Record): the purpose pill, remembered per source. */
  purposeBySource: Partial<Record<SourceKind, PurposeId>>
}

export type WebcamPreviewType = 'square' | 'full-frame'
export type WebcamHeight = 720 | 1080
export const WEBCAM_HEIGHTS: readonly WebcamHeight[] = [720, 1080]

export const defaultPickerPrefs: PickerPrefs = {
  source: 'display',
  recordingCountdownDuration: null,
  recordingAreaCropPresets: [],
  recordMicrophone: true,
  systemAudio: 'all',
  systemAudioApps: [],
  recordingAreaCover: true,
  lastArea: null,
  showSpeakerNotes: false,
  hideDesktopContentWhileRecording: false,
  enableAutoGainControl: true,
  enableVoiceRecordingEnhancements: false,
  recordCamera: false,
  cameraDeviceId: null,
  hideCameraPreview: false,
  webcamPreviewType: 'square',
  maximumWebcamHeight: 1080,
  showQuickExportWidget: true,
  purposeBySource: {}
}

const isSize = (v: unknown): v is Size =>
  typeof v === 'object' && v !== null && Number.isFinite((v as Size).width) && Number.isFinite((v as Size).height)

const isRect = (v: unknown): v is Rect => isSize(v) && Number.isFinite((v as Rect).x) && Number.isFinite((v as Rect).y)

/** Reads whatever is on disk and fills in defaults for anything missing or malformed. */
export function pickerPrefsFrom(raw: unknown): PickerPrefs {
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Partial<Record<keyof PickerPrefs, unknown>>
  const source = r.source
  const countdown = r.recordingCountdownDuration
  return {
    source: source === 'display' || source === 'window' || source === 'area' ? source : defaultPickerPrefs.source,
    recordingCountdownDuration: COUNTDOWN_OPTIONS.includes(countdown as number | null) ? (countdown as number | null) : null,
    recordingAreaCropPresets: Array.isArray(r.recordingAreaCropPresets) ? r.recordingAreaCropPresets.filter(isSize).map(({ width, height }) => ({ width, height })) : [],
    recordMicrophone: typeof r.recordMicrophone === 'boolean' ? r.recordMicrophone : defaultPickerPrefs.recordMicrophone,
    systemAudio: r.systemAudio === 'none' ? 'none' : r.systemAudio === 'apps' ? 'apps' : 'all',
    systemAudioApps: Array.isArray(r.systemAudioApps) ? r.systemAudioApps.filter((id): id is string => typeof id === 'string' && id.length > 0) : [],
    recordingAreaCover: typeof r.recordingAreaCover === 'boolean' ? r.recordingAreaCover : true,
    lastArea: isRect(r.lastArea) ? { x: r.lastArea.x, y: r.lastArea.y, width: r.lastArea.width, height: r.lastArea.height } : null,
    showSpeakerNotes: r.showSpeakerNotes === true,
    hideDesktopContentWhileRecording: r.hideDesktopContentWhileRecording === true,
    enableAutoGainControl: r.enableAutoGainControl !== false,
    enableVoiceRecordingEnhancements: r.enableVoiceRecordingEnhancements === true,
    recordCamera: r.recordCamera === true,
    cameraDeviceId: typeof r.cameraDeviceId === 'string' && r.cameraDeviceId ? r.cameraDeviceId : null,
    hideCameraPreview: r.hideCameraPreview === true,
    webcamPreviewType: r.webcamPreviewType === 'full-frame' ? 'full-frame' : 'square',
    maximumWebcamHeight: r.maximumWebcamHeight === 720 ? 720 : 1080,
    showQuickExportWidget: r.showQuickExportWidget !== false,
    purposeBySource: purposesFrom(r.purposeBySource)
  }
}

const SOURCE_KINDS: readonly SourceKind[] = ['display', 'window', 'area', 'device']
function purposesFrom(raw: unknown): Partial<Record<SourceKind, PurposeId>> {
  const out: Partial<Record<SourceKind, PurposeId>> = {}
  if (typeof raw !== 'object' || raw === null) return out
  for (const k of SOURCE_KINDS) {
    const v = (raw as Record<string, unknown>)[k]
    if (isPurposeId(v)) out[k] = v
  }
  return out
}

export const CAMERA_MISSING = 'Camera you have previously selected seems to not be connected anymore'
export const NO_CAMERA = 'No camera is connected'
export const NO_CAMERA_PERMISSION = 'Recscene does not have permission to use your webcam'

/**
 * Spec 8: which camera a recording would use. The remembered device when it
 * is still connected, otherwise the first one with a note that the remembered
 * one is gone; null when none is connected or the camera is off.
 */
export function selectedCamera(prefs: PickerPrefs, cameras: readonly CameraInfo[]): { camera: CameraInfo | null; missing: boolean } {
  if (!prefs.recordCamera) return { camera: null, missing: false }
  const remembered = prefs.cameraDeviceId ? cameras.find((c) => c.id === prefs.cameraDeviceId) : undefined
  if (remembered) return { camera: remembered, missing: false }
  return { camera: cameras[0] ?? null, missing: prefs.cameraDeviceId !== null && cameras.length > 0 }
}

export const CAMERA_PERMISSION_NEEDED = 'Permission needed'

/** True when macOS has refused the camera, so recording goes on without it (spec 8). */
export function cameraDenied(permission: Permissions['camera'] | undefined): boolean {
  return permission === 'denied' || permission === 'restricted'
}

/** The camera row's second line: "FaceTime HD Camera · 1080p", "Not recorded" or "Permission needed" (short enough for the 190px card). */
export function cameraLabel(prefs: PickerPrefs, cameras: readonly CameraInfo[], permission?: Permissions['camera']): string {
  if (prefs.recordCamera && cameraDenied(permission)) return CAMERA_PERMISSION_NEEDED
  const { camera } = selectedCamera(prefs, cameras)
  if (!prefs.recordCamera) return 'Not recorded'
  if (!camera) return NO_CAMERA
  return `${camera.name} · ${Math.min(camera.maxHeight, prefs.maximumWebcamHeight)}p`
}

/** The status line's camera word: what the recording will actually do with the camera. */
export function cameraStatus(prefs: PickerPrefs, cameras: readonly CameraInfo[], permission?: Permissions['camera']): string {
  if (!prefs.recordCamera) return 'camera off'
  if (cameraDenied(permission)) return 'camera off · permission denied'
  if (!selectedCamera(prefs, cameras).camera) return 'camera off · none connected'
  return 'camera on'
}

export function countdownLabel(ms: number | null): string {
  return ms === null ? 'No countdown' : `${ms / 1000} s`
}

/** The display whose bounds contain the point; the main display when none does. */
export function displayUnderPoint(displays: readonly DisplayInfo[], point: { x: number; y: number }): DisplayInfo | undefined {
  const hit = displays.find(
    (d) => point.x >= d.bounds.x && point.x < d.bounds.x + d.bounds.width && point.y >= d.bounds.y && point.y < d.bounds.y + d.bounds.height
  )
  return hit ?? displays.find((d) => d.isMain) ?? displays[0]
}

/** Turns two drag corners into a rectangle; the drag may go in any direction. */
export function rectFromDrag(a: { x: number; y: number }, b: { x: number; y: number }): Rect {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(a.x - b.x),
    height: Math.abs(a.y - b.y)
  }
}

/**
 * Keeps an area recordable: at least the minimum size, inside the display
 * (an area cannot span displays), rounded to whole points.
 */
export function clampArea(rect: Rect, display: Rect, minSize = MIN_AREA_SIZE): Rect {
  const maxW = Math.max(minSize, display.width)
  const maxH = Math.max(minSize, display.height)
  const width = Math.round(Math.min(maxW, Math.max(minSize, rect.width)))
  const height = Math.round(Math.min(maxH, Math.max(minSize, rect.height)))
  const x = Math.round(Math.min(display.x + display.width - width, Math.max(display.x, rect.x)))
  const y = Math.round(Math.min(display.y + display.height - height, Math.max(display.y, rect.y)))
  return { x, y, width, height }
}

export const ASPECT_PRESETS: readonly { label: string; ratio: number | null }[] = [
  { label: 'Free', ratio: null },
  { label: '16:9', ratio: 16 / 9 },
  { label: '16:10', ratio: 16 / 10 },
  { label: '4:3', ratio: 4 / 3 },
  { label: '1:1', ratio: 1 },
  { label: '9:16', ratio: 9 / 16 }
]

/** Resizes the area to the ratio, keeping its width and its top-left corner, then clamps. */
export function applyAspect(rect: Rect, ratio: number | null, display: Rect): Rect {
  if (ratio === null) return clampArea(rect, display)
  const height = Math.round(rect.width / ratio)
  return clampArea({ ...rect, height }, display)
}

/** Spec 4: saved width×height pairs, no duplicates, newest first. */
export function addSavedDimensions(list: readonly Size[], size: Size): Size[] {
  const clean = { width: Math.round(size.width), height: Math.round(size.height) }
  if (clean.width < MIN_AREA_SIZE || clean.height < MIN_AREA_SIZE) return [...list]
  return [clean, ...list.filter((s) => s.width !== clean.width || s.height !== clean.height)]
}

export function removeSavedDimensions(list: readonly Size[], size: Size): Size[] {
  return list.filter((s) => s.width !== size.width || s.height !== size.height)
}

/** Applies a saved size to the current area, keeping its top-left corner (position is not saved). */
export function applySavedDimensions(rect: Rect, size: Size, display: Rect): Rect {
  return clampArea({ ...rect, width: size.width, height: size.height }, display)
}

/** Spec 39: stop automatically when free space on the projects volume drops below this. */
export const LOW_DISK_SPACE_BYTES = 2 * 1024 ** 3

export function formatBytes(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(bytes >= 10 * 1024 ** 3 ? 0 : 1)} GB`
  if (bytes >= 1024 ** 2) return `${Math.round(bytes / 1024 ** 2)} MB`
  return `${Math.round(bytes / 1024)} KB`
}

/** "00:42" for the recording widget. */
export function formatClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  const mmss = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
  return h > 0 ? `${h}:${mmss}` : mmss
}

/** What the picker window needs from the main process to render. */
export interface PickerState {
  displays: DisplayInfo[]
  /** The display the picker opened on (the one under the mouse). */
  displayId: number
  windows: WindowTarget[]
  permissions: Permissions
  prefs: PickerPrefs
  freeSpaceBytes: number
  /** Spec 8: webcams the helper can record. */
  cameras: CameraInfo[]
  /** Spec 18: running apps for the system-audio menu. */
  apps: AppTarget[]
  /** Spec 6: USB-connected iPhones and iPads. */
  devices: DeviceInfo[]
}

/** What the picker sends back when Record is pressed. */
export interface RecordRequest {
  source: 'display' | 'window' | 'area' | 'device'
  displayId: number
  windowId?: number
  area?: Rect
  /** Spec 6: the device to record when the source is a device. */
  deviceId?: string
  mic: boolean
  systemAudio: boolean
  /** Spec 18: only these apps' audio; empty means all. */
  audioBundleIds: string[]
  micAutoGain: boolean
  micEnhance: boolean
  /** Spec 8: the camera id to record, or null for none. */
  camera: string | null
  /** Spec 10. */
  cameraMaxHeight: WebcamHeight
  /** Design system (Record): the purpose the new project starts from. */
  purpose?: PurposeId
}

/** Spec 18: the apps whose audio a recording would keep, in the order the menu lists them. */
export function selectedAudioApps(prefs: Pick<PickerPrefs, 'systemAudio' | 'systemAudioApps'>, apps: readonly AppTarget[]): AppTarget[] {
  if (prefs.systemAudio !== 'apps') return []
  return apps.filter((a) => prefs.systemAudioApps.includes(a.bundleId))
}

/** The system-audio card's second line and the status word. */
export function systemAudioLabel(prefs: Pick<PickerPrefs, 'systemAudio' | 'systemAudioApps'>, apps: readonly AppTarget[]): string {
  if (prefs.systemAudio === 'none') return "Don't record"
  if (prefs.systemAudio === 'all') return 'All apps'
  const chosen = selectedAudioApps(prefs, apps)
  if (chosen.length === 0) return 'No app chosen'
  if (chosen.length === 1) return chosen[0]!.name
  return `${chosen.length} apps`
}

/** The bundle ids to send with a Record request: none for every app, and none when the mode is off. */
export function audioBundleIdsFor(prefs: Pick<PickerPrefs, 'systemAudio' | 'systemAudioApps'>, apps: readonly AppTarget[]): string[] {
  return selectedAudioApps(prefs, apps).map((a) => a.bundleId)
}

// Spec 6: recording a USB-connected iPhone or iPad.
export const NO_DEVICE = 'No USB-connected iPhone or iPad'
export const DEVICE_STEPS = ['Connect it with a cable', 'Tap Trust on the device', 'Unlock it'] as const
export const DEVICE_HINT = 'Records the connected iPhone or iPad with its own audio. Taps are not recorded, so there are no automatic zooms. A direct cable works best; hubs may not.'
export const DEVICE_NEEDS_CAMERA = 'Recscene needs camera permission to record a connected device. Allow it in System Settings › Privacy & Security › Camera.'
export const PICK_DEVICE_FIRST = 'Connect and pick an iPhone or iPad first.'

/** The device to record: the chosen one while it is still connected, else the only one there is. */
export function selectedDevice(devices: readonly DeviceInfo[], deviceId: string | null): DeviceInfo | null {
  return devices.find((d) => d.id === deviceId) ?? (devices.length === 1 ? devices[0]! : null)
}

/** The status line's device part. */
export function deviceStatus(devices: readonly DeviceInfo[], deviceId: string | null): string {
  const d = selectedDevice(devices, deviceId)
  return d ? `device: ${d.name}` : devices.length === 0 ? 'no device connected' : 'pick a device'
}

/** Spec 6: a lost device while starting reads as the competitor's message, not a stream code. */
export function deviceErrorMessage(message: string, source: RecordRequest['source']): string {
  if (source !== 'device') return message
  if (/permission.*camera|camera.*permission/i.test(message)) return DEVICE_NEEDS_CAMERA
  if (/not found|disconnected|reconnect/i.test(message)) return 'Device not found — make sure it is still connected, then try again.'
  return message
}

/** The picker's window rows: the ones on screen first, then windows on other Spaces or minimised, in the helper's order. */
export function windowsForPicker(windows: readonly WindowTarget[], filter: string): WindowTarget[] {
  const q = filter.trim().toLowerCase()
  const shown = windows.filter((w) => !q || `${w.app} ${w.title}`.toLowerCase().includes(q))
  return [...shown.filter((w) => w.onScreen !== false), ...shown.filter((w) => w.onScreen === false)]
}

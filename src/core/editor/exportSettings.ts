/** Export settings (specs 233–237, 245) and the numbers the dialog shows (247). */
export type ExportFormat = 'mp4' | 'gif' | 'prores' | 'webm'
export type ExportQuality = 'web' | 'medium' | 'high'
/** `quick` saves straight into ~/Movies/Recscene without a dialog (specs 42–43). */
export type ExportTarget = 'file' | 'clipboard' | 'link' | 'quick'

export const RESOLUTIONS = [480, 720, 1080, 1440, 2160] as const
export type ExportHeight = (typeof RESOLUTIONS)[number]
export const FRAME_RATES = [24, 30, 60] as const
export type ExportFps = (typeof FRAME_RATES)[number]

export interface ExportSettings {
  format: ExportFormat
  height: ExportHeight
  fps: ExportFps
  quality: ExportQuality
  /** Spec 234: a GIF that plays once. */
  gifDisableLoop: boolean
  /** Spec S4: a fixed output frame (a hero or a card); the scene is laid out inside it. Overrides height and ratio. */
  frame?: { width: number; height: number } | null
}

export const defaultExportSettings: ExportSettings = { format: 'mp4', height: 1080, fps: 30, quality: 'high', gifDisableLoop: false, frame: null }

export const QUALITY_OPTIONS: { id: ExportQuality; label: string; description: string }[] = [
  { id: 'web', label: 'Web (Low)', description: 'Good for sharing on the web, where quality is less important, increasing loading speed. Compression is clearly visible.' },
  { id: 'medium', label: 'Medium', description: 'Good for directly playing on websites. Compression is slightly visible, but not distracting.' },
  { id: 'high', label: 'High', description: 'Highest quality with the largest file. Compression is hardly visible.' }
]

export function exportSettingsFrom(raw: unknown): ExportSettings {
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Partial<Record<keyof ExportSettings, unknown>>
  return {
    format: r.format === 'gif' ? 'gif' : r.format === 'prores' ? 'prores' : r.format === 'webm' ? 'webm' : 'mp4',
    height: (RESOLUTIONS as readonly number[]).includes(r.height as number) ? (r.height as ExportHeight) : defaultExportSettings.height,
    fps: (FRAME_RATES as readonly number[]).includes(r.fps as number) ? (r.fps as ExportFps) : defaultExportSettings.fps,
    quality: r.quality === 'web' || r.quality === 'medium' || r.quality === 'high' ? r.quality : defaultExportSettings.quality,
    gifDisableLoop: r.gifDisableLoop === true,
    frame: frameFrom(r.frame)
  }
}

const frameFrom = (v: unknown): { width: number; height: number } | null => {
  const f = v as { width?: unknown; height?: unknown } | null | undefined
  return f && typeof f.width === 'number' && typeof f.height === 'number' && f.width >= 16 && f.height >= 16 ? { width: Math.round(f.width / 2) * 2, height: Math.round(f.height / 2) * 2 } : null
}

/** The file extension a format writes: ProRes goes in a QuickTime movie. */
export function formatExtension(format: ExportFormat): string {
  return format === 'prores' ? 'mov' : format
}

/** VP9 bitrate in bits per second: 4 / 8 / 16 Mbit/s at 1080p30, scaled by pixels and frame rate. */
export function vp9Bitrate(quality: ExportQuality, width: number, height: number, fps: number): number {
  const base = quality === 'web' ? 4e6 : quality === 'medium' ? 8e6 : 16e6
  return Math.round(base * ((width * height) / (1920 * 1080)) * Math.max(0.6, fps / 30))
}

/** ProRes 422 HQ is about 220 Mbit/s at 1080p60 (Apple's white paper): bits per pixel per frame. */
export const PRORES_BITS_PER_PIXEL_FRAME = 1.77

/** Output pixel size for a height and ratio; both dimensions even for H.264. */
export function outputSize(height: number, ratio: number): { width: number; height: number } {
  const h = Math.round(height / 2) * 2
  const w = Math.round((h * ratio) / 2) * 2
  return { width: Math.max(2, w), height: Math.max(2, h) }
}

/** Spec S4: the frame when the settings fix one, else the height at the project's ratio. */
export function outputSizeFor(settings: Pick<ExportSettings, 'height' | 'frame'>, ratio: number): { width: number; height: number } {
  return settings.frame ? { ...settings.frame } : outputSize(settings.height, ratio)
}

/** Video bitrate in bits per second: tuned per quality at 1080p30 and scaled by pixels and frame rate. */
export function videoBitrate(quality: ExportQuality, width: number, height: number, fps: number): number {
  const base = { web: 4_000_000, medium: 9_000_000, high: 18_000_000 }[quality]
  const pixelScale = (width * height) / (1920 * 1080)
  const fpsScale = fps >= 60 ? 1.5 : fps <= 24 ? 0.9 : 1
  return Math.round(base * Math.max(0.15, pixelScale) * fpsScale)
}

/** Spec 235: %w, %h and %r in a file name. */
export function substitutePlaceholders(name: string, size: { width: number; height: number }, fps: number): string {
  return name.replace(/%w/g, String(size.width)).replace(/%h/g, String(size.height)).replace(/%r/g, String(fps))
}

export interface ExportEstimate {
  frames: number
  /** Bytes; GIFs are estimated from pixels because they are not rate controlled. */
  bytes: number
  /** Seconds, from a render rate in frames per second. */
  seconds: number
}

/**
 * Share of the rate-controlled target a screen recording actually uses. The encoder spends its budget on
 * change, and a screen is mostly still: the first real walkthrough (dogfood 2026-12-12) came out at 19 % of
 * the H.264 target. Every finished export teaches the app its own figure (learnedSizeFactor).
 */
export const DEFAULT_SIZE_FACTOR = 0.4
export const SIZE_FACTOR_RANGE: [number, number] = [0.1, 1.2]

/** The bytes a rate-controlled export would take at its target bitrate; null for formats without one. */
export function targetBytes(settings: Pick<ExportSettings, 'format' | 'quality' | 'fps'>, size: { width: number; height: number }, durationMs: number): number | null {
  if (settings.format === 'webm') return Math.round((vp9Bitrate(settings.quality, size.width, size.height, settings.fps) / 8) * (durationMs / 1000))
  if (settings.format === 'mp4') return Math.round((videoBitrate(settings.quality, size.width, size.height, settings.fps) / 8) * (durationMs / 1000))
  return null
}

/** The next size factor after an export: the measurement alone the first time, then halfway to it, within the range. */
export function learnedSizeFactor(previous: number | null, actualBytes: number, target: number): number {
  if (!(target > 0) || !(actualBytes > 0)) return previous ?? DEFAULT_SIZE_FACTOR
  const measured = actualBytes / target
  const next = previous === null ? measured : (previous + measured) / 2
  return Math.min(SIZE_FACTOR_RANGE[1], Math.max(SIZE_FACTOR_RANGE[0], Math.round(next * 1000) / 1000))
}

export function estimateExport(settings: ExportSettings, durationMs: number, ratio: number, renderFps = 20, sizeFactor = DEFAULT_SIZE_FACTOR): ExportEstimate {
  const size = outputSizeFor(settings, ratio)
  const frames = Math.max(1, Math.ceil((durationMs / 1000) * settings.fps))
  const bytes =
    settings.format === 'gif' ? frames * size.width * size.height * 0.12
    : settings.format === 'prores' ? ((PRORES_BITS_PER_PIXEL_FRAME * size.width * size.height * settings.fps) / 8) * (durationMs / 1000)
    : (targetBytes(settings, size, durationMs) ?? 0) * sizeFactor
  return { frames, bytes: Math.round(bytes), seconds: Math.ceil(frames / renderFps) }
}

export function formatBytes(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`
  return `${Math.max(1, Math.round(bytes / 1024))} KB`
}

export function formatSeconds(s: number): string {
  if (s < 60) return `${Math.max(1, Math.round(s))} s`
  const m = Math.floor(s / 60)
  const r = Math.round(s - m * 60)
  return `${m} min ${r} s`
}

export interface ExportProgress {
  /** Spec 266 debug panel: milliseconds spent drawing the last frame and the encoder's queue length. */
  renderMs?: number
  queue?: number
  phase: 'preparing' | 'rendering' | 'audio' | 'finishing' | 'done' | 'cancelled' | 'failed'
  frame: number
  frames: number
  startedAt: number
  message?: string
}

/** Seconds left from the measured pace so far. */
export function remainingSeconds(p: ExportProgress, now: number): number | null {
  if (p.frame <= 0) return null
  const elapsed = (now - p.startedAt) / 1000
  const perFrame = elapsed / p.frame
  return Math.max(0, Math.round(perFrame * (p.frames - p.frame)))
}

/** Render-time pace in frames per second, for the next estimate. */
export function measuredRenderFps(frames: number, elapsedMs: number): number {
  return elapsedMs > 0 ? Math.max(1, (frames / elapsedMs) * 1000) : 20
}

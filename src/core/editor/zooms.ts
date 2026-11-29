/**
 * Zoom ranges (specs 102–122): when and how far the camera zooms, and where it
 * looks. Times are source milliseconds; positions are fractions of the frame.
 */
import type { ClickEvent, Point } from '../project'

export type ZoomType = 'follow-click-groups' | 'follow-mouse' | 'manual'

/** Spec 283: a zoom either magnifies the whole frame (classic) or shows a glass loupe over it. */
export type ZoomPresentation = 'screen' | 'loupe'

export interface LoupeOptions {
  /** Disc radius as a fraction of the frame's shorter side, 0.25–0.75. */
  radius01: number
  /** Width of the darkened inner bevel as a fraction of the radius. */
  bevelRatio: number
  /** 0–1: how far the red and blue fringes sit from the rim. */
  chromaticAberration: number
  hasGlassOptics: boolean
}

export interface ZoomRange {
  id: string
  startMs: number
  endMs: number
  type: ZoomType
  /** 1 = no zoom, 4 = four times. */
  zoom: number
  /** Spec 112: 0–0.45 of the visible area. */
  snapToEdgesRatio: number
  /** Spec 107: fractions of the frame. */
  manualTargetPoint: Point
  isDisabled: boolean
  hasInstantAnimation: boolean
  /** True for zooms the app generated from clicks. */
  isSystem: boolean
  /** Spec 283; missing means 'screen'. */
  presentation?: ZoomPresentation
  /** Spec 283; missing means LOUPE_DEFAULTS. */
  loupeOptions?: LoupeOptions
}

export type ZoomSettings = Pick<ZoomRange, 'type' | 'zoom' | 'isDisabled' | 'manualTargetPoint' | 'snapToEdgesRatio'>

export const ZOOM_MIN = 1
export const ZOOM_MAX = 4
export const ZOOM_STEP = 0.2
export const BUILTIN_DEFAULT_ZOOM = 2
export const MIN_ZOOM_MS = 1000
export const MIN_SPLIT_MS = 100
export const DEFAULT_ZOOM_LENGTH_MS = 3000
export const SNAP_DEFAULT = 0.25
export const SNAP_MAX = 0.45
/** Spec 108: number keys 1–9 pick these levels; 0 restores the default. */
export const ZOOM_PRESETS = [1, 1.2, 1.4, 1.6, 1.8, 2, 2.2, 2.4, 2.6] as const
export const LOUPE_RADIUS_MIN = 0.25
export const LOUPE_RADIUS_MAX = 0.75
export const LOUPE_DEFAULTS: LoupeOptions = { radius01: 0.35, bevelRatio: 0.2, chromaticAberration: 0.5, hasGlassOptics: true }

/** The style a new zoom copies from the last edited one (spec 283). */
export type ZoomStyle = Pick<ZoomRange, 'presentation' | 'loupeOptions'>

export const isLoupe = (z: Pick<ZoomRange, 'presentation'> | null | undefined): boolean => z?.presentation === 'loupe'

export function loupeOptionsOf(z: Pick<ZoomRange, 'loupeOptions'>): LoupeOptions {
  const o = z.loupeOptions
  if (!o) return LOUPE_DEFAULTS
  return {
    radius01: Math.min(LOUPE_RADIUS_MAX, Math.max(LOUPE_RADIUS_MIN, Number.isFinite(o.radius01) ? o.radius01 : LOUPE_DEFAULTS.radius01)),
    bevelRatio: Number.isFinite(o.bevelRatio) ? Math.min(0.5, Math.max(0, o.bevelRatio)) : LOUPE_DEFAULTS.bevelRatio,
    chromaticAberration: Number.isFinite(o.chromaticAberration) ? Math.min(1, Math.max(0, o.chromaticAberration)) : LOUPE_DEFAULTS.chromaticAberration,
    hasGlassOptics: typeof o.hasGlassOptics === 'boolean' ? o.hasGlassOptics : LOUPE_DEFAULTS.hasGlassOptics
  }
}

/** Fills the spec 283 fields of a zoom read from an older project file. */
export function normaliseZoom(z: ZoomRange): ZoomRange {
  return { ...z, presentation: z.presentation === 'loupe' ? 'loupe' : 'screen', loupeOptions: loupeOptionsOf(z) }
}

export interface LoupeGeometry {
  /** Disc centre in box pixels. */
  cx: number
  cy: number
  /** Disc radius in box pixels. */
  r: number
  /** How much larger the footage inside the disc is drawn. */
  magnification: number
}

/**
 * Spec 283: where the loupe is and how big, from the camera's current viewport
 * (its spring-driven centre and scale). The disc grows with the scale so it
 * appears and disappears over the zoom's animation, and stays inside the box.
 */
export function loupeGeometry(view: { center: Point; scale: number }, zoom: Pick<ZoomRange, 'zoom' | 'loupeOptions'>, box: { width: number; height: number }): LoupeGeometry | null {
  const full = Math.max(ZOOM_MIN + 0.001, zoom.zoom)
  const growth = Math.min(1, Math.max(0, (view.scale - 1) / (full - 1)))
  if (growth < 0.002) return null
  const short = Math.min(box.width, box.height)
  const r = loupeOptionsOf(zoom).radius01 * short * growth
  const axis = (v: number, size: number): number => (2 * r >= size ? size / 2 : Math.min(size - r, Math.max(r, v)))
  return { cx: axis(view.center.x * box.width, box.width), cy: axis(view.center.y * box.height, box.height), r, magnification: Math.max(1, view.scale) }
}

let counter = 0
export const newZoomId = (): string => `zoom-${Date.now().toString(36)}-${(counter += 1)}`

export function clampZoom(z: number): number {
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(z * 1000) / 1000))
}

export function makeZoom(startMs: number, endMs: number, defaultZoom: number, overrides: Partial<ZoomRange> = {}): ZoomRange {
  return {
    id: newZoomId(),
    startMs: Math.round(startMs),
    endMs: Math.round(endMs),
    type: 'follow-click-groups',
    zoom: clampZoom(defaultZoom),
    snapToEdgesRatio: SNAP_DEFAULT,
    manualTargetPoint: { x: 0.5, y: 0.5 },
    isDisabled: false,
    hasInstantAnimation: false,
    isSystem: false,
    ...overrides
  }
}

const sorted = (zooms: readonly ZoomRange[]): ZoomRange[] => [...zooms].sort((a, b) => a.startMs - b.startMs)

/**
 * Spec 102: every click becomes click−300 … click+2500 ms (clamped); ranges
 * that overlap or sit less than 2500 ms apart merge, repeated until stable;
 * clicks in the last second are ignored.
 */
export function automaticZooms(clicks: readonly ClickEvent[], durationMs: number, defaultZoom: number): ZoomRange[] {
  const usable = clicks.filter((c) => c.timeMs < durationMs - 1000).map((c) => c.timeMs).sort((a, b) => a - b)
  let ranges = usable.map((t) => ({ start: Math.max(0, t - 300), end: Math.min(durationMs, t + 2500) }))
  let changed = true
  while (changed) {
    changed = false
    const merged: { start: number; end: number }[] = []
    for (const r of ranges) {
      const last = merged[merged.length - 1]
      if (last && r.start - last.end < 2500) {
        last.end = Math.max(last.end, r.end)
        changed = true
      } else merged.push({ ...r })
    }
    ranges = merged
  }
  return ranges.filter((r) => r.end - r.start >= MIN_ZOOM_MS).map((r) => makeZoom(r.start, r.end, defaultZoom, { isSystem: true }))
}

/** Spec 104: the free gap around `timeMs`, or null when less than 1000 ms is free. */
export function freeRangeAt(zooms: readonly ZoomRange[], timeMs: number, durationMs: number): { start: number; end: number } | null {
  const list = sorted(zooms)
  if (list.some((z) => timeMs >= z.startMs && timeMs < z.endMs)) return null
  const prevEnd = Math.max(0, ...list.filter((z) => z.endMs <= timeMs).map((z) => z.endMs))
  const nextStart = Math.min(durationMs, ...list.filter((z) => z.startMs > timeMs).map((z) => z.startMs))
  return nextStart - prevEnd >= MIN_ZOOM_MS ? { start: prevEnd, end: nextStart } : null
}

/** Spec 104: a 3 s zoom at the time (or the dragged range), fitted into the free space. */
export function addZoomAt(zooms: readonly ZoomRange[], timeMs: number, durationMs: number, defaultZoom: number, type: ZoomType = 'follow-click-groups', lengthMs = DEFAULT_ZOOM_LENGTH_MS, style: ZoomStyle = {}): { zooms: ZoomRange[]; zoom?: ZoomRange; error?: string } {
  const free = freeRangeAt(zooms, timeMs, durationMs)
  if (!free) return { zooms: [...zooms], error: 'Could not insert zoom at currently selected time' }
  const start = Math.max(free.start, Math.min(timeMs, free.end - MIN_ZOOM_MS))
  const end = Math.min(free.end, start + lengthMs)
  if (end - start < MIN_ZOOM_MS) return { zooms: [...zooms], error: 'Could not insert zoom at currently selected time' }
  const zoom = makeZoom(start, end, defaultZoom, { type, ...style })
  return { zooms: sorted([...zooms, zoom]), zoom }
}

/** Dragging an edge or the whole zoom, clamped to neighbours, the recording and the 1 s minimum. */
export function moveZoom(zooms: readonly ZoomRange[], id: string, patch: { startMs?: number; endMs?: number }, durationMs: number): ZoomRange[] {
  const list = sorted(zooms)
  const i = list.findIndex((z) => z.id === id)
  const z = list[i]
  if (!z) return list
  const minStart = list[i - 1]?.endMs ?? 0
  const maxEnd = list[i + 1]?.startMs ?? durationMs
  let startMs = patch.startMs ?? z.startMs
  let endMs = patch.endMs ?? z.endMs
  if (patch.startMs !== undefined && patch.endMs !== undefined) {
    const len = endMs - startMs
    startMs = Math.max(minStart, Math.min(maxEnd - len, startMs))
    endMs = startMs + len
  } else if (patch.startMs !== undefined) {
    startMs = Math.max(minStart, Math.min(endMs - MIN_ZOOM_MS, startMs))
  } else {
    endMs = Math.min(maxEnd, Math.max(startMs + MIN_ZOOM_MS, endMs))
  }
  list[i] = { ...z, startMs: Math.round(startMs), endMs: Math.round(endMs) }
  return list
}

export function updateZoom(zooms: readonly ZoomRange[], id: string, patch: Partial<ZoomRange>): ZoomRange[] {
  return zooms.map((z) => (z.id === id ? { ...z, ...patch, ...(patch.zoom !== undefined ? { zoom: clampZoom(patch.zoom) } : {}) } : z))
}

/** Spec 111: ±0.2 on the zoom grid. */
export function stepZoomLevel(z: ZoomRange, direction: 1 | -1): ZoomRange {
  const next = direction > 0 ? Math.floor(z.zoom / ZOOM_STEP + 1e-6) * ZOOM_STEP + ZOOM_STEP : z.zoom - ZOOM_STEP
  return { ...z, zoom: clampZoom(next) }
}

/** Spec 110. */
export function applyLevelToAll(zooms: readonly ZoomRange[], id: string): ZoomRange[] {
  const level = zooms.find((z) => z.id === id)?.zoom
  return level === undefined ? [...zooms] : zooms.map((z) => ({ ...z, zoom: level }))
}

/** Spec 117. */
export function setAllDisabled(zooms: readonly ZoomRange[], disabled: boolean): ZoomRange[] {
  return zooms.map((z) => ({ ...z, isDisabled: disabled }))
}

/** Spec 119: a copy right after the original, capped at the next zoom; nothing when under 1 s is free. */
export function duplicateZoom(zooms: readonly ZoomRange[], id: string, durationMs: number): ZoomRange[] {
  const list = sorted(zooms)
  const i = list.findIndex((z) => z.id === id)
  const z = list[i]
  if (!z) return list
  const cap = list[i + 1]?.startMs ?? durationMs
  const end = Math.min(cap, z.endMs + (z.endMs - z.startMs))
  if (end - z.endMs < MIN_ZOOM_MS) return list
  return sorted([...list, { ...z, id: newZoomId(), startMs: z.endMs, endMs: end, isSystem: false }])
}

/** Spec 120. */
export function zoomSettings(z: ZoomRange): ZoomSettings {
  return { type: z.type, zoom: z.zoom, isDisabled: z.isDisabled, manualTargetPoint: { ...z.manualTargetPoint }, snapToEdgesRatio: z.snapToEdgesRatio }
}

/** Spec 121: same rules as clip splitting but with a 100 ms minimum per part. */
export function splitZoom(zooms: readonly ZoomRange[], timeMs: number): { zooms: ZoomRange[]; error?: string } {
  const list = sorted(zooms)
  const i = list.findIndex((z) => timeMs > z.startMs && timeMs < z.endMs)
  const z = list[i]
  if (!z) return { zooms: list, error: 'No zoom at the playhead' }
  if (timeMs - z.startMs < MIN_SPLIT_MS || z.endMs - timeMs < MIN_SPLIT_MS) return { zooms: list, error: 'The part you want to cut is too short' }
  const left = { ...z, endMs: Math.round(timeMs) }
  const right = { ...z, id: newZoomId(), startMs: Math.round(timeMs), isSystem: false }
  return { zooms: [...list.slice(0, i), left, right, ...list.slice(i + 1)] }
}

export function removeZoom(zooms: readonly ZoomRange[], id: string): ZoomRange[] {
  return zooms.filter((z) => z.id !== id)
}

export function zoomAt(zooms: readonly ZoomRange[], timeMs: number): ZoomRange | null {
  return zooms.find((z) => !z.isDisabled && timeMs >= z.startMs && timeMs < z.endMs) ?? null
}

export const isAutoType = (t: ZoomType): boolean => t !== 'manual'

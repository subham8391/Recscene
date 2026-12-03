/**
 * The Story strip (design system, Story strip): the recording as scene
 * cards, one per clip, with the removed spans between them kept as faded
 * cards so a cut is never lost. Everything here is derived from `clips`,
 * the transcript and the tracks; nothing is stored.
 */
import { clipOutputMs, outputOffsets, sorted, type Clip } from './clips'
import type { TranscriptWord } from './captions'
import type { ZoomRange } from './zooms'
import { isLoupe } from './zooms'
import { LAYOUT_NAMES, type CameraLayout } from './cameraLayout'
import { maskLabel, type Mask } from './masks'
import type { VoiceOver } from './voiceovers'
import { speedLabel } from './playback'

export type BadgeTrack = 'zoom' | 'layout' | 'mask' | 'shortcut' | 'caption' | 'voice' | 'clip'

export interface SceneBadge {
  track: BadgeTrack
  label: string
}

export interface SceneCard {
  kind: 'clip' | 'cut'
  /** The clip's id for a clip card; for a cut card, the neighbouring clip whose edge restores the span. */
  clipId: string
  /** Which edge of `clipId` to extend to restore a cut card. */
  restoreEdge?: 'start' | 'end'
  /** 1-based clip number; cut cards carry the number of the clip after them (0 before the first). */
  index: number
  sourceStartMs: number
  sourceEndMs: number
  /** Where the card starts on the output timeline; cut cards sit where the gap would play. */
  outputStartMs: number
  /** Output duration for a clip (after its speed); source duration for a cut. */
  durationMs: number
  title: string
  /** True when the title came from the transcript rather than the clip number. */
  spoken: boolean
  badges: SceneBadge[]
}

export interface SceneSources {
  transcript?: readonly TranscriptWord[] | null
  zooms?: readonly ZoomRange[]
  layouts?: readonly CameraLayout[]
  masks?: readonly Mask[]
  voiceOvers?: readonly VoiceOver[]
  /** Caption cue starts in source time; the caption badge counts them. */
  captionStarts?: readonly number[]
  /** Keystroke overlays in source time. */
  shortcutTimes?: readonly number[]
}

export const SCENE_TITLE_MAX = 48
export const CUT_TITLE = 'Removed'
/** Gaps shorter than this are rounding between the video's length and the clip's end, not a cut. */
export const MIN_CUT_MS = 50

const overlaps = (aStart: number, aEnd: number, bStart: number, bEnd: number): boolean => aStart < bEnd && bStart < aEnd
const within = (t: number, start: number, end: number): boolean => t >= start && t < end

/** The first sentence spoken inside the span, cut to a card's width with an ellipsis. */
export function sceneTitle(words: readonly TranscriptWord[] | null | undefined, startMs: number, endMs: number, max = SCENE_TITLE_MAX): string | null {
  if (!words) return null
  const inSpan = words.filter((w) => !w.hidden && w.startMs >= startMs && w.startMs < endMs && w.text.trim())
  if (!inSpan.length) return null
  const parts: string[] = []
  for (const w of inSpan) {
    parts.push(w.text.trim())
    if (/[.!?]$/.test(w.text.trim())) break
  }
  const text = parts.join(' ').replace(/\s+/g, ' ')
  if (text.length <= max) return text
  const cut = text.slice(0, max - 1)
  const space = cut.lastIndexOf(' ')
  return `${(space > max / 2 ? cut.slice(0, space) : cut).trimEnd()}…`
}

/** Track chips for what plays inside a clip: counts for zooms, names for layouts and masks, speed when not 1×. */
export function sceneBadges(clip: Clip, s: SceneSources): SceneBadge[] {
  const out: SceneBadge[] = []
  const a = clip.sourceStartMs
  const b = clip.sourceEndMs
  const zooms = (s.zooms ?? []).filter((z) => !z.isDisabled && overlaps(a, b, z.startMs, z.endMs))
  const loupes = zooms.filter((z) => isLoupe(z)).length
  const plain = zooms.length - loupes
  if (plain) out.push({ track: 'zoom', label: plain === 1 ? 'Zoom' : `${plain} zooms` })
  if (loupes) out.push({ track: 'zoom', label: loupes === 1 ? 'Loupe' : `${loupes} loupes` })
  const layouts = (s.layouts ?? []).filter((l) => !l.isDisabled && overlaps(a, b, l.sourceStartMs, l.sourceEndMs))
  for (const name of new Set(layouts.map((l) => shortLayoutName(l.type)))) out.push({ track: 'layout', label: name })
  const masks = (s.masks ?? []).filter((m) => !m.isDisabled && overlaps(a, b, m.sourceStartMs, m.sourceEndMs))
  for (const name of new Set(masks.map(maskLabel))) {
    const n = masks.filter((m) => maskLabel(m) === name).length
    out.push({ track: 'mask', label: n === 1 ? name : `${n} ${name.toLowerCase()}s` })
  }
  const keys = (s.shortcutTimes ?? []).filter((t) => within(t, a, b)).length
  if (keys) out.push({ track: 'shortcut', label: keys === 1 ? 'Key' : `${keys} keys` })
  const captions = (s.captionStarts ?? []).filter((t) => within(t, a, b)).length
  if (captions) out.push({ track: 'caption', label: captions === 1 ? 'Caption' : `${captions} captions` })
  const voices = (s.voiceOvers ?? []).filter((v) => !v.isDisabled && within(v.sourceStartMs, a, b))
  for (const v of voices) out.push({ track: 'voice', label: v.ai ? `AI · ${v.ai.voiceId.charAt(0).toUpperCase()}${v.ai.voiceId.slice(1)}` : 'Voice' })
  if (clip.speed !== 1) out.push({ track: 'clip', label: speedLabel(clip.speed) })
  if (clip.hideCursor) out.push({ track: 'clip', label: 'No cursor' })
  return out
}

const shortLayoutName = (type: CameraLayout['type']): string => ({ both: 'Overlay', split: 'Split', cutout: 'Cutout', 'only-camera': 'Camera', 'only-screen': 'No camera' })[type] ?? LAYOUT_NAMES[type]

/** One card per clip in order, with a cut card for every removed span (before, between and after the clips). */
export function sceneCards(clips: readonly Clip[], sourceDurationMs: number, s: SceneSources = {}): SceneCard[] {
  const list = sorted(clips)
  const offsets = outputOffsets(list)
  const cards: SceneCard[] = []
  const cut = (startMs: number, endMs: number, clipId: string, edge: 'start' | 'end', index: number, outputStartMs: number): void => {
    if (endMs - startMs < MIN_CUT_MS) return
    const title = sceneTitle(s.transcript, startMs, endMs)
    cards.push({ kind: 'cut', clipId, restoreEdge: edge, index, sourceStartMs: startMs, sourceEndMs: endMs, outputStartMs, durationMs: endMs - startMs, title: title ?? CUT_TITLE, spoken: title !== null, badges: [] })
  }
  list.forEach((c, i) => {
    const start = offsets[i] ?? 0
    const prevEnd = i === 0 ? 0 : (list[i - 1]?.sourceEndMs ?? 0)
    cut(prevEnd, c.sourceStartMs, c.id, 'start', i, start)
    const title = sceneTitle(s.transcript, c.sourceStartMs, c.sourceEndMs)
    cards.push({ kind: 'clip', clipId: c.id, index: i + 1, sourceStartMs: c.sourceStartMs, sourceEndMs: c.sourceEndMs, outputStartMs: start, durationMs: clipOutputMs(c), title: title ?? `Scene ${i + 1}`, spoken: title !== null, badges: sceneBadges(c, s) })
  })
  const last = list[list.length - 1]
  if (last) cut(last.sourceEndMs, sourceDurationMs, last.id, 'end', list.length, (offsets[list.length - 1] ?? 0) + clipOutputMs(last))
  return cards
}

/** The clip card under the playhead (output time), or null over nothing. */
export function sceneAtOutput(cards: readonly SceneCard[], outputMs: number): SceneCard | null {
  const clipsOnly = cards.filter((c) => c.kind === 'clip')
  for (let i = clipsOnly.length - 1; i >= 0; i -= 1) {
    const c = clipsOnly[i]
    if (c && outputMs >= c.outputStartMs) return c
  }
  return clipsOnly[0] ?? null
}

/** "00:08 · 6.4 s" for the time chip; durations under a minute in tenths, longer ones as clock time. */
export function sceneChip(card: SceneCard, formatClock: (ms: number) => string): string {
  const start = formatClock(card.outputStartMs)
  if (card.kind === 'cut') return `${start} · cut ${shortDuration(card.durationMs, formatClock)}`
  return `${start} · ${shortDuration(card.durationMs, formatClock)}`
}

export function shortDuration(ms: number, formatClock: (ms: number) => string): string {
  if (ms < 60_000) return `${(Math.round(ms / 100) / 10).toFixed(1)} s`
  return formatClock(ms)
}

export type TimelineMode = 'story' | 'tracks'
export const TIMELINE_MODE_KEY = 'recscene.timeline.mode'
export const timelineModeFrom = (raw: unknown): TimelineMode => (raw === 'tracks' ? 'tracks' : 'story')

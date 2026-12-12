/**
 * Auto highlight (spec S2, 2026-12-12): the 15-second cut. The beats a
 * recording already has (click clusters, flags and markers, sentence
 * starts, typing runs) are scored and kept in order until the target is
 * reached; the ending always stays as the payoff; no cut lands inside a
 * word. The rest becomes removed spans the Story strip can restore.
 */
import type { ClickEvent } from '../project'
import { cutRanges, type TranscriptWord } from './captions'
import { outputDurationMs, sorted as sortedClips, typingGroups, type Clip, type TypingGroup } from './clips'
import type { Project } from '../project'
import { isFreshRecording } from './summary'
import { automaticZooms } from './zooms'

export type BeatKind = 'click' | 'zoom' | 'flag' | 'sentence' | 'typing' | 'slice' | 'ending'

export interface Beat {
  kind: BeatKind
  /** Source time the beat starts and ends, lead-in included. */
  startMs: number
  endMs: number
  score: number
}

export interface HighlightInput {
  clicks: readonly ClickEvent[]
  /** Flags (⌘⌥⌃F) and markers, in source ms. */
  flags: readonly number[]
  words: readonly TranscriptWord[] | null
  typing: readonly TypingGroup[]
  /** The project's zooms, hand-made or kept: a point of interest each. */
  zooms?: readonly { startMs: number; endMs: number; isDisabled?: boolean }[]
}

export interface HighlightResult {
  clips: Clip[]
  kept: Beat[]
  /** Output length after the cut. */
  totalMs: number
}

export const HIGHLIGHT_TARGETS_MS = [15_000, 30_000, 60_000] as const
export const PAYOFF_MS = 2000
export const LEAD_IN_MS = 250
export const MERGE_MS = 1200
export const BEAT_MAX_MS = 8000
export const HIGHLIGHT_MIN_RECORDING_MS = 45_000
const SCORE: Record<BeatKind, number> = { flag: 4, click: 3, zoom: 3, sentence: 2, typing: 1, slice: 0, ending: 5 }
export const SLICE_MS = 4000
export const FILL_BELOW = 0.6

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))

/** Sentences from the transcript: a sentence starts at the first word and after a word ending in . ! or ?. */
export function sentences(words: readonly TranscriptWord[]): { startMs: number; endMs: number }[] {
  const shown = words.filter((w) => !w.hidden)
  const out: { startMs: number; endMs: number }[] = []
  let start: number | null = null
  let last = 0
  for (const w of shown) {
    if (start === null) start = w.startMs
    last = w.endMs
    if (/[.!?]$/.test(w.text.trim())) { out.push({ startMs: start, endMs: last }); start = null }
  }
  if (start !== null) out.push({ startMs: start, endMs: last })
  return out
}

/** Every candidate beat with its natural window, before merging. */
export function candidateBeats(input: HighlightInput, durationMs: number): Beat[] {
  const beats: Beat[] = []
  for (const z of automaticZooms(input.clicks, durationMs, 2)) beats.push({ kind: 'click', startMs: z.startMs, endMs: Math.min(z.endMs, z.startMs + BEAT_MAX_MS), score: SCORE.click })
  for (const z of input.zooms ?? []) if (!z.isDisabled) beats.push({ kind: 'zoom', startMs: z.startMs, endMs: Math.min(z.endMs, z.startMs + BEAT_MAX_MS), score: SCORE.zoom })
  for (const f of input.flags) beats.push({ kind: 'flag', startMs: clamp(f - 500, 0, durationMs), endMs: clamp(f + 3000, 0, durationMs), score: SCORE.flag })
  for (const s of sentences(input.words ?? [])) beats.push({ kind: 'sentence', startMs: s.startMs, endMs: Math.min(s.endMs, s.startMs + BEAT_MAX_MS), score: SCORE.sentence })
  for (const t of input.typing) beats.push({ kind: 'typing', startMs: t.startMs, endMs: Math.min(t.endMs, t.startMs + BEAT_MAX_MS), score: SCORE.typing })
  return beats.map((b) => ({ ...b, startMs: clamp(b.startMs - LEAD_IN_MS, 0, durationMs), endMs: clamp(b.endMs, 0, durationMs) })).filter((b) => b.endMs - b.startMs >= 400).sort((a, b) => a.startMs - b.startMs)
}

/** Beats that start within MERGE_MS of each other become one, keeping the higher score and the wider window. */
export function mergeBeats(beats: readonly Beat[]): Beat[] {
  const out: Beat[] = []
  for (const b of [...beats].sort((a, c) => a.startMs - c.startMs)) {
    const last = out[out.length - 1]
    if (last && b.startMs - last.startMs <= MERGE_MS) {
      last.endMs = Math.max(last.endMs, b.endMs)
      if (b.score > last.score) { last.score = b.score; last.kind = b.kind }
    } else out.push({ ...b })
  }
  return out
}

/** Moves an edge that falls inside a spoken word to the word's own edge, so a cut never lands mid-word. */
export function snapToWords(startMs: number, endMs: number, words: readonly TranscriptWord[] | null): { startMs: number; endMs: number } {
  if (!words) return { startMs, endMs }
  let s = startMs
  let e = endMs
  for (const w of words) {
    if (w.startMs < s && s < w.endMs) s = w.startMs
    if (w.startMs < e && e < w.endMs) e = w.endMs
  }
  return { startMs: s, endMs: e }
}

/** The cut: kept source ranges become the new clip list; everything else is removed. */
export function highlightCut(clips: readonly Clip[], durationMs: number, targetMs: number, input: HighlightInput): HighlightResult {
  const already = outputDurationMs(clips)
  if (already <= targetMs) return { clips: [...clips], kept: [], totalMs: already }
  const candidates = mergeBeats(candidateBeats(input, durationMs))
  const ending: Beat = { kind: 'ending', startMs: Math.max(0, durationMs - PAYOFF_MS), endMs: durationMs, score: SCORE.ending }
  const budget = Math.max(0, targetMs - PAYOFF_MS)
  const byScore = candidates.filter((b) => b.endMs <= ending.startMs).sort((a, b) => b.score - a.score || a.startMs - b.startMs)
  const kept: Beat[] = []
  let used = 0
  for (const b of byScore) {
    if (used >= budget) break
    kept.push(b)
    used += b.endMs - b.startMs
  }
  // Too few beats to fill the cut: evenly spaced slices across the recording stand in, away from what is kept.
  if (used < budget * FILL_BELOW) {
    const n = Math.ceil((budget - used) / SLICE_MS)
    const span = ending.startMs
    for (let i = 0; i < n && used < budget; i += 1) {
      const start = clamp(Math.round(((i + 0.5) / n) * span - SLICE_MS / 2), 0, Math.max(0, span - SLICE_MS))
      const slice: Beat = { kind: 'slice', startMs: start, endMs: Math.min(span, start + SLICE_MS), score: SCORE.slice }
      if (kept.some((k) => slice.startMs < k.endMs && k.startMs < slice.endMs)) continue
      kept.push(slice)
      used += slice.endMs - slice.startMs
    }
  }
  kept.push(ending)
  kept.sort((a, b) => a.startMs - b.startMs)
  // Kept ranges, snapped to words and merged when they touch.
  const ranges: { startMs: number; endMs: number }[] = []
  for (const b of kept) {
    const r = snapToWords(b.startMs, b.endMs, input.words)
    const last = ranges[ranges.length - 1]
    if (last && r.startMs - last.endMs < 300) last.endMs = Math.max(last.endMs, r.endMs)
    else ranges.push({ ...r })
  }
  const removed: { startMs: number; endMs: number }[] = []
  let cursor = 0
  for (const r of ranges) {
    if (r.startMs - cursor >= 100) removed.push({ startMs: cursor, endMs: r.startMs })
    cursor = Math.max(cursor, r.endMs)
  }
  if (durationMs - cursor >= 100) removed.push({ startMs: cursor, endMs: durationMs })
  const next = removed.length ? cutRanges(sortedClips(clips), removed) : [...clips]
  return { clips: next, kept, totalMs: outputDurationMs(next) }
}

/** The longest highlight length that fits a destination's limit. */
export function highlightTargetFor(limitMs: number): number {
  return [...HIGHLIGHT_TARGETS_MS].reverse().find((t) => t <= limitMs) ?? HIGHLIGHT_TARGETS_MS[0]
}

/** "4 beats kept: 2 clicks, a sentence, the ending." */
export function highlightSummary(result: HighlightResult, targetMs: number): string {
  if (!result.kept.length) return 'Already short enough; nothing was cut.'
  const counts = new Map<BeatKind, number>()
  for (const b of result.kept) counts.set(b.kind, (counts.get(b.kind) ?? 0) + 1)
  const name: Record<BeatKind, [string, string]> = { click: ['a click', 'clicks'], zoom: ['a zoom', 'zooms'], flag: ['a flag', 'flags'], sentence: ['a sentence', 'sentences'], typing: ['a typing run', 'typing runs'], slice: ['a slice', 'evenly spaced slices'], ending: ['the ending', 'the ending'] }
  const parts = (['flag', 'click', 'zoom', 'sentence', 'typing', 'slice', 'ending'] as BeatKind[]).filter((k) => counts.has(k)).map((k) => { const n = counts.get(k)!; return k === 'ending' ? 'the ending' : n === 1 ? name[k][0] : `${n} ${name[k][1]}` })
  const n = result.kept.length
  return `Cut to ${Math.round(targetMs / 1000)} s · ${n} beat${n === 1 ? '' : 's'} kept: ${parts.join(', ')}.`
}

/** The beats of a project as it was opened, for the cut. */
export function highlightInputOf(p: Project, markers: readonly { timeMs: number }[]): HighlightInput {
  return { clicks: p.recording.clicks, flags: [...p.meta.recordingFlags, ...markers.map((m) => m.timeMs)], words: p.transcript?.words ?? null, typing: typingGroups(p.recording.keys).filter((g) => !p.config.resolvedTypingSuggestions.includes(g.startMs)), zooms: p.zooms }
}

/** Spec S2: a fresh recording opened as a vertical clip (the Social clip purpose) over 45 s is cut to 15 s once, on open. */
export function openingHighlight(p: Project, markers: readonly { timeMs: number }[]): { project: Project; result: HighlightResult } | null {
  if (!isFreshRecording(p) || p.config.defaultOutputAspectRatio !== '9:16' || p.recording.durationMs < HIGHLIGHT_MIN_RECORDING_MS) return null
  const result = highlightCut(p.clips, p.recording.durationMs, HIGHLIGHT_TARGETS_MS[0], highlightInputOf(p, markers))
  return result.kept.length ? { project: { ...p, clips: result.clips }, result } : null
}

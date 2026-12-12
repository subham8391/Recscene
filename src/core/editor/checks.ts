/**
 * Checks before export (spec S1, 2026-12-12): what will look wrong in the
 * export, listed before the wait, each with a fix where one exists. Every
 * check is a pure function of the project, the clips and the chosen
 * target; nothing is blocked, the list is the honest part.
 */
import type { Project } from '../project'
import { clipAtSource, outputDurationMs, sorted as sortedClips, sourceToOutput, trimClip, applyTypingSuggestion, type Clip, type TypingGroup } from './clips'
import { MIN_ZOOM_MS, removeZoom, updateZoom } from './zooms'
import type { TimeRange } from './speech'
import type { ShareTargetId } from './shareTargets'
import type { ExportSettings } from './exportSettings'
import { tightenCaptions, WORD_BUDGET } from './captions'
import { highlightTargetFor } from './highlight'

export type CheckLevel = 'ok' | 'look' | 'show'
export type CheckId = 'zoomAcrossCut' | 'captionUnderCamera' | 'captionsOverBudget' | 'micSilent' | 'silenceEdges' | 'cursorLeavesFrame' | 'tooLong' | 'textTooSmall' | 'typingAtOneX' | 'cameraHidden' | 'unfinished'

export interface CheckFix {
  label: string
  /** An editor action id, when the fix is one; else the fix is an edit `applyCheckFix` returns. */
  action?: string
  /** Spec S2: the fix is the highlight cut to this length. */
  highlightMs?: number
}

export interface Check {
  id: CheckId
  level: CheckLevel
  /** One sentence in the past or present tense; the passed form when the level is ok. */
  text: string
  fix?: CheckFix
}

export interface CheckContext {
  clips: readonly Clip[]
  sourceDurationMs: number
  /** Speech spans of the microphone in source time, or null when not analysed. */
  speech: readonly TimeRange[] | null
  /** Unresolved typing runs. */
  typing: readonly TypingGroup[]
  typingSpeed: number
  /** Cursor samples as fractions of the recording, with their source time. */
  cursor: readonly { timeMs: number; x: number; y: number }[]
  target: ShareTargetId
  settings: Pick<ExportSettings, 'format'>
  /** Output width over height. */
  ratio: number
  /** Specs 285 / 205: work the export would wait for. */
  matteState: 'idle' | 'running' | 'ready' | 'failed'
  cutoutInUse: boolean
  generating: boolean
  /** Spec S5: cues over the word budget, counted by the editor. */
  cuesOverBudget?: number
}

/** Output length each destination accepts, in milliseconds; null means no limit. */
export const TARGET_LIMITS_MS: Partial<Record<ShareTargetId, number>> = { social: 140_000, chat: 300_000, docs: 30_000 }
export const TARGET_NAMES: Record<ShareTargetId, string> = { youtube: 'YouTube', social: 'X and LinkedIn', chat: 'Slack or email', docs: 'Docs and GitHub', edit: 'editing apps', web: 'the web', hero: 'a website hero', card: 'a feature card', custom: 'the custom settings' }

export const EDGE_SILENCE_MS = 1500
export const EDGE_KEEP_MS = 300
export const CURSOR_OUT_MS = 500
export const TYPING_SLOW_MS = 4000
export const SMALL_TEXT_WIDTH = 1600

const clock = (ms: number): string => {
  const s = Math.max(0, Math.round(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
const seconds = (ms: number): string => `${(Math.round(ms / 100) / 10).toFixed(1)} s`

/** Clip edges inside the source that a zoom must not straddle: a gap between clips, or a speed change. */
export function cutEdges(clips: readonly Clip[]): number[] {
  const list = sortedClips(clips)
  const edges: number[] = []
  for (let i = 1; i < list.length; i += 1) {
    const prev = list[i - 1]!
    const next = list[i]!
    if (next.sourceStartMs > prev.sourceEndMs) edges.push(prev.sourceEndMs, next.sourceStartMs)
    else if (prev.speed !== next.speed) edges.push(next.sourceStartMs)
  }
  return edges
}

/** The zoom that straddles a cut, if any, with the first edge inside it. */
export function zoomAcrossCut(p: Project, clips: readonly Clip[]): { zoomIndex: number; zoomId: string; edgeMs: number } | null {
  const edges = cutEdges(clips)
  const zooms = p.zooms.filter((z) => !z.isDisabled)
  for (const z of zooms) {
    const edge = edges.find((e) => e > z.startMs && e < z.endMs)
    if (edge !== undefined && sourceToOutput(clips, z.startMs) !== null) return { zoomIndex: p.zooms.indexOf(z) , zoomId: z.id, edgeMs: edge }
  }
  return null
}

/** Silence before the first word and after the last, in output milliseconds. */
export function edgeSilence(speech: readonly TimeRange[], clips: readonly Clip[]): { startMs: number; endMs: number } {
  const total = outputDurationMs(clips)
  const starts = speech.map((r) => sourceToOutput(clips, r.startMs)).filter((v): v is number => v !== null)
  const ends = speech.map((r) => sourceToOutput(clips, r.endMs)).filter((v): v is number => v !== null)
  if (!starts.length || !ends.length) return { startMs: 0, endMs: 0 }
  return { startMs: Math.max(0, Math.min(...starts)), endMs: Math.max(0, total - Math.max(...ends)) }
}

/** The longest run of cursor samples outside the crop, in source time. */
export function cursorOutside(cursor: readonly { timeMs: number; x: number; y: number }[], crop: { x: number; y: number; width: number; height: number } | null, clips: readonly Clip[]): { atMs: number; forMs: number } | null {
  if (!crop || cursor.length < 2) return null
  let best: { atMs: number; forMs: number } | null = null
  let runStart: number | null = null
  for (let i = 0; i < cursor.length; i += 1) {
    const s = cursor[i]!
    const inside = s.x >= crop.x && s.x <= crop.x + crop.width && s.y >= crop.y && s.y <= crop.y + crop.height
    const shown = clipAtSource(clips, s.timeMs) !== null
    if (!inside && shown) {
      if (runStart === null) runStart = s.timeMs
      const forMs = s.timeMs - runStart
      if (forMs > (best?.forMs ?? 0)) best = { atMs: runStart, forMs }
    } else runStart = null
  }
  return best && best.forMs >= CURSOR_OUT_MS ? best : null
}

/** Every check, in the order the list shows them: what will show first, then what is worth a look, then passed. */
export function runChecks(p: Project, ctx: CheckContext): Check[] {
  const out: Check[] = []
  const total = outputDurationMs(ctx.clips)

  const across = zoomAcrossCut(p, ctx.clips)
  out.push(across
    ? { id: 'zoomAcrossCut', level: 'show', text: `Zoom ${across.zoomIndex + 1} crosses the cut at ${clock(sourceToOutput(ctx.clips, across.edgeMs) ?? across.edgeMs)} · the camera would jump mid-move`, fix: { label: 'Fix' } }
    : { id: 'zoomAcrossCut', level: 'ok', text: 'No zoom crosses a cut' })

  const cam = p.recording.camera && !p.config.hideCamera && p.config.defaultLayout.type === 'both' && p.config.defaultLayout.cameraPositionPoint.y > 0.6
  out.push(p.config.showTranscript && p.transcript && p.config.captionPosition === 'bottom' && cam
    ? { id: 'captionUnderCamera', level: 'look', text: 'Captions sit under the camera overlay at the bottom', fix: { label: 'Move under screen' } }
    : { id: 'captionUnderCamera', level: 'ok', text: 'Captions have their own room' })

  if (p.config.showTranscript && p.transcript) {
    const n = ctx.cuesOverBudget ?? 0
    out.push(n > 0 && !p.config.captionBudget
      ? { id: 'captionsOverBudget', level: 'look', text: `${n} caption${n === 1 ? '' : 's'} over the ${WORD_BUDGET}-word budget · hard to read at a glance`, fix: { label: 'Tighten' } }
      : { id: 'captionsOverBudget', level: 'ok', text: 'Captions fit the word budget' })
  }

  if (ctx.speech && p.recording.microphone && ctx.speech.length === 0) {
    // Dogfood 2026-12-12: a muted output or an unplugged mic records silence, and nothing else said so.
    out.push({ id: 'micSilent', level: 'look', text: 'The microphone recorded silence · check the input in the recording settings before the next take' })
  } else if (ctx.speech && p.recording.microphone) {
    const e = edgeSilence(ctx.speech, ctx.clips)
    out.push(e.startMs > EDGE_SILENCE_MS || e.endMs > EDGE_SILENCE_MS
      ? { id: 'silenceEdges', level: 'look', text: e.startMs > EDGE_SILENCE_MS && e.endMs > EDGE_SILENCE_MS ? `${seconds(e.startMs)} of silence before the first word and ${seconds(e.endMs)} after the last` : e.startMs > EDGE_SILENCE_MS ? `${seconds(e.startMs)} of silence before the first word` : `${seconds(e.endMs)} of silence after the last word`, fix: { label: 'Trim' } }
      : { id: 'silenceEdges', level: 'ok', text: 'Starts and ends on speech' })
  }

  const outside = cursorOutside(ctx.cursor, p.config.recordingCrop, ctx.clips)
  out.push(outside
    ? { id: 'cursorLeavesFrame', level: 'look', text: `The cursor leaves the crop for ${seconds(outside.forMs)} at ${clock(sourceToOutput(ctx.clips, outside.atMs) ?? outside.atMs)}` }
    : { id: 'cursorLeavesFrame', level: 'ok', text: p.config.recordingCrop ? 'The cursor stays inside the crop' : 'No crop to leave' })

  const limit = TARGET_LIMITS_MS[ctx.target]
  out.push(limit !== undefined && total > limit
    ? { id: 'tooLong', level: 'show', text: `${clock(total)} is longer than ${TARGET_NAMES[ctx.target]} allow (${clock(limit)})`, fix: { label: 'Highlight…', highlightMs: highlightTargetFor(limit) } }
    : { id: 'tooLong', level: 'ok', text: limit !== undefined ? `${clock(total)} fits ${TARGET_NAMES[ctx.target]}` : 'No length limit for this target' })

  const small = ctx.ratio < 1 && p.recording.screen.width > SMALL_TEXT_WIDTH && !p.zooms.some((z) => !z.isDisabled)
  out.push(small
    ? { id: 'textTooSmall', level: 'look', text: `A ${p.recording.screen.width} px wide recording in a vertical frame with no zooms · text will be tiny`, fix: { label: 'Add zooms', action: 'restoreDefaultZooms' } }
    : { id: 'textTooSmall', level: 'ok', text: 'Text keeps a readable size' })

  const slow = ctx.typing.filter((g) => g.endMs - g.startMs > TYPING_SLOW_MS && (clipAtSource(ctx.clips, g.startMs)?.speed ?? 1) === 1)
  out.push(slow.length
    ? { id: 'typingAtOneX', level: 'look', text: `${slow.length} typing run${slow.length === 1 ? '' : 's'} over 4 s plays at 1×`, fix: { label: `Speed up ${Number.isInteger(ctx.typingSpeed) ? ctx.typingSpeed : ctx.typingSpeed.toFixed(1)}×` } }
    : { id: 'typingAtOneX', level: 'ok', text: 'No long typing at 1×' })

  if (p.recording.camera) {
    const hiddenAll = p.config.hideCamera || (p.config.defaultLayout.type === 'only-screen' && p.layouts.every((l) => l.isDisabled || l.type === 'only-screen'))
    out.push(hiddenAll ? { id: 'cameraHidden', level: 'look', text: 'The camera was recorded but is hidden everywhere' } : { id: 'cameraHidden', level: 'ok', text: 'The camera is in the video' })
  }

  const waiting = ctx.cutoutInUse && ctx.matteState !== 'ready' ? 'the camera cutout is still being prepared' : ctx.generating ? 'the transcript is still being generated' : null
  out.push(waiting ? { id: 'unfinished', level: 'show', text: `Export would wait: ${waiting}` } : { id: 'unfinished', level: 'ok', text: 'Nothing is still running' })

  const rank: Record<CheckLevel, number> = { show: 0, look: 1, ok: 2 }
  return out.sort((a, b) => rank[a.level] - rank[b.level])
}

/** The fixes that are one project edit; null when the check has no edit fix (an action, or nothing). */
export function applyCheckFix(check: Check, p: Project, ctx: CheckContext): Project | null {
  switch (check.id) {
    case 'zoomAcrossCut': {
      const hit = zoomAcrossCut(p, ctx.clips)
      if (!hit) return null
      const z = p.zooms.find((x) => x.id === hit.zoomId)!
      return hit.edgeMs - z.startMs >= MIN_ZOOM_MS ? { ...p, zooms: updateZoom(p.zooms, z.id, { endMs: hit.edgeMs }) } : { ...p, zooms: removeZoom(p.zooms, z.id) }
    }
    case 'captionUnderCamera': return { ...p, config: { ...p.config, captionPosition: 'under-screen' } }
    case 'captionsOverBudget': return { ...p, config: tightenCaptions(p.config) }
    case 'silenceEdges': {
      if (!ctx.speech?.length) return null
      const list = sortedClips(ctx.clips)
      const first = list[0]!
      const last = list[list.length - 1]!
      const firstSpeech = Math.min(...ctx.speech.map((r) => r.startMs))
      const lastSpeech = Math.max(...ctx.speech.map((r) => r.endMs))
      let next = list
      if (firstSpeech - EDGE_KEEP_MS > first.sourceStartMs) next = trimClip(next, first.id, 'start', firstSpeech - EDGE_KEEP_MS, ctx.sourceDurationMs)
      if (lastSpeech + EDGE_KEEP_MS < last.sourceEndMs) next = trimClip(next, last.id, 'end', lastSpeech + EDGE_KEEP_MS, ctx.sourceDurationMs)
      return { ...p, clips: next }
    }
    case 'typingAtOneX': {
      let clips = [...ctx.clips]
      const resolved = [...p.config.resolvedTypingSuggestions]
      for (const g of ctx.typing.filter((x) => x.endMs - x.startMs > TYPING_SLOW_MS)) {
        const r = applyTypingSuggestion(clips, g, ctx.typingSpeed)
        clips = r.clips
        if (r.applied) resolved.push(g.startMs)
      }
      return { ...p, clips, config: { ...p.config, resolvedTypingSuggestions: resolved } }
    }
    default: return null
  }
}

/** "3 to look at" or "all clear" for the section heading. */
export function checksHeading(checks: readonly Check[]): string {
  const n = checks.filter((c) => c.level !== 'ok').length
  return n === 0 ? 'all clear' : `${n} to look at`
}

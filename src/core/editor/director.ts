/**
 * The Director (design system, 5-director): a sentence becomes a plan,
 * one row per change, applied as one undo step. This module is the pure
 * part: the brief sent with the request (times, item kinds, transcript
 * words; never frames, audio or file names), the plan vocabulary, a
 * tolerant parser for the provider's answer, and the executor that turns
 * accepted rows into one new project. The main process talks to the
 * provider; the renderer shows the rows.
 */
import type { Project } from '../project'
import { shareTarget, type ShareTargetId } from './shareTargets'
import { clampZoom, makeZoom, type ZoomRange } from './zooms'
import { cutRanges } from './captions'
import { sorted as sortedClips, splitClip, updateClip, type Clip } from './clips'
import { newLayoutId, LAYOUT_NAMES, type CameraLayout, type LayoutType } from './cameraLayout'
import { newMaskId, BLUR_DEFAULT, type Mask, type MaskType } from './masks'
import type { CaptionPosition } from './captions'
import type { BadgeTrack } from './story'

export type DirectorProvider = 'local' | 'openai'

export interface DirectorSettings {
  provider: DirectorProvider
  /** Empty means the provider's default model. */
  model: string
  /** The local server (Ollama's API) when the provider is local. */
  localUrl: string
}

export const DIRECTOR_DEFAULTS: DirectorSettings = { provider: 'local', model: '', localUrl: 'http://127.0.0.1:11434' }
export const DIRECTOR_DEFAULT_MODEL: Record<DirectorProvider, string> = { local: 'llama3.1', openai: 'gpt-4o-mini' }
export const DIRECTOR_SUB = 'Turns a sentence in ⌘K into a plan of changes, applied as one undo. Local runs on this Mac through Ollama and nothing leaves it; OpenAI uses the voice-over key above and sends the text with the project’s times and words, never frames, audio or file names.'
export const NO_LOCAL_MODEL = 'No local model answered. Install Ollama, pull a model (for example `ollama pull llama3.1`) and check the address in Settings › Advanced.'
export const NO_OPENAI_KEY = 'The Director needs the OpenAI key from Settings › Advanced, or a local model.'

export function directorSettingsFrom(raw: Record<string, unknown>): DirectorSettings {
  return {
    provider: raw['directorProvider'] === 'openai' ? 'openai' : 'local',
    model: typeof raw['directorModel'] === 'string' ? raw['directorModel'].trim() : '',
    localUrl: typeof raw['directorLocalUrl'] === 'string' && raw['directorLocalUrl'].trim() ? raw['directorLocalUrl'].trim().replace(/\/+$/, '') : DIRECTOR_DEFAULTS.localUrl
  }
}

export const directorModel = (s: DirectorSettings): string => s.model || DIRECTOR_DEFAULT_MODEL[s.provider]

/** The footer's second promise. */
export const directorPromise = (s: Pick<DirectorSettings, 'provider'>): string => (s.provider === 'local' ? 'One undo · nothing leaves the Mac' : 'One undo · text only leaves the Mac')

// --- The brief -----------------------------------------------------------------------------

export interface DirectorScope {
  /** "in this clip", "in this zoom". */
  label: string
  startMs: number
  endMs: number
}

export interface ProjectBrief {
  durationMs: number
  playheadMs: number
  hasCamera: boolean
  hasMicrophone: boolean
  scope: DirectorScope | null
  clips: { id: string; startMs: number; endMs: number; speed: number; hideCursor: boolean }[]
  zooms: { id: string; startMs: number; endMs: number; zoom: number; manual: boolean; disabled: boolean }[]
  layouts: { id: string; startMs: number; endMs: number; type: LayoutType; disabled: boolean }[]
  masks: { id: string; startMs: number; endMs: number; type: MaskType; region: Mask['region'] }[]
  voiceOvers: { id: string; startMs: number; durationMs: number; text: string | null }[]
  keystrokes: { timeMs: number; label: string }[]
  /** Transcript words with their start, capped; empty when none was generated. */
  words: { t: number; w: string }[]
  settings: {
    showCaptions: boolean
    captionPosition: CaptionPosition
    captionSize: number
    defaultLayout: LayoutType
    cameraHidden: boolean
    cursorHidden: boolean
    keystrokesShown: boolean
    frame: string | null
    backgroundPadding: number
    corners: number
    clarity: boolean
  }
}

export const BRIEF_WORDS_MAX = 1200
export const BRIEF_KEYS_MAX = 120

/** Everything the Director may know about the project. Times are source milliseconds. */
export function projectBrief(p: Project, sourceDurationMs: number, playheadSourceMs: number, scope: DirectorScope | null = null): ProjectBrief {
  const r = (n: number): number => Math.round(n)
  return {
    durationMs: r(sourceDurationMs),
    playheadMs: r(playheadSourceMs),
    hasCamera: !!p.recording.camera,
    hasMicrophone: !!p.recording.microphone,
    scope,
    clips: sortedClips(p.clips).map((c) => ({ id: c.id, startMs: r(c.sourceStartMs), endMs: r(c.sourceEndMs), speed: c.speed, hideCursor: c.hideCursor })),
    zooms: p.zooms.map((z) => ({ id: z.id, startMs: r(z.startMs), endMs: r(z.endMs), zoom: z.zoom, manual: z.type === 'manual', disabled: z.isDisabled })),
    layouts: p.layouts.map((l) => ({ id: l.id, startMs: r(l.sourceStartMs), endMs: r(l.sourceEndMs), type: l.type, disabled: l.isDisabled })),
    masks: p.masks.map((m) => ({ id: m.id, startMs: r(m.sourceStartMs), endMs: r(m.sourceEndMs), type: m.type, region: m.region })),
    voiceOvers: p.voiceOvers.map((v) => ({ id: v.id, startMs: r(v.sourceStartMs), durationMs: r(v.voiceoverDurationMs), text: v.ai?.text ?? null })),
    keystrokes: p.recording.keys.slice(0, BRIEF_KEYS_MAX).map((k) => ({ timeMs: r(k.timeMs), label: k.label })),
    words: (p.transcript?.words ?? []).filter((w) => !w.hidden).slice(0, BRIEF_WORDS_MAX).map((w) => ({ t: r(w.startMs), w: w.text })),
    settings: {
      showCaptions: p.config.showTranscript,
      captionPosition: p.config.captionPosition,
      captionSize: p.config.transcriptSizeRatio,
      defaultLayout: p.config.defaultLayout.type,
      cameraHidden: p.config.hideCamera,
      cursorHidden: p.config.hideCursor,
      keystrokesShown: p.config.showShortcuts,
      frame: p.config.defaultOutputAspectRatio,
      backgroundPadding: p.config.backgroundPaddingRatio,
      corners: p.config.windowBorderRadius,
      clarity: p.config.clarity
    }
  }
}

// --- The plan ------------------------------------------------------------------------------

export type PlanStep =
  | { kind: 'addZoom'; startMs: number; endMs: number; zoom?: number; x?: number; y?: number; note: string }
  | { kind: 'changeZoom'; id: string; startMs?: number; endMs?: number; zoom?: number; disabled?: boolean; note: string }
  | { kind: 'removeZoom'; id: string; note: string }
  | { kind: 'cut'; startMs: number; endMs: number; note: string }
  | { kind: 'speed'; startMs: number; endMs: number; speed: number; note: string }
  | { kind: 'cursor'; startMs: number; endMs: number; hidden: boolean; note: string }
  | { kind: 'addLayout'; startMs: number; endMs: number; type: LayoutType; x?: number; y?: number; size?: number; note: string }
  | { kind: 'defaultLayout'; type: LayoutType; x?: number; y?: number; size?: number; note: string }
  | { kind: 'camera'; hidden: boolean; note: string }
  | { kind: 'addMask'; startMs: number; endMs: number; type: MaskType; x: number; y: number; width: number; height: number; note: string }
  | { kind: 'removeMask'; id: string; note: string }
  | { kind: 'captions'; show?: boolean; size?: number; position?: CaptionPosition; note: string }
  | { kind: 'keystrokes'; show: boolean; note: string }
  | { kind: 'frame'; ratio: string | null; note: string }
  | { kind: 'background'; padding?: number; corners?: number; note: string }
  | { kind: 'clarity'; on: boolean; note: string }
  | { kind: 'fillers'; note: string }
  | { kind: 'pauses'; note: string }
  | { kind: 'highlight'; targetMs: number; note: string }
  | { kind: 'shareTarget'; id: ShareTargetId; note: string }
  | { kind: 'aiVoice'; atMs: number; text: string; voiceId: string; note: string }

export type PlanKind = PlanStep['kind']

export interface DirectorReply {
  steps: PlanStep[]
  /** A one-line answer when there is nothing to change ("There is no camera in this project"). */
  answer: string | null
  /** Rows the provider sent that could not be read. */
  errors: string[]
}

const LAYOUTS: LayoutType[] = ['both', 'split', 'cutout', 'only-camera', 'only-screen']
const RATIOS = ['16:9', '1:1', '4:3', '9:16', '4:5']
const POSITIONS: CaptionPosition[] = ['top', 'bottom', 'under-screen']
const TARGETS: ShareTargetId[] = ['youtube', 'social', 'chat', 'docs', 'edit', 'web', 'custom']

/** The vocabulary, as the provider reads it. Kept as text so the prompt and the parser never drift apart in spirit. */
export const PLAN_VOCABULARY = `Each step is an object with "kind", a short past-tense "note" (what the row says to the person), and the fields of that kind. Times are source milliseconds from the brief. Fractions x, y, width, height, size are 0–1 of the frame.
- addZoom {startMs, endMs, zoom? (1–4, default 2), x?, y?}: a zoom; with x and y it targets that point, else it follows clicks.
- changeZoom {id, startMs?, endMs?, zoom?, disabled?}
- removeZoom {id}
- cut {startMs, endMs}: removes that footage from the video.
- speed {startMs, endMs, speed (0.5–24)}: that part plays at the speed.
- cursor {startMs, endMs, hidden}: hides or shows the cursor in that part.
- addLayout {startMs, endMs, type (${LAYOUTS.join('|')}), x?, y?, size?}: a camera layout for that part (needs a camera).
- defaultLayout {type, x?, y?, size?}: the camera layout everywhere else.
- camera {hidden}
- addMask {startMs, endMs, type (sensitive-data|highlight), x, y, width, height}
- removeMask {id}
- captions {show?, size? (0.5–2), position? (${POSITIONS.join('|')})}
- keystrokes {show}
- frame {ratio (${RATIOS.join('|')} or null for auto)}
- background {padding? (0–25), corners? (0–60)}
- clarity {on}
- fillers {}: removes filler words from the video (needs a transcript).
- pauses {}: tightens pauses over 1.5 s (needs a transcript).
- highlight {targetMs (15000|30000|60000)}: keeps the best beats and the ending, cuts the rest, so the video runs about that long.
- shareTarget {id (${TARGETS.join('|')})}
- aiVoice {atMs, text, voiceId (nova|atlas|mira)}: an AI voice-over spoken at that time.`

const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() && Number.isFinite(Number(v)) ? Number(v) : undefined)
const bool = (v: unknown): boolean | undefined => (typeof v === 'boolean' ? v : v === 'true' ? true : v === 'false' ? false : undefined)
const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined)

/** One raw object into a step, or a reason it was refused. */
export function parseStep(raw: unknown): { step: PlanStep } | { error: string } {
  if (typeof raw !== 'object' || raw === null) return { error: 'a step that is not an object' }
  const o = raw as Record<string, unknown>
  const kind = str(o['kind']) ?? str(o['action']) ?? str(o['type'])
  const note = str(o['note']) ?? str(o['description']) ?? ''
  const range = (): { startMs: number; endMs: number } | null => {
    const a = num(o['startMs'])
    const b = num(o['endMs'])
    return a !== undefined && b !== undefined && b > a ? { startMs: a, endMs: b } : null
  }
  const id = str(o['id'])
  switch (kind) {
    case 'addZoom': { const r = range(); return r ? { step: { kind, ...r, zoom: num(o['zoom']), x: num(o['x']), y: num(o['y']), note: note || 'Zoom' } } : { error: 'addZoom needs startMs and endMs' } }
    case 'changeZoom': return id ? { step: { kind, id, startMs: num(o['startMs']), endMs: num(o['endMs']), zoom: num(o['zoom']), disabled: bool(o['disabled']), note: note || 'Zoom changed' } } : { error: 'changeZoom needs an id' }
    case 'removeZoom': return id ? { step: { kind, id, note: note || 'Zoom removed' } } : { error: 'removeZoom needs an id' }
    case 'cut': { const r = range(); return r ? { step: { kind, ...r, note: note || 'Cut' } } : { error: 'cut needs startMs and endMs' } }
    case 'speed': { const r = range(); const s = num(o['speed']); return r && s !== undefined && s > 0 ? { step: { kind, ...r, speed: s, note: note || `${s}×` } } : { error: 'speed needs startMs, endMs and speed' } }
    case 'cursor': { const r = range(); const h = bool(o['hidden']); return r && h !== undefined ? { step: { kind, ...r, hidden: h, note: note || (h ? 'Cursor hidden' : 'Cursor shown') } } : { error: 'cursor needs startMs, endMs and hidden' } }
    case 'addLayout': { const r = range(); const t = str(o['type']) as LayoutType | undefined; return r && t && LAYOUTS.includes(t) ? { step: { kind, ...r, type: t, x: num(o['x']), y: num(o['y']), size: num(o['size']), note: note || LAYOUT_NAMES[t] } } : { error: 'addLayout needs startMs, endMs and a layout type' } }
    case 'defaultLayout': { const t = str(o['type']) as LayoutType | undefined; return t && LAYOUTS.includes(t) ? { step: { kind, type: t, x: num(o['x']), y: num(o['y']), size: num(o['size']), note: note || `Default layout · ${LAYOUT_NAMES[t]}` } } : { error: 'defaultLayout needs a layout type' } }
    case 'camera': { const h = bool(o['hidden']); return h !== undefined ? { step: { kind, hidden: h, note: note || (h ? 'Camera hidden' : 'Camera shown') } } : { error: 'camera needs hidden' } }
    case 'addMask': {
      const r = range(); const t = str(o['type']) === 'highlight' ? 'highlight' : 'sensitive-data'
      const x = num(o['x']); const y = num(o['y']); const w = num(o['width']); const h = num(o['height'])
      return r && x !== undefined && y !== undefined && w !== undefined && h !== undefined ? { step: { kind, ...r, type: t, x, y, width: w, height: h, note: note || (t === 'highlight' ? 'Highlight' : 'Blur') } } : { error: 'addMask needs startMs, endMs and a region' }
    }
    case 'removeMask': return id ? { step: { kind, id, note: note || 'Mask removed' } } : { error: 'removeMask needs an id' }
    case 'captions': { const p = str(o['position']) as CaptionPosition | undefined; return { step: { kind, show: bool(o['show']), size: num(o['size']), position: p && POSITIONS.includes(p) ? p : undefined, note: note || 'Captions' } } }
    case 'keystrokes': { const s = bool(o['show']); return s !== undefined ? { step: { kind, show: s, note: note || (s ? 'Keystrokes shown' : 'Keystrokes hidden') } } : { error: 'keystrokes needs show' } }
    case 'frame': { const r = o['ratio']; return r === null || r === 'auto' || (typeof r === 'string' && RATIOS.includes(r)) ? { step: { kind, ratio: r === 'auto' ? null : (r as string | null), note: note || `Frame · ${r ?? 'auto'}` } } : { error: 'frame needs a ratio' } }
    case 'background': return { step: { kind, padding: num(o['padding']), corners: num(o['corners']), note: note || 'Background' } }
    case 'clarity': { const on = bool(o['on']); return on !== undefined ? { step: { kind, on, note: note || (on ? 'Clarity on' : 'Clarity off') } } : { error: 'clarity needs on' } }
    case 'fillers': return { step: { kind, note: note || 'Filler words removed' } }
    case 'pauses': return { step: { kind, note: note || 'Pauses tightened' } }
    case 'highlight': { const t = num(o['targetMs']); return t !== undefined && t > 0 ? { step: { kind, targetMs: t, note: note || `Cut to ${Math.round(t / 1000)} s` } } : { error: 'highlight needs targetMs' } }
    case 'shareTarget': { const t = str(o['id']) as ShareTargetId | undefined; return t && TARGETS.includes(t) ? { step: { kind, id: t, note: note || `Share · ${shareTarget(t).name}` } } : { error: 'shareTarget needs a known id' } }
    case 'aiVoice': { const at = num(o['atMs']); const text = str(o['text'])?.trim(); return at !== undefined && text ? { step: { kind, atMs: at, text, voiceId: str(o['voiceId']) ?? 'nova', note: note || 'AI voice-over' } } : { error: 'aiVoice needs atMs and text' } }
    default: return { error: kind ? `unknown step "${kind}"` : 'a step without a kind' }
  }
}

/** The provider's text into a reply: the first JSON object in it, with a "steps" list and an optional "answer". */
export function parsePlan(text: string): DirectorReply {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end <= start) return { steps: [], answer: text.trim().slice(0, 200) || null, errors: ['The answer held no plan.'] }
  let parsed: unknown
  try {
    parsed = JSON.parse(text.slice(start, end + 1))
  } catch {
    return { steps: [], answer: null, errors: ['The plan could not be read.'] }
  }
  const o = (typeof parsed === 'object' && parsed !== null ? parsed : {}) as Record<string, unknown>
  const list = Array.isArray(o['steps']) ? o['steps'] : Array.isArray(o['plan']) ? o['plan'] : []
  const steps: PlanStep[] = []
  const errors: string[] = []
  for (const raw of list) {
    const r = parseStep(raw)
    if ('step' in r) steps.push(r.step)
    else errors.push(r.error)
  }
  const answer = str(o['answer'])?.trim() || null
  return { steps, answer, errors }
}

// --- Rows ---------------------------------------------------------------------------------

export interface PlanRow {
  /** Source time the row is about, or null for a project setting. */
  timeMs: number | null
  track: BadgeTrack | 'project' | 'cut'
  chip: string
  text: string
}

export function describeStep(s: PlanStep): PlanRow {
  switch (s.kind) {
    case 'addZoom': return { timeMs: s.startMs, track: 'zoom', chip: `Zoom ${(s.zoom ?? 2).toFixed(1).replace(/\.0$/, '')}×`, text: s.note }
    case 'changeZoom': return { timeMs: s.startMs ?? null, track: 'zoom', chip: 'Zoom', text: s.note }
    case 'removeZoom': return { timeMs: null, track: 'zoom', chip: 'Zoom', text: s.note }
    case 'cut': return { timeMs: s.startMs, track: 'cut', chip: 'Cut', text: s.note }
    case 'speed': return { timeMs: s.startMs, track: 'clip', chip: `${s.speed}×`, text: s.note }
    case 'cursor': return { timeMs: s.startMs, track: 'clip', chip: 'Cursor', text: s.note }
    case 'addLayout': return { timeMs: s.startMs, track: 'layout', chip: LAYOUT_NAMES[s.type], text: s.note }
    case 'defaultLayout': return { timeMs: null, track: 'layout', chip: 'Camera', text: s.note }
    case 'camera': return { timeMs: null, track: 'layout', chip: 'Camera', text: s.note }
    case 'addMask': return { timeMs: s.startMs, track: 'mask', chip: s.type === 'highlight' ? 'Highlight' : 'Blur', text: s.note }
    case 'removeMask': return { timeMs: null, track: 'mask', chip: 'Mask', text: s.note }
    case 'captions': return { timeMs: null, track: 'caption', chip: 'Captions', text: s.note }
    case 'keystrokes': return { timeMs: null, track: 'shortcut', chip: 'Keys', text: s.note }
    case 'frame': case 'background': case 'clarity': case 'shareTarget': return { timeMs: null, track: 'project', chip: s.kind === 'frame' ? 'Frame' : s.kind === 'background' ? 'Look' : s.kind === 'clarity' ? 'Enhance' : 'Share', text: s.note }
    case 'fillers': case 'pauses': return { timeMs: null, track: 'cut', chip: 'Enhance', text: s.note }
    case 'highlight': return { timeMs: null, track: 'cut', chip: 'Highlight', text: s.note }
    case 'aiVoice': return { timeMs: s.atMs, track: 'voice', chip: 'AI voice', text: s.note }
  }
}

// --- The executor --------------------------------------------------------------------------

export interface ApplyContext {
  sourceDurationMs: number
  defaultZoomLevel: number
  /** Enhance passes need these; the Editor passes the functions it already uses. */
  fillers?: (clips: readonly Clip[]) => Clip[]
  pauses?: (clips: readonly Clip[]) => Clip[]
  highlight?: (clips: readonly Clip[], targetMs: number) => Clip[]
}

export interface ApplyResult {
  project: Project
  applied: PlanStep[]
  skipped: { step: PlanStep; reason: string }[]
  /** Steps that act outside the project document; the Editor runs them after the edit. */
  effects: Extract<PlanStep, { kind: 'shareTarget' | 'aiVoice' }>[]
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))
const overlaps = (a: { startMs: number; endMs: number }, list: readonly { startMs: number; endMs: number }[]): boolean => list.some((x) => a.startMs < x.endMs && x.startMs < a.endMs)

/** Splits the clips at both ends of the range and returns the ids of the clips inside it. */
function clipsWithin(clips: readonly Clip[], startMs: number, endMs: number): { clips: Clip[]; ids: string[] } {
  let list = sortedClips(clips)
  for (const t of [startMs, endMs]) {
    const r = splitClip(list, t)
    if (!r.error) list = r.clips
  }
  const ids = list.filter((c) => c.sourceStartMs >= startMs - 1 && c.sourceEndMs <= endMs + 1).map((c) => c.id)
  return { clips: list, ids }
}

/** Every accepted row applied in order to one new project; rows that cannot apply are skipped with a reason, never guessed. */
export function applyPlan(project: Project, steps: readonly PlanStep[], ctx: ApplyContext): ApplyResult {
  let p: Project = { ...project, config: { ...project.config } }
  const applied: PlanStep[] = []
  const skipped: ApplyResult['skipped'] = []
  const effects: ApplyResult['effects'] = []
  const D = ctx.sourceDurationMs
  const inRange = (s: { startMs: number; endMs: number }): { startMs: number; endMs: number } | null => {
    const a = clamp(s.startMs, 0, D)
    const b = clamp(s.endMs, 0, D)
    return b - a >= 100 ? { startMs: a, endMs: b } : null
  }
  for (const step of steps) {
    const skip = (reason: string): void => { skipped.push({ step, reason }) }
    switch (step.kind) {
      case 'addZoom': {
        const r = inRange(step)
        if (!r || r.endMs - r.startMs < 1000) { skip('a zoom needs at least a second'); break }
        if (overlaps(r, p.zooms)) { skip('overlaps a zoom that is already there'); break }
        const manual = step.x !== undefined && step.y !== undefined
        const z: ZoomRange = makeZoom(r.startMs, r.endMs, step.zoom ?? ctx.defaultZoomLevel, manual ? { type: 'manual', manualTargetPoint: { x: clamp(step.x!, 0, 1), y: clamp(step.y!, 0, 1) } } : {})
        p = { ...p, zooms: [...p.zooms, z].sort((a, b) => a.startMs - b.startMs) }
        applied.push(step)
        break
      }
      case 'changeZoom': {
        const z = p.zooms.find((x) => x.id === step.id)
        if (!z) { skip(`no zoom "${step.id}"`); break }
        const next: ZoomRange = { ...z, startMs: step.startMs !== undefined ? clamp(step.startMs, 0, D) : z.startMs, endMs: step.endMs !== undefined ? clamp(step.endMs, 0, D) : z.endMs, zoom: step.zoom !== undefined ? clampZoom(step.zoom) : z.zoom, isDisabled: step.disabled ?? z.isDisabled }
        if (next.endMs - next.startMs < 1000) { skip('a zoom needs at least a second'); break }
        if (overlaps(next, p.zooms.filter((x) => x.id !== z.id))) { skip('would overlap another zoom'); break }
        p = { ...p, zooms: p.zooms.map((x) => (x.id === z.id ? next : x)) }
        applied.push(step)
        break
      }
      case 'removeZoom': {
        if (!p.zooms.some((x) => x.id === step.id)) { skip(`no zoom "${step.id}"`); break }
        p = { ...p, zooms: p.zooms.filter((x) => x.id !== step.id) }
        applied.push(step)
        break
      }
      case 'cut': {
        const r = inRange(step)
        if (!r) { skip('nothing to cut there'); break }
        const next = cutRanges(p.clips, [r])
        if (next.length === p.clips.length && next.every((c, i) => c.sourceStartMs === p.clips[i]?.sourceStartMs && c.sourceEndMs === p.clips[i]?.sourceEndMs)) { skip('that part is already cut'); break }
        p = { ...p, clips: next }
        applied.push(step)
        break
      }
      case 'speed':
      case 'cursor': {
        const r = inRange(step)
        if (!r) { skip('the part is too short'); break }
        const { clips, ids } = clipsWithin(p.clips, r.startMs, r.endMs)
        if (!ids.length) { skip('that part is not in the video'); break }
        let next = clips
        for (const id of ids) next = updateClip(next, id, step.kind === 'speed' ? { speed: clamp(step.speed, 0.5, 24) } : { hideCursor: step.hidden })
        p = { ...p, clips: next }
        applied.push(step)
        break
      }
      case 'addLayout': {
        if (!p.recording.camera) { skip('there is no camera in this project'); break }
        const r = inRange(step)
        if (!r || r.endMs - r.startMs < 1000) { skip('a layout needs at least a second'); break }
        if (overlaps(r, p.layouts.map((l) => ({ startMs: l.sourceStartMs, endMs: l.sourceEndMs })))) { skip('overlaps a layout that is already there'); break }
        const l: CameraLayout = { id: newLayoutId(), sourceStartMs: Math.round(r.startMs), sourceEndMs: Math.round(r.endMs), type: step.type, cameraSize: step.size !== undefined ? clamp(step.size, 0.1, 1) : null, cameraPositionPoint: { x: clamp(step.x ?? 1, 0, 1), y: clamp(step.y ?? 1, 0, 1) }, isDisabled: false }
        p = { ...p, layouts: [...p.layouts, l].sort((a, b) => a.sourceStartMs - b.sourceStartMs) }
        applied.push(step)
        break
      }
      case 'defaultLayout': {
        if (!p.recording.camera) { skip('there is no camera in this project'); break }
        const d = p.config.defaultLayout
        p = { ...p, config: { ...p.config, hideCamera: false, defaultLayout: { ...d, type: step.type, cameraSize: step.size !== undefined ? clamp(step.size, 0.1, 1) : d.cameraSize, cameraPositionPoint: step.x !== undefined && step.y !== undefined ? { x: clamp(step.x, 0, 1), y: clamp(step.y, 0, 1) } : d.cameraPositionPoint } } }
        applied.push(step)
        break
      }
      case 'camera': {
        if (!p.recording.camera) { skip('there is no camera in this project'); break }
        p = { ...p, config: { ...p.config, hideCamera: step.hidden } }
        applied.push(step)
        break
      }
      case 'addMask': {
        const r = inRange(step)
        if (!r || r.endMs - r.startMs < 500) { skip('a mask needs at least half a second'); break }
        if (overlaps(r, p.masks.map((m) => ({ startMs: m.sourceStartMs, endMs: m.sourceEndMs })))) { skip('overlaps a mask that is already there'); break }
        const region = { x: clamp(step.x, 0, 0.99), y: clamp(step.y, 0, 0.99), width: clamp(step.width, 0.01, 1), height: clamp(step.height, 0.01, 1) }
        const m: Mask = { id: newMaskId(), sourceStartMs: Math.round(r.startMs), sourceEndMs: Math.round(r.endMs), type: step.type, region, highlightMaskOpacity: 0.5, blurStrength: BLUR_DEFAULT, featherEdge: true, isDisabled: false }
        p = { ...p, masks: [...p.masks, m].sort((a, b) => a.sourceStartMs - b.sourceStartMs) }
        applied.push(step)
        break
      }
      case 'removeMask': {
        if (!p.masks.some((x) => x.id === step.id)) { skip(`no mask "${step.id}"`); break }
        p = { ...p, masks: p.masks.filter((x) => x.id !== step.id) }
        applied.push(step)
        break
      }
      case 'captions': {
        if (step.show === undefined && step.size === undefined && step.position === undefined) { skip('nothing to change'); break }
        p = { ...p, config: { ...p.config, showTranscript: step.show ?? p.config.showTranscript, transcriptSizeRatio: step.size !== undefined ? clamp(step.size, 0.5, 2) : p.config.transcriptSizeRatio, captionPosition: step.position ?? p.config.captionPosition } }
        applied.push(step)
        break
      }
      case 'keystrokes': {
        p = { ...p, config: { ...p.config, showShortcuts: step.show } }
        applied.push(step)
        break
      }
      case 'frame': {
        p = { ...p, config: { ...p.config, defaultOutputAspectRatio: step.ratio } }
        applied.push(step)
        break
      }
      case 'background': {
        if (step.padding === undefined && step.corners === undefined) { skip('nothing to change'); break }
        p = { ...p, config: { ...p.config, backgroundPaddingRatio: step.padding !== undefined ? clamp(Math.round(step.padding), 0, 25) : p.config.backgroundPaddingRatio, windowBorderRadius: step.corners !== undefined ? clamp(Math.round(step.corners), 0, 60) : p.config.windowBorderRadius } }
        applied.push(step)
        break
      }
      case 'clarity': {
        p = { ...p, config: { ...p.config, clarity: step.on } }
        applied.push(step)
        break
      }
      case 'fillers':
      case 'pauses': {
        const pass = step.kind === 'fillers' ? ctx.fillers : ctx.pauses
        if (!p.transcript || !pass) { skip('needs a transcript'); break }
        p = { ...p, clips: pass(p.clips) }
        applied.push(step)
        break
      }
      case 'highlight': {
        if (!ctx.highlight) { skip('the highlight cut is not available here'); break }
        p = { ...p, clips: ctx.highlight(p.clips, Math.max(5000, Math.min(600_000, step.targetMs))) }
        applied.push(step)
        break
      }
      case 'shareTarget':
      case 'aiVoice': {
        effects.push(step)
        applied.push(step)
        break
      }
    }
  }
  return { project: p, applied, skipped, effects }
}

/** The summary card's text after Apply. */
export function planSummaryText(applied: readonly PlanStep[], skipped: readonly { reason: string }[]): string {
  const n = applied.length
  const done = n === 0 ? 'Nothing changed' : `${n} change${n === 1 ? '' : 's'} applied`
  return skipped.length ? `${done}; ${skipped.length} skipped (${skipped.map((s) => s.reason).slice(0, 2).join('; ')}).` : `${done}.`
}

// --- The request ---------------------------------------------------------------------------

export const DIRECTOR_SYSTEM = `You are the Director inside Recscene, a Mac screen recorder's editor. The person types a request; you answer with a plan the editor applies as one undo step. Reply with one JSON object only: {"steps": [...], "answer": "..."}.
${PLAN_VOCABULARY}
Rules: use only kinds from the list and ids, times and words from the brief; never invent items. Keep steps few and exact. If a request needs nothing changed, or cannot be done with this project (no camera, no transcript, no such moment), return an empty "steps" list and a one-line "answer". Never explain at length, never suggest unrelated changes, never ask more than one question. When the brief has a scope, work inside it. Each note is short and in the past tense, as a finished change reads ("Zoom on the sidebar for 2.8 s").`

export function directorMessages(brief: ProjectBrief, request: string): { system: string; user: string } {
  const scope = brief.scope ? `Scope: ${brief.scope.label} (${brief.scope.startMs}–${brief.scope.endMs} ms).\n` : ''
  return { system: DIRECTOR_SYSTEM, user: `${scope}Project brief (JSON):\n${JSON.stringify(brief)}\n\nRequest: ${request.trim()}` }
}

// --- Recipes (spec S6) -------------------------------------------------------------------

/** A plan the Director applied once, kept to run on the next recording: times as fractions of the recording. */
export interface Recipe {
  name: string
  request: string
  createdAt: string
  /** Steps whose time fields are fractions 0–1 of the recording they were made on. */
  steps: PlanStep[]
}

const TIME_FIELDS = ['startMs', 'endMs', 'atMs'] as const

const mapTimes = (step: PlanStep, f: (ms: number) => number): PlanStep => {
  const out = { ...step } as PlanStep & Record<string, unknown>
  for (const k of TIME_FIELDS) if (typeof out[k] === 'number') out[k] = f(out[k] as number)
  return out as PlanStep
}

/** The recipe of a plan: every time rebased onto 0–1 of the recording it was applied to. */
export function recipeFrom(name: string, request: string, steps: readonly PlanStep[], durationMs: number, now = new Date()): Recipe {
  const d = Math.max(1, durationMs)
  return { name: name.trim() || 'Untitled recipe', request, createdAt: now.toISOString(), steps: steps.map((s) => mapTimes(s, (ms) => Math.max(0, Math.min(1, ms / d)))) }
}

/** The recipe's steps on another recording: fractions back to milliseconds, rounded to the frame. */
export function applyRecipe(recipe: Recipe, durationMs: number): PlanStep[] {
  return recipe.steps.map((s) => mapTimes(s, (f) => Math.round(f * durationMs)))
}

/** A safe file name for a recipe. */
export const recipeFileName = (name: string): string => `${name.trim().replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').slice(0, 80) || 'Untitled recipe'}.json`

/** Reads a recipe file's JSON, refusing anything that is not a recipe. */
export function recipeFromJson(raw: unknown): Recipe | null {
  const o = raw as Partial<Recipe> | null
  if (!o || typeof o !== 'object' || typeof o.name !== 'string' || !Array.isArray(o.steps)) return null
  const steps: PlanStep[] = []
  for (const s of o.steps) { const r = parseStep(s); if ('step' in r) steps.push(r.step) }
  return { name: o.name, request: typeof o.request === 'string' ? o.request : '', createdAt: typeof o.createdAt === 'string' ? o.createdAt : new Date(0).toISOString(), steps }
}

// --- Streaming (spec S7) -----------------------------------------------------------------

/**
 * The closed step objects inside an unfinished answer: the rows the person can
 * already read while the model is still writing. Strings are respected, so a
 * brace inside a note does not end a step; the open object at the end is left out.
 */
export function parsePartialPlan(text: string): PlanStep[] {
  const at = text.search(/"steps"\s*:\s*\[/)
  if (at < 0) return []
  const start = text.indexOf('[', at)
  const steps: PlanStep[] = []
  let depth = 0
  let inString = false
  let escaped = false
  let objStart = -1
  for (let i = start + 1; i < text.length; i += 1) {
    const ch = text[i]!
    if (inString) {
      if (escaped) escaped = false
      else if (ch === '\\') escaped = true
      else if (ch === '"') inString = false
      continue
    }
    if (ch === '"') inString = true
    else if (ch === '{') { if (depth === 0) objStart = i; depth += 1 }
    else if (ch === '}') {
      depth -= 1
      if (depth === 0 && objStart >= 0) {
        try {
          const r = parseStep(JSON.parse(text.slice(objStart, i + 1)))
          if ('step' in r) steps.push(r.step)
        } catch {
          /* an object the model is still correcting */
        }
        objStart = -1
      }
    } else if (ch === ']' && depth === 0) break
  }
  return steps
}

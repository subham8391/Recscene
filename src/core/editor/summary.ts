/**
 * The summary toast (design system, Toast): how automation stays honest.
 * When a fresh recording opens, one card says what was done for the
 * person, with Review and Undo all; the same card returns after an Enhance
 * pass or a Director plan. Everything here is derived from the project.
 */
import { defaultProjectConfig, type Project } from '../project'
import { isAutoType } from './zooms'

export interface SummaryAction {
  id: 'review' | 'undoAll' | 'undo' | 'saveRecipe'
  label: string
}

export interface Summary {
  /** The bold lead: "Made it a scene." */
  lead: string
  /** What was done, in the past tense, or why nothing was. */
  text: string
  actions: SummaryAction[]
}

export const SUMMARY_LEAD = 'Made it a scene.'
export const NOTHING_AUTOMATIC = 'Nothing automatic. The recording as it was.'

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`

/** A project straight from a recording: never saved or edited since it was written. */
export const isFreshRecording = (p: Pick<Project, 'updatedAt' | 'lastSavedAt'>): boolean => !p.updatedAt && !p.lastSavedAt

/** The automatic changes a new project opened with, as short phrases in the order the tracks show them. */
export function automaticChanges(p: Project): string[] {
  const out: string[] = []
  const auto = p.zooms.filter((z) => isAutoType(z.type)).length
  if (auto) out.push(`${plural(auto, 'zoom')} from clicks`)
  if (p.recording.camera) {
    if (p.config.hideCamera) out.push('camera hidden')
    else if (p.config.defaultLayout.type === 'cutout') out.push('camera cutout')
    else if (p.config.defaultLayout.type === 'split') out.push('split screen')
    else if (p.config.defaultLayout.type === 'only-camera') out.push('fullscreen camera')
    else out.push('camera overlay')
  }
  if (p.config.showTranscript && p.recording.microphone) out.push(p.transcript ? `captions ready · ${plural(p.transcript.words.length, 'word')}` : 'captions on')
  if (p.config.showShortcuts && p.recording.keys.length) out.push(`${plural(p.recording.keys.length, 'keystroke')} shown`)
  if (p.config.defaultOutputAspectRatio) out.push(`${p.config.defaultOutputAspectRatio} frame`)
  return out
}

/** The card shown when a fresh recording opens; null when nothing automatic happened and nothing is worth saying. */
export function openingSummary(p: Project): Summary {
  const changes = automaticChanges(p)
  if (!changes.length) return { lead: '', text: NOTHING_AUTOMATIC, actions: [] }
  return { lead: SUMMARY_LEAD, text: `${changes.join(', ')}.`, actions: [{ id: 'review', label: 'Review' }, { id: 'undoAll', label: 'Undo all' }] }
}

/** The card after an Enhance pass: what the pass did, with one undo. */
export function passSummary(text: string): Summary {
  return { lead: 'Enhanced.', text, actions: [{ id: 'review', label: 'Review' }, { id: 'undo', label: 'Undo' }] }
}

/** Every automatic change removed as one edit: no generated zooms, and the settings a purpose chose back at their defaults. */
export function withoutAutomaticChanges(p: Project): Project {
  const d = defaultProjectConfig
  return {
    ...p,
    zooms: p.zooms.filter((z) => !isAutoType(z.type)),
    config: { ...p.config, screenMovementSpring: d.screenMovementSpring, defaultLayout: d.defaultLayout, hideCamera: d.hideCamera, showTranscript: false, transcriptSizeRatio: d.transcriptSizeRatio, defaultOutputAspectRatio: d.defaultOutputAspectRatio, showShortcuts: d.showShortcuts }
  }
}

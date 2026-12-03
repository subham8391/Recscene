/**
 * Purposes (design system, Record): what the video is for, chosen before
 * the first frame. A purpose is a preset of existing settings, the
 * automatic zoom level and a share target; it changes only the defaults a
 * new project starts with, and everything stays editable in Make.
 */
import { SPRING_FOCUSED, SPRING_SMOOTH } from './editor/camera'
import type { ShareTargetId } from './editor/shareTargets'
import type { ProjectConfig } from './project'
import type { SourceKind } from './recordingPicker'

export type PurposeId = 'walkthrough' | 'demo' | 'bug' | 'social' | 'plain'

export interface Purpose {
  id: PurposeId
  name: string
  /** One line of what it sets, for the hint under the pills. */
  sub: string
  /** Project config the new project starts with, over the usual seed. */
  config: Partial<ProjectConfig>
  /** How the automatic zooms are made: a multiplier on the preferred level, or none. */
  zooms: 'balanced' | 'subtle' | 'lively' | 'none'
  share: ShareTargetId
}

/** A quicker spring than Focused, for clips that should feel alive. */
export const SPRING_LIVELY = { stiffness: 260, damping: 34, mass: 1.8 }

export const PURPOSES: readonly Purpose[] = [
  { id: 'walkthrough', name: 'Walkthrough', sub: 'Balanced zooms · camera overlay · captions · YouTube', config: { screenMovementSpring: SPRING_FOCUSED, defaultLayout: { type: 'both', cameraSize: 0.35, cameraPositionPoint: { x: 1, y: 1 } }, hideCamera: false, showTranscript: true, transcriptSizeRatio: 1, defaultOutputAspectRatio: null }, zooms: 'balanced', share: 'youtube' },
  { id: 'demo', name: 'Product demo', sub: 'Subtle zooms · camera cutout · no captions · X and LinkedIn', config: { screenMovementSpring: SPRING_SMOOTH, defaultLayout: { type: 'cutout', cameraSize: 0.3, cameraPositionPoint: { x: 1, y: 1 } }, hideCamera: false, showTranscript: false, defaultOutputAspectRatio: null }, zooms: 'subtle', share: 'social' },
  { id: 'bug', name: 'Bug report', sub: 'No zooms · no camera · keystrokes shown · Slack size', config: { hideCamera: true, showShortcuts: true, showTranscript: false, defaultOutputAspectRatio: null }, zooms: 'none', share: 'chat' },
  { id: 'social', name: 'Social clip', sub: 'Lively zooms · 9:16 · large captions · X and LinkedIn', config: { screenMovementSpring: SPRING_LIVELY, defaultOutputAspectRatio: '9:16', showTranscript: true, transcriptSizeRatio: 1.4 }, zooms: 'lively', share: 'social' },
  { id: 'plain', name: 'Plain', sub: 'Nothing automatic: no zooms, no captions, the file as recorded', config: { showTranscript: false, showShortcuts: false, defaultOutputAspectRatio: null }, zooms: 'none', share: 'custom' }
]

export const DEFAULT_PURPOSE: PurposeId = 'walkthrough'

export const purposeById = (id: unknown): Purpose => PURPOSES.find((p) => p.id === id) ?? PURPOSES[0]!

export const isPurposeId = (v: unknown): v is PurposeId => PURPOSES.some((p) => p.id === v)

/** The purpose remembered for a source, else the default. */
export function purposeFor(bySource: Partial<Record<SourceKind, PurposeId>> | undefined, source: SourceKind): PurposeId {
  const id = bySource?.[source]
  return isPurposeId(id) ? id : DEFAULT_PURPOSE
}

/** The purpose's settings over the seed the project would otherwise start with. */
export function applyPurpose(seed: ProjectConfig, purpose: Purpose): ProjectConfig {
  return { ...seed, ...purpose.config }
}

/** The automatic zoom level for the purpose, from the preferred level (null when the preference creates none). */
export function purposeZoomLevel(purpose: Purpose, preferred: number | null): number | null {
  if (purpose.zooms === 'none' || preferred === null) return null
  if (purpose.zooms === 'subtle') return Math.max(1.2, Math.min(preferred, 1.5))
  if (purpose.zooms === 'lively') return Math.max(preferred, 2.5)
  return preferred
}

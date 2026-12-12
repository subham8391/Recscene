/**
 * Share targets (design system, ShareTarget): where the video is going,
 * as rows that each carry a complete export setting. A row is a preset of
 * the existing export settings, nothing more; "Custom" is whatever the
 * controls say when no row matches.
 */
import { estimateExport, formatBytes, type ExportSettings } from './exportSettings'

export type ShareTargetId = 'youtube' | 'social' | 'chat' | 'docs' | 'edit' | 'web' | 'hero' | 'card' | 'custom'

export interface ShareTarget {
  id: ShareTargetId
  name: string
  /** Two or three letters for the mark. */
  mark: string
  /** What the row implies, in a footnote. */
  sub: string
  /** The settings the row applies; null for Custom. */
  settings: ExportSettings | null
  /** Spec S4: the row also writes the poster frame as a PNG beside the movie. */
  poster?: boolean
}

export const SHARE_TARGETS: readonly ShareTarget[] = [
  { id: 'youtube', name: 'YouTube', mark: 'YT', sub: 'MP4 · 1080p 60 · high quality', settings: { format: 'mp4', height: 1080, fps: 60, quality: 'high', gifDisableLoop: false } },
  { id: 'social', name: 'X and LinkedIn', mark: 'X', sub: 'MP4 · 1080p 30 · medium, uploads fast', settings: { format: 'mp4', height: 1080, fps: 30, quality: 'medium', gifDisableLoop: false } },
  { id: 'chat', name: 'Slack or email', mark: 'Sl', sub: 'MP4 · 720p 30 · small enough to attach', settings: { format: 'mp4', height: 720, fps: 30, quality: 'web', gifDisableLoop: false } },
  { id: 'docs', name: 'Docs and GitHub', mark: 'GIF', sub: 'GIF · 720p 24 · plays once', settings: { format: 'gif', height: 720, fps: 24, quality: 'high', gifDisableLoop: true } },
  { id: 'edit', name: 'Keep editing elsewhere', mark: 'Pro', sub: 'ProRes 422 HQ · 1080p 60 · for Final Cut or Resolve', settings: { format: 'prores', height: 1080, fps: 60, quality: 'high', gifDisableLoop: false } },
  { id: 'web', name: 'Web', mark: 'VP9', sub: 'WebM · 1080p 30 · for your own site', settings: { format: 'webm', height: 1080, fps: 30, quality: 'high', gifDisableLoop: false } },
  { id: 'hero', name: 'Website hero', mark: 'Hero', sub: 'MP4 · 1100 × 620 · 30 · loops on the page', settings: { format: 'mp4', height: 720, fps: 30, quality: 'high', gifDisableLoop: false, frame: { width: 1100, height: 620 } } },
  { id: 'card', name: 'Feature card', mark: 'Card', sub: 'MP4 + poster PNG · 720 × 340 · 30 · medium', settings: { format: 'mp4', height: 480, fps: 30, quality: 'medium', gifDisableLoop: false, frame: { width: 720, height: 340 } }, poster: true },
  { id: 'custom', name: 'Custom', mark: '…', sub: 'Your own format, size, frame rate and quality', settings: null }
]

export const shareTarget = (id: ShareTargetId): ShareTarget => SHARE_TARGETS.find((t) => t.id === id) ?? SHARE_TARGETS[SHARE_TARGETS.length - 1]!

const sameFrame = (a: ExportSettings['frame'], b: ExportSettings['frame']): boolean => (!a && !b) || (!!a && !!b && a.width === b.width && a.height === b.height)
const same = (a: ExportSettings, b: ExportSettings): boolean => a.format === b.format && sameFrame(a.frame, b.frame) && (!!a.frame || a.height === b.height) && a.fps === b.fps && (a.format === 'gif' ? a.gifDisableLoop === b.gifDisableLoop : a.format === 'prores' || a.quality === b.quality)

/** The row the settings match, or Custom; the rows are derived, nothing is stored. */
export function shareTargetFor(settings: ExportSettings): ShareTargetId {
  return SHARE_TARGETS.find((t) => t.settings && same(t.settings, settings))?.id ?? 'custom'
}

/** "MP4 · 1080p 60 · High" for the Custom row and the summary line. */
export function shareSummary(s: ExportSettings): string {
  const size = s.frame ? `${s.frame.width} × ${s.frame.height}` : s.height === 2160 ? '4K' : `${s.height}p`
  const name = s.format === 'mp4' ? 'MP4' : s.format === 'gif' ? 'GIF' : s.format === 'webm' ? 'WebM' : 'ProRes 422 HQ'
  const quality = s.format === 'gif' || s.format === 'prores' ? '' : ` · ${s.quality === 'web' ? 'Web' : s.quality === 'medium' ? 'Medium' : 'High'}`
  const loop = s.format === 'gif' ? (s.gifDisableLoop ? ' · plays once' : ' · loops') : ''
  return `${name} · ${size} ${s.fps}${quality}${loop}`
}

/** "~48 MB" for a row, from the bitrate tables, before the wait. */
export function shareEstimate(target: ShareTarget, current: ExportSettings, durationMs: number, ratio: number, sizeFactor?: number): string {
  return `~${formatBytes(estimateExport(target.settings ?? current, durationMs, ratio, undefined, sizeFactor).bytes)}`
}

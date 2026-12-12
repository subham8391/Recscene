/**
 * The poster frame (spec S3, 2026-12-12): the still that stands for the
 * project on the home, in the export dialog and as thumbnail.png. Picked
 * so it tells the story alone: the middle of the first zoom, else the first
 * click after 1.5 s, else the first flag, else a quarter in; never inside a
 * removed span. "Set poster frame" pins one as `config.posterMs` (output).
 */
import type { Project } from '../project'
import { clipAtSource, outputDurationMs, outputToSource, sourceToOutput, sorted as sortedClips, type Clip } from './clips'

export const POSTER_FIRST_CLICK_AFTER_MS = 1500
export const POSTER_DEFAULT_FRACTION = 0.25

const kept = (clips: readonly Clip[], sourceMs: number): boolean => clipAtSource(clips, sourceMs) !== null

/** The automatic pick, in source milliseconds. */
export function autoPosterSourceMs(p: Project, clips: readonly Clip[]): number {
  const list = sortedClips(clips)
  const zoom = [...p.zooms].filter((z) => !z.isDisabled).sort((a, b) => a.startMs - b.startMs).map((z) => (z.startMs + z.endMs) / 2).find((t) => kept(list, t))
  if (zoom !== undefined) return Math.round(zoom)
  const click = [...p.recording.clicks].map((c) => c.timeMs).sort((a, b) => a - b).find((t) => t >= POSTER_FIRST_CLICK_AFTER_MS && kept(list, t))
  if (click !== undefined) return click
  const flag = [...p.meta.recordingFlags].sort((a, b) => a - b).find((t) => kept(list, t))
  if (flag !== undefined) return flag
  return Math.round(outputToSource(list, outputDurationMs(list) * POSTER_DEFAULT_FRACTION))
}

/** The poster in source milliseconds: the pinned frame when it is still in the video, else the automatic pick. */
export function posterSourceMs(p: Project, clips: readonly Clip[]): number {
  const pinned = p.config.posterMs
  if (pinned !== undefined && pinned !== null && pinned >= 0 && pinned <= outputDurationMs(clips)) return Math.round(outputToSource(sortedClips(clips), pinned))
  return autoPosterSourceMs(p, clips)
}

/** The poster on the output timeline, or null when the pick fell in a removed span. */
export function posterOutputMs(p: Project, clips: readonly Clip[]): number | null {
  return sourceToOutput(sortedClips(clips), posterSourceMs(p, clips))
}

export const isPosterPinned = (p: Project): boolean => p.config.posterMs !== undefined && p.config.posterMs !== null

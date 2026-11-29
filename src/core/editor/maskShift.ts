/**
 * Spec 197: masked content shift detection. Frames inside a mask's range are
 * sampled at 2 fps at a quarter of the size; when the region under the mask
 * changes a lot between two samples (the page scrolled), the mask is flagged
 * so the user can check that it still covers what it should.
 */
import type { Mask, MaskRegion } from './masks'

export const SAMPLE_INTERVAL_MS = 500
export const SAMPLE_SCALE = 0.25
/** Mean absolute RGB difference (0–1) above which a sample counts as a shift. */
export const SHIFT_THRESHOLD = 0.12
export const SHIFT_WARNING = 'Data may be visible'

/** The source times to sample for a mask: every half second from its start, and its last moment. */
export function sampleTimes(mask: Pick<Mask, 'sourceStartMs' | 'sourceEndMs'>): number[] {
  const times: number[] = []
  for (let t = mask.sourceStartMs; t < mask.sourceEndMs; t += SAMPLE_INTERVAL_MS) times.push(t)
  const last = Math.max(mask.sourceStartMs, mask.sourceEndMs - 1)
  if (times[times.length - 1] !== last) times.push(last)
  return times
}

/** Where the region sits in a frame of `frame` pixels, and how big its sample is at SAMPLE_SCALE. */
export function regionPixels(region: MaskRegion, frame: { width: number; height: number }, scale = SAMPLE_SCALE): { sx: number; sy: number; sw: number; sh: number; dw: number; dh: number } {
  const sx = Math.round(region.x * frame.width)
  const sy = Math.round(region.y * frame.height)
  const sw = Math.max(1, Math.round(region.width * frame.width))
  const sh = Math.max(1, Math.round(region.height * frame.height))
  return { sx, sy, sw, sh, dw: Math.max(2, Math.round(sw * scale)), dh: Math.max(2, Math.round(sh * scale)) }
}

/** Mean absolute difference of the RGB channels of two RGBA samples, 0–1. */
export function regionDifference(a: Uint8ClampedArray, b: Uint8ClampedArray): number {
  const n = Math.min(a.length, b.length)
  if (n < 4) return 0
  let sum = 0
  let count = 0
  for (let i = 0; i + 3 < n; i += 4) {
    sum += Math.abs(a[i]! - b[i]!) + Math.abs(a[i + 1]! - b[i + 1]!) + Math.abs(a[i + 2]! - b[i + 2]!)
    count += 3
  }
  return sum / (count * 255)
}

export interface ShiftSample {
  timeMs: number
  /** Difference from the previous sample; 0 for the first. */
  diff: number
}

/** The times at which the content under the mask moved. */
export function shiftTimes(samples: readonly ShiftSample[], threshold = SHIFT_THRESHOLD): number[] {
  return samples.filter((s) => s.diff > threshold).map((s) => s.timeMs)
}

/**
 * The Enhance panel (Enhance board): screen clarity (spec 284 as an unsharp
 * pass), filler levels (289–290) and ducking under voice-overs.
 */

export type FillerLevel = 'light' | 'standard' | 'aggressive'

export interface EnhanceConfig {
  /** Spec 284: sharpen the screen when it is drawn larger than its pixels. */
  clarity: boolean
  /** Enhance board: lower mic and system audio while a voice-over plays. */
  duckUnderVoiceOver: boolean
  /** Which fillers "Remove all" takes out. */
  fillerLevel: FillerLevel
}

export const defaultEnhanceConfig: EnhanceConfig = { clarity: true, duckUnderVoiceOver: false, fillerLevel: 'standard' }

export const FILLER_LEVELS: readonly { id: FillerLevel; name: string; sub: string }[] = [
  { id: 'light', name: 'Light', sub: 'Light removes "um" and "uh".' },
  { id: 'standard', name: 'Standard', sub: 'Standard adds "like", "you know".' },
  { id: 'aggressive', name: 'Aggressive', sub: 'Aggressive adds repeated words and pauses over 1.5 s.' }
]

/** Mic and system audio sit at this gain while a voice-over plays (the board: "lowers … by 70 %"). */
export const DUCK_GAIN = 0.3

export const CLARITY_FILTER_ID = 'recscene-clarity'
export const CLARITY_MIN_MIX = 0.2

/**
 * Spec 284: 0 until the screen is drawn at more than 1.02 device pixels per
 * footage pixel, 1 at 1.2×; reduced by motion (full at 4 px per frame or
 * less, none at 8); below 0.2 the pass is skipped.
 */
export function clarityStrength(drawScale: number, motionPx: number): number {
  const s = Math.min(1, Math.max(0, (drawScale - 1.02) / (1.2 - 1.02)))
  const m = Math.min(1, Math.max(0, 1 - (motionPx - 4) / 4))
  const strength = s * m
  return strength < CLARITY_MIN_MIX ? 0 : strength
}

/** A 3 × 3 unsharp kernel for the strength, for an SVG feConvolveMatrix. */
export function clarityKernel(strength: number): string {
  const a = Math.min(1, Math.max(0, strength)) * 0.8
  const f = (v: number): string => (Math.round(v * 1000) / 1000).toString()
  return [0, -a, 0, -a, 1 + 4 * a, -a, 0, -a, 0].map(f).join(' ')
}

/** The inspector's subtitle: "Studio · clarity on". */
export function enhanceSummary(lookName: string, clarity: boolean): string {
  return `${lookName} · clarity ${clarity ? 'on' : 'off'}`
}

/**
 * Spec 79: the seasonal snow. 150 flakes drift down the editor window between
 * 20 December and 5 January when the preference is on; never on the stage
 * canvas or in an export.
 */
export { isSnowSeason } from './settings'

export const FLAKE_COUNT = 150
/** The effect starts this long after the editor opens. */
export const SNOW_START_DELAY_MS = 500

export interface Flake {
  /** Fractions of the window. */
  x: number
  y: number
  /** Pixels. */
  radius: number
  /** Fractions of the window height per second. */
  fall: number
  /** Horizontal sway phase and amplitude (fractions of the width). */
  phase: number
  sway: number
  alpha: number
}

export function createFlakes(count = FLAKE_COUNT, rand: () => number = Math.random): Flake[] {
  const flakes: Flake[] = []
  for (let i = 0; i < count; i += 1) {
    const size = rand()
    flakes.push({ x: rand(), y: rand(), radius: 1 + size * 2.5, fall: 0.04 + size * 0.08, phase: rand() * Math.PI * 2, sway: 0.002 + rand() * 0.006, alpha: 0.35 + size * 0.5 })
  }
  return flakes
}

/** Moves every flake by `dtMs`; a flake that leaves the bottom re-enters at the top at a new x. */
export function stepFlakes(flakes: readonly Flake[], dtMs: number, rand: () => number = Math.random): Flake[] {
  const dt = Math.min(0.1, Math.max(0, dtMs / 1000))
  return flakes.map((f) => {
    const phase = f.phase + dt * (0.8 + f.fall * 4)
    let y = f.y + f.fall * dt
    let x = f.x + Math.sin(phase) * f.sway * dt * 10
    if (y >= 1.02) { y = -0.02; x = rand() }
    if (x < -0.02) x = 1.02
    if (x > 1.02) x = -0.02
    return { ...f, x, y, phase }
  })
}

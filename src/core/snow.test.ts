import { describe, expect, it } from 'vitest'
import { createFlakes, FLAKE_COUNT, isSnowSeason, stepFlakes } from './snow'

describe('seasonal snow (spec 79)', () => {
  it('shows only between 20 December and 5 January', () => {
    expect(isSnowSeason(new Date(2026, 11, 19))).toBe(false)
    expect(isSnowSeason(new Date(2026, 11, 20))).toBe(true)
    expect(isSnowSeason(new Date(2027, 0, 5))).toBe(true)
    expect(isSnowSeason(new Date(2027, 0, 6))).toBe(false)
  })

  it('makes 150 flakes that fall, sway and wrap around', () => {
    let n = 0
    const rand = (): number => ((n += 7) % 10) / 10
    const flakes = createFlakes(FLAKE_COUNT, rand)
    expect(flakes).toHaveLength(150)
    for (const f of flakes) {
      expect(f.x).toBeGreaterThanOrEqual(0)
      expect(f.x).toBeLessThanOrEqual(1)
      expect(f.radius).toBeGreaterThanOrEqual(1)
    }
    const later = stepFlakes(flakes, 1000, rand)
    for (let i = 0; i < flakes.length; i += 1) expect(later[i]!.y).toBeGreaterThan(flakes[i]!.y - 1.1)
    const low = stepFlakes([{ ...flakes[0]!, y: 1.01, fall: 0.1 }], 500, () => 0.42)
    expect(low[0]!.y).toBeCloseTo(-0.02)
    expect(low[0]!.x).toBe(0.42)
    // a huge frame gap is clamped so flakes never jump off the window
    expect(stepFlakes([{ ...flakes[0]!, y: 0.5, fall: 0.1 }], 60_000)[0]!.y).toBeCloseTo(0.51)
  })
})

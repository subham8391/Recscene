import { describe, expect, it } from 'vitest'
import { regionDifference, regionPixels, sampleTimes, shiftTimes } from './maskShift'

describe('masked content shift detection (spec 197)', () => {
  it('samples every half second and the last moment', () => {
    expect(sampleTimes({ sourceStartMs: 1000, sourceEndMs: 2600 })).toEqual([1000, 1500, 2000, 2500, 2599])
    expect(sampleTimes({ sourceStartMs: 1000, sourceEndMs: 1500 })).toEqual([1000, 1499])
  })

  it('maps the region to pixels and a quarter-size sample', () => {
    expect(regionPixels({ x: 0.25, y: 0.5, width: 0.5, height: 0.25 }, { width: 1920, height: 1080 })).toEqual({ sx: 480, sy: 540, sw: 960, sh: 270, dw: 240, dh: 68 })
  })

  it('measures how much the region changed and flags the big changes', () => {
    const a = new Uint8ClampedArray([0, 0, 0, 255, 255, 255, 255, 255])
    const b = new Uint8ClampedArray([0, 0, 0, 255, 255, 255, 255, 255])
    const c = new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255])
    expect(regionDifference(a, b)).toBe(0)
    expect(regionDifference(a, c)).toBe(1)
    expect(shiftTimes([{ timeMs: 0, diff: 0 }, { timeMs: 500, diff: 0.05 }, { timeMs: 1000, diff: 0.4 }, { timeMs: 1500, diff: 0.13 }])).toEqual([1000, 1500])
  })
})

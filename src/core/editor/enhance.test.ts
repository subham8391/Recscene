import { describe, expect, it } from 'vitest'
import { clarityKernel, clarityStrength, enhanceSummary } from './enhance'

describe('clarity (spec 284)', () => {
  it('ramps with the draw scale and fades with motion', () => {
    expect(clarityStrength(1, 0)).toBe(0)
    expect(clarityStrength(1.02, 0)).toBe(0)
    expect(clarityStrength(1.2, 0)).toBe(1)
    expect(clarityStrength(1.11, 0)).toBeCloseTo(0.5)
    expect(clarityStrength(1.2, 4)).toBe(1)
    expect(clarityStrength(1.2, 6)).toBeCloseTo(0.5)
    expect(clarityStrength(1.2, 8)).toBe(0)
    // under the minimum mix the pass is skipped
    expect(clarityStrength(1.05, 0)).toBe(0)
  })

  it('makes an unsharp kernel that is the identity at zero', () => {
    expect(clarityKernel(0)).toBe('0 0 0 0 1 0 0 0 0')
    expect(clarityKernel(1)).toBe('0 -0.8 0 -0.8 4.2 -0.8 0 -0.8 0')
    expect(enhanceSummary('Studio', true)).toBe('Studio · clarity on')
  })
})

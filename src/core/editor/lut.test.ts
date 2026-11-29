import { describe, expect, it } from 'vitest'
import { applyLut, customLutFile, customLutId, customLutName, isCustomLut, LUT_TOO_SMALL, lutCurves, lutFileName, parseCube, sampleLut, studioColor, studioCube } from './lut'

const identity = (n: number): string => {
  const lines = [`LUT_3D_SIZE ${n}`]
  for (let b = 0; b < n; b += 1) for (let g = 0; g < n; g += 1) for (let r = 0; r < n; r += 1) lines.push(`${r / (n - 1)} ${g / (n - 1)} ${b / (n - 1)}`)
  return lines.join('\n')
}

describe('.cube LUTs (spec 287)', () => {
  it('parses a cube and samples it trilinearly', () => {
    const lut = parseCube('TITLE "Test"\n# comment\n' + identity(3))
    expect(lut.title).toBe('Test')
    expect(lut.size).toBe(3)
    expect(sampleLut(lut, 0.3, 0.6, 0.9).map((v) => Math.round(v * 100) / 100)).toEqual([0.3, 0.6, 0.9])
    const invert = parseCube('LUT_3D_SIZE 2\n1 1 1\n0 1 1\n1 0 1\n0 0 1\n1 1 0\n0 1 0\n1 0 0\n0 0 0')
    expect(sampleLut(invert, 0, 0, 0)).toEqual([1, 1, 1])
    expect(sampleLut(invert, 1, 0.5, 0)).toEqual([0, 0.5, 1])
    const px = new Uint8ClampedArray([255, 0, 0, 255])
    applyLut(px, invert, 0.5)
    expect([...px]).toEqual([128, 128, 128, 255])
  })

  it('refuses what it cannot read', () => {
    expect(() => parseCube('LUT_3D_SIZE 1\n0 0 0')).toThrow(LUT_TOO_SMALL)
    expect(() => parseCube('LUT_1D_SIZE 4\n0\n1')).toThrow('1D')
    expect(() => parseCube('LUT_3D_SIZE 2\n0 0 0')).toThrow('expected 8 rows')
    expect(() => parseCube('hello world')).toThrow('Failed to parse LUT')
  })

  it('approximates with grey-ramp curves and names custom looks', () => {
    const lut = parseCube(identity(2))
    const c = lutCurves(lut, 1, 5)
    expect(c.r).toEqual([0, 0.25, 0.5, 0.75, 1])
    expect(isCustomLut('cube:lut-x.cube')).toBe(true)
    expect(isCustomLut('studio')).toBe(false)
    expect(customLutFile(customLutId('lut-my-preset.cube'))).toBe('lut-my-preset.cube')
    expect(lutFileName('My Preset!')).toBe('lut-my-preset.cube')
    expect(customLutName('cube:lut-my-preset.cube')).toBe('my preset')
  })

  it('writes a studio preset as a cube', () => {
    const text = studioCube('Warm', { warmth: 1, pop: 0, contrast: 0, intensity: 0 }, 2)
    expect(text.startsWith('TITLE "Warm"\n# Custom color preset created in Recscene.\nLUT_3D_SIZE 2\n')).toBe(true)
    const lut = parseCube(text)
    const [r, , b] = sampleLut(lut, 0.5, 0.5, 0.5)
    expect(r).toBeGreaterThan(0.5)
    expect(b).toBeLessThan(0.5)
    expect(studioColor({ warmth: 0, pop: 0, contrast: 0, intensity: 0 }, 0.2, 0.4, 0.6)).toEqual([0.2, 0.4, 0.6])
    expect(studioColor({ warmth: 0, pop: 0, contrast: 1, intensity: 0 }, 0.8, 0.8, 0.8)[0]).toBeCloseTo(0.98)
  })
})

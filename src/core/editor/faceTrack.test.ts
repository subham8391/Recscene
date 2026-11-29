import { describe, expect, it } from 'vitest'
import { cropToView, faceAt, followFace, trackedCrop } from './faceTrack'

const samples = [
  { timeMs: 0, x: 0.4, y: 0.3, width: 0.2, height: 0.3 },
  { timeMs: 200, x: 0.5, y: 0.3, width: 0.2, height: 0.3 },
  { timeMs: 2000, x: 0.1, y: 0.1, width: 0.2, height: 0.3 }
]

describe('face tracking (Camera board)', () => {
  it('finds the nearest face in time, or none when the face was not seen around then', () => {
    expect(faceAt(samples, 90)?.x).toBeCloseTo(0.5)
    expect(faceAt(samples, 90)?.y).toBeCloseTo(0.45)
    expect(faceAt(samples, 250)?.x).toBeCloseTo(0.6)
    expect(faceAt(samples, 1000)).toBeNull()
    expect(faceAt([], 0)).toBeNull()
  })

  it('follows the face with an exponential approach', () => {
    expect(followFace(null, { x: 0.5, y: 0.5 }, 16)).toEqual({ x: 0.5, y: 0.5 })
    const p = followFace({ x: 0, y: 0 }, { x: 1, y: 1 }, 300)
    expect(p.x).toBeCloseTo(1 - Math.exp(-1))
    expect(followFace({ x: 0, y: 0 }, { x: 1, y: 1 }, 10_000).x).toBeCloseTo(1)
  })

  it('crops closer around the face and keeps the crop inside the frame', () => {
    const whole = { x: 0, y: 0, width: 1, height: 1 }
    const c = trackedCrop(whole, { x: 0.5, y: 0.5 }, 2)
    expect(c.width).toBe(0.5)
    expect(c.x).toBe(0.25)
    expect(c.y).toBeCloseTo(0.25 + 0.08 * 0.5)
    const edge = trackedCrop(whole, { x: 0.05, y: 0.02 }, 2)
    expect(edge.x).toBe(0)
    expect(edge.y).toBe(0)
    const square = trackedCrop({ x: 0.25, y: 0, width: 0.5, height: 1 }, { x: 0.9, y: 0.5 }, 2)
    expect(square.x).toBeCloseTo(0.5)
    expect(square.width).toBe(0.25)
  })

  it('turns a crop into the element size and offset of a cover-fitted video', () => {
    const whole = { x: 0, y: 0, width: 1, height: 1 }
    expect(cropToView(whole, whole)).toEqual({ scale: 1, left: -0, top: -0 })
    const v = cropToView(whole, { x: 0.5, y: 0.25, width: 0.5, height: 0.5 })
    expect(v).toEqual({ scale: 2, left: -1, top: -0.5 })
    // mirrored: the same crop sits on the other side of the flipped element
    expect(cropToView(whole, { x: 0.5, y: 0.25, width: 0.5, height: 0.5 }, true).left).toBeCloseTo(0)
    expect(cropToView(whole, { x: 0, y: 0, width: 0.5, height: 0.5 }, true).left).toBeCloseTo(-1)
  })
})

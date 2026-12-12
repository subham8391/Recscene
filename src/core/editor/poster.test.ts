import { describe, expect, it } from 'vitest'
import { newProject } from '../projectFile'
import { defaultProjectConfig } from '../project'
import { defaultClip, type Clip } from './clips'
import { makeZoom } from './zooms'
import { autoPosterSourceMs, isPosterPinned, posterOutputMs, posterSourceMs } from './poster'

const click = (t: number) => ({ timeMs: t, position: { x: 0.5, y: 0.5 }, button: 'left' as const })
const base = (clicks: number[] = [], flags: number[] = []) =>
  newProject({ id: 'r', name: 'Demo', createdAt: '2026-12-12T00:00:00.000Z', durationMs: 40000, screen: { width: 1920, height: 1080, file: 'screen.mov' }, events: { clicks: clicks.map(click), keys: [], cursor: [], cursorTypes: [] }, flags, autoZoomLevel: null })
const clip = (id: string, a: number, b: number): Clip => ({ ...defaultClip(b, id), sourceStartMs: a, sourceEndMs: b })

describe('poster frame', () => {
  it('takes the middle of the first zoom, else the first click after 1.5 s, else the first flag, else a quarter in', () => {
    const p = base([800, 6000], [20000])
    expect(autoPosterSourceMs({ ...p, zooms: [makeZoom(10000, 14000, 2), makeZoom(2000, 4000, 2)] }, p.clips)).toBe(3000)
    expect(autoPosterSourceMs(p, p.clips)).toBe(6000)
    expect(autoPosterSourceMs(base([800], [20000]), p.clips)).toBe(20000)
    expect(autoPosterSourceMs(base(), p.clips)).toBe(10000)
  })
  it('never lands inside a removed span', () => {
    const p = { ...base([6000]), zooms: [makeZoom(10000, 14000, 2)] }
    const clips = [clip('a', 0, 8000), clip('b', 20000, 40000)]
    expect(autoPosterSourceMs(p, clips)).toBe(6000)
    expect(autoPosterSourceMs(base(), clips)).toBe(7000)
    expect(posterOutputMs(base(), clips)).toBe(7000)
  })
  it('honours a pinned output time while it is in the video', () => {
    const p = { ...base([6000]), config: { ...defaultProjectConfig, posterMs: 25000 } }
    const clips = [clip('a', 0, 8000), clip('b', 20000, 40000)]
    expect(isPosterPinned(p)).toBe(true)
    expect(posterSourceMs(p, clips)).toBe(37000)
    expect(posterSourceMs({ ...p, config: { ...p.config, posterMs: 99000 } }, clips)).toBe(6000)
    expect(isPosterPinned(base())).toBe(false)
  })
})

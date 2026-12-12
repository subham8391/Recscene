import { describe, expect, it } from 'vitest'
import { newProject } from '../projectFile'
import { defaultProjectConfig } from '../project'
import { defaultClip, type Clip } from './clips'
import { makeZoom } from './zooms'
import { applyCheckFix, checksHeading, cursorOutside, cutEdges, edgeSilence, runChecks, zoomAcrossCut, type CheckContext } from './checks'

const base = (extra: Partial<Parameters<typeof newProject>[0]> = {}) =>
  newProject({ id: 'r', name: 'Demo', createdAt: '2026-12-12T00:00:00.000Z', durationMs: 60000, screen: { width: 1920, height: 1080, file: 'screen.mov' }, mic: { file: 'mic.m4a' }, events: { clicks: [], keys: [], cursor: [], cursorTypes: [] }, autoZoomLevel: null, ...extra })
const clip = (id: string, a: number, b: number, extra: Partial<Clip> = {}): Clip => ({ ...defaultClip(b, id), sourceStartMs: a, sourceEndMs: b, ...extra })
const ctx = (over: Partial<CheckContext> = {}): CheckContext => ({ clips: [clip('a', 0, 60000)], sourceDurationMs: 60000, speech: null, typing: [], typingSpeed: 3, cursor: [], target: 'youtube', settings: { format: 'mp4' }, ratio: 16 / 9, matteState: 'idle', cutoutInUse: false, generating: false, ...over })
const by = (checks: ReturnType<typeof runChecks>, id: string) => checks.find((c) => c.id === id)!

describe('cut edges and zooms', () => {
  it('finds gaps and speed changes between clips', () => {
    expect(cutEdges([clip('a', 0, 5000), clip('b', 7000, 9000), clip('c', 9000, 12000, { speed: 2 })])).toEqual([5000, 7000, 9000])
    expect(cutEdges([clip('a', 0, 5000), clip('b', 5000, 9000)])).toEqual([])
  })
  it('flags a zoom straddling a cut and trims it to the edge', () => {
    const p = { ...base(), zooms: [makeZoom(4000, 8000, 2)] }
    const clips = [clip('a', 0, 5000), clip('b', 7000, 60000)]
    expect(zoomAcrossCut(p, clips)).toMatchObject({ zoomIndex: 0, edgeMs: 5000 })
    const checks = runChecks(p, ctx({ clips }))
    expect(by(checks, 'zoomAcrossCut')).toMatchObject({ level: 'show', fix: { label: 'Fix' } })
    expect(checks[0]!.id).toBe('zoomAcrossCut')
    const fixed = applyCheckFix(by(checks, 'zoomAcrossCut'), p, ctx({ clips }))!
    expect(fixed.zooms[0]!.endMs).toBe(5000)
    expect(zoomAcrossCut(fixed, clips)).toBeNull()
  })
  it('removes a zoom that would be too short after the trim', () => {
    const p = { ...base(), zooms: [makeZoom(4500, 8000, 2)] }
    const clips = [clip('a', 0, 5000), clip('b', 7000, 60000)]
    expect(applyCheckFix(by(runChecks(p, ctx({ clips })), 'zoomAcrossCut'), p, ctx({ clips }))!.zooms).toEqual([])
  })
})

describe('silence, cursor, length, text, typing, camera', () => {
  it('measures silence at the edges in output time and trims to the speech', () => {
    const clips = [clip('a', 0, 60000)]
    const speech = [{ startMs: 3000, endMs: 10000 }, { startMs: 20000, endMs: 50000 }]
    expect(edgeSilence(speech, clips)).toEqual({ startMs: 3000, endMs: 10000 })
    const p = base()
    const c = by(runChecks(p, ctx({ speech })), 'silenceEdges')
    expect(c.level).toBe('look')
    expect(c.text).toMatch(/3\.0 s of silence before the first word and 10\.0 s after/)
    const fixed = applyCheckFix(c, p, ctx({ speech }))!
    expect(fixed.clips[0]).toMatchObject({ sourceStartMs: 2700, sourceEndMs: 50300 })
    expect(by(runChecks(p, ctx({ speech: [{ startMs: 500, endMs: 59500 }] })), 'silenceEdges').level).toBe('ok')
  })
  it('skips the silence check without speech analysis', () => {
    expect(runChecks(base(), ctx()).some((c) => c.id === 'silenceEdges')).toBe(false)
  })
  it('finds the cursor leaving the crop for long enough', () => {
    const crop = { x: 0.25, y: 0.25, width: 0.5, height: 0.5 }
    const cursor = [0, 200, 400, 600, 800, 1000].map((t) => ({ timeMs: t, x: t >= 400 && t <= 1000 ? 0.05 : 0.5, y: 0.5 }))
    expect(cursorOutside(cursor, crop, [clip('a', 0, 60000)])).toEqual({ atMs: 400, forMs: 600 })
    expect(cursorOutside(cursor, null, [clip('a', 0, 60000)])).toBeNull()
    expect(cursorOutside(cursor.slice(0, 4), crop, [clip('a', 0, 60000)])).toBeNull()
  })
  it('knows each target’s limit', () => {
    const long = [clip('a', 0, 200000)]
    expect(by(runChecks(base({ durationMs: 200000 }), ctx({ clips: long, target: 'social' })), 'tooLong')).toMatchObject({ level: 'show', fix: { highlightMs: 60000 } })
    expect(by(runChecks(base({ durationMs: 200000 }), ctx({ clips: long, target: 'youtube' })), 'tooLong').level).toBe('ok')
    expect(by(runChecks(base(), ctx({ target: 'docs' })), 'tooLong').level).toBe('show')
  })
  it('warns about tiny text in a vertical frame without zooms', () => {
    const p = base({ screen: { width: 2560, height: 1440, file: 'screen.mov' } })
    expect(by(runChecks(p, ctx({ ratio: 9 / 16 })), 'textTooSmall')).toMatchObject({ level: 'look', fix: { action: 'restoreDefaultZooms' } })
    expect(by(runChecks({ ...p, zooms: [makeZoom(1000, 4000, 2)] }, ctx({ ratio: 9 / 16 })), 'textTooSmall').level).toBe('ok')
    expect(by(runChecks(p, ctx({ ratio: 16 / 9 })), 'textTooSmall').level).toBe('ok')
  })
  it('speeds up long typing runs as one edit and remembers them', () => {
    const typing = [{ startMs: 10000, endMs: 16000, keystrokes: 40 }, { startMs: 30000, endMs: 32000, keystrokes: 8 }]
    const p = base()
    const c = by(runChecks(p, ctx({ typing })), 'typingAtOneX')
    expect(c).toMatchObject({ level: 'look', fix: { label: 'Speed up 3×' } })
    const fixed = applyCheckFix(c, p, ctx({ typing }))!
    expect(fixed.clips.find((x) => x.sourceStartMs === 10000)?.speed).toBe(3)
    expect(fixed.config.resolvedTypingSuggestions).toEqual([10000])
  })
  it('notes a hidden camera and unfinished work, and sorts what will show first', () => {
    const p = base({ camera: { width: 1280, height: 720, file: 'camera.mov' }, config: { ...defaultProjectConfig, hideCamera: true } })
    const checks = runChecks(p, ctx({ generating: true }))
    expect(by(checks, 'cameraHidden').level).toBe('look')
    expect(checks[0]).toMatchObject({ id: 'unfinished', level: 'show' })
    expect(checksHeading(checks)).toBe('2 to look at')
    expect(checksHeading(runChecks(base(), ctx()))).toBe('all clear')
  })
})

describe('captions over the budget (S5)', () => {
  it('warns when the editor counts cues over the budget and tightens as one edit', () => {
    const p = { ...base(), transcript: { language: 'en', generatedAt: 'x', words: [{ text: 'Hi', startMs: 100, endMs: 300 }] } }
    const c = by(runChecks(p, ctx({ cuesOverBudget: 3 })), 'captionsOverBudget')
    expect(c).toMatchObject({ level: 'look', fix: { label: 'Tighten' } })
    const fixed = applyCheckFix(c, p, ctx({ cuesOverBudget: 3 }))!
    expect(fixed.config.captionBudget).toBe(true)
    expect(fixed.config.transcriptSizeRatio).toBe(1.2)
    expect(by(runChecks(fixed, ctx({ cuesOverBudget: 0 })), 'captionsOverBudget').level).toBe('ok')
  })
})

describe('micSilent', () => {
  it('says the microphone recorded silence instead of measuring silent edges', () => {
    const p = base()
    const rows = runChecks(p, ctx({ speech: [] }))
    expect(by(rows, 'micSilent').level).toBe('look')
    expect(rows.find((r) => r.id === 'silenceEdges')).toBeUndefined()
    expect(runChecks(p, ctx({ speech: [{ startMs: 500, endMs: 59500 }] })).find((r) => r.id === 'micSilent')).toBeUndefined()
  })
})

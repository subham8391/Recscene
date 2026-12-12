import { describe, expect, it } from 'vitest'
import { defaultClip } from './clips'
import { newProject } from '../projectFile'
import { defaultProjectConfig } from '../project'
import { candidateBeats, highlightCut, openingHighlight, highlightSummary, highlightTargetFor, mergeBeats, sentences, snapToWords } from './highlight'
import type { TranscriptWord } from './captions'

const D = 120_000
const click = (t: number) => ({ timeMs: t, position: { x: 0.5, y: 0.5 }, button: 'left' as const })
const words: TranscriptWord[] = [
  { text: 'Welcome', startMs: 2000, endMs: 2400 }, { text: 'to', startMs: 2500, endMs: 2600 }, { text: 'Recscene.', startMs: 2700, endMs: 3200 },
  { text: 'Now', startMs: 40000, endMs: 40300 }, { text: 'the', startMs: 40400, endMs: 40500 }, { text: 'demo.', startMs: 40600, endMs: 41000 },
  { text: 'Bye', startMs: 118500, endMs: 119200 }
]
const clips = [defaultClip(D)]

describe('beats', () => {
  it('reads sentences from the transcript', () => {
    expect(sentences(words)).toEqual([{ startMs: 2000, endMs: 3200 }, { startMs: 40000, endMs: 41000 }, { startMs: 118500, endMs: 119200 }])
  })
  it('collects clicks, flags, sentences and typing with lead-in and merges the close ones', () => {
    const beats = candidateBeats({ clicks: [click(10000), click(10500)], flags: [60000], words, typing: [{ startMs: 80000, endMs: 86000, keystrokes: 30 }] }, D)
    expect(beats.map((b) => b.kind)).toEqual(['sentence', 'click', 'sentence', 'flag', 'typing', 'sentence'])
    expect(beats.find((b) => b.kind === 'click')).toMatchObject({ startMs: 9450, score: 3 })
    const merged = mergeBeats([{ kind: 'click', startMs: 1000, endMs: 3000, score: 3 }, { kind: 'flag', startMs: 1500, endMs: 4000, score: 4 }, { kind: 'typing', startMs: 9000, endMs: 10000, score: 1 }])
    expect(merged).toEqual([{ kind: 'flag', startMs: 1000, endMs: 4000, score: 4 }, { kind: 'typing', startMs: 9000, endMs: 10000, score: 1 }])
  })
  it('never cuts inside a word', () => {
    expect(snapToWords(2200, 2550, words)).toEqual({ startMs: 2000, endMs: 2600 })
    expect(snapToWords(5000, 6000, words)).toEqual({ startMs: 5000, endMs: 6000 })
  })
})

describe('highlightCut', () => {
  it('keeps the best beats up to the target and always the ending', () => {
    const clicks = [10000, 25000, 50000, 70000, 95000].map(click)
    const r = highlightCut(clips, D, 15000, { clicks, flags: [], words: null, typing: [] })
    expect(r.kept[r.kept.length - 1]).toMatchObject({ kind: 'ending', startMs: D - 2000, endMs: D })
    expect(r.totalMs).toBeLessThanOrEqual(15000 + 2800)
    expect(r.totalMs).toBeGreaterThan(10000)
    expect(r.clips.length).toBeGreaterThan(2)
    expect(r.clips[r.clips.length - 1]!.sourceEndMs).toBe(D)
  })
  it('prefers flags over clicks over sentences over typing', () => {
    const r = highlightCut(clips, D, 5000, { clicks: [click(30000)], flags: [60000], words, typing: [{ startMs: 80000, endMs: 86000, keystrokes: 30 }] })
    expect(r.kept.map((b) => b.kind)).toEqual(['flag', 'ending'])
  })
  it('snaps the kept ranges to words and reports the beats', () => {
    const r = highlightCut(clips, D, 15000, { clicks: [click(2650)], flags: [], words, typing: [] })
    const first = r.clips[0]!
    expect(first.sourceStartMs).toBeLessThanOrEqual(2400)
    expect(first.sourceEndMs).toBeGreaterThanOrEqual(3200)
    expect(highlightSummary(r, 15000)).toMatch(/^Cut to 15 s · \d beats? kept: .*the ending\.$/)
  })
  it('does nothing to a recording that is already short', () => {
    const short = [defaultClip(8000)]
    const r = highlightCut(short, 8000, 15000, { clicks: [click(1000)], flags: [], words: null, typing: [] })
    expect(r.totalMs).toBe(8000)
    expect(r.kept).toEqual([])
    expect(highlightSummary(r, 15000)).toMatch(/nothing was cut/)
    expect(highlightTargetFor(30000)).toBe(30000)
    expect(highlightTargetFor(140000)).toBe(60000)
    expect(highlightTargetFor(10000)).toBe(15000)
  })
  it('speech only: keeps sentences and the ending', () => {
    const r = highlightCut(clips, D, 15000, { clicks: [], flags: [], words, typing: [] })
    expect(r.kept.filter((b) => b.kind === 'sentence').length).toBeGreaterThanOrEqual(2)
  })
})

describe('openingHighlight', () => {
  const fresh = (ratio: string | null, durationMs = 120_000) =>
    newProject({ id: 'r', name: 'Demo', createdAt: '2026-12-12T00:00:00.000Z', durationMs, screen: { width: 1920, height: 1080, file: 'screen.mov' }, events: { clicks: [10000, 50000, 90000].map(click), keys: [], cursor: [], cursorTypes: [] }, autoZoomLevel: null, config: { ...defaultProjectConfig, defaultOutputAspectRatio: ratio } })
  it('cuts a fresh vertical recording over 45 s once, and nothing else', () => {
    const r = openingHighlight(fresh('9:16'), [])
    expect(r).not.toBeNull()
    expect(r!.result.totalMs).toBeLessThan(20000)
    expect(openingHighlight(fresh(null), [])).toBeNull()
    expect(openingHighlight(fresh('9:16', 30000), [])).toBeNull()
    expect(openingHighlight({ ...fresh('9:16'), updatedAt: 'x' }, [])).toBeNull()
  })
})

describe('fallbacks', () => {
  it('fills the cut with evenly spaced slices when the beats are too few, and uses the zooms as beats', () => {
    const r = highlightCut(clips, D, 15000, { clicks: [], flags: [], words: null, typing: [] })
    expect(r.kept.filter((b) => b.kind === 'slice').length).toBeGreaterThanOrEqual(3)
    expect(r.totalMs).toBeGreaterThanOrEqual(12000)
    expect(r.totalMs).toBeLessThanOrEqual(19000)
    expect(highlightSummary(r, 15000)).toMatch(/evenly spaced slices, the ending/)
    const z = highlightCut(clips, D, 15000, { clicks: [], flags: [], words: null, typing: [], zooms: [{ startMs: 30000, endMs: 33000 }, { startMs: 70000, endMs: 73000 }] })
    expect(z.kept.filter((b) => b.kind === 'zoom').length).toBe(2)
  })
})

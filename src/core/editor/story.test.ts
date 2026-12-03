import { describe, expect, it } from 'vitest'
import { defaultClip, type Clip } from './clips'
import { sceneAtOutput, sceneBadges, sceneCards, sceneChip, sceneTitle, shortDuration, timelineModeFrom } from './story'
import type { TranscriptWord } from './captions'
import type { ZoomRange } from './zooms'

const clip = (id: string, start: number, end: number, extra: Partial<Clip> = {}): Clip => ({ ...defaultClip(end, id), sourceStartMs: start, sourceEndMs: end, ...extra })
const words: TranscriptWord[] = [
  { text: 'Welcome', startMs: 100, endMs: 400 },
  { text: 'to', startMs: 450, endMs: 500 },
  { text: 'Recscene.', startMs: 550, endMs: 900 },
  { text: 'Now', startMs: 1200, endMs: 1400 },
  { text: 'um', startMs: 1450, endMs: 1500, hidden: true },
  { text: 'the', startMs: 5200, endMs: 5300 },
  { text: 'cutout', startMs: 5350, endMs: 5600 }
]
const zoom = (id: string, startMs: number, endMs: number, extra: Partial<ZoomRange> = {}): ZoomRange => ({ id, startMs, endMs, type: 'follow-click-groups', zoom: 2, snapToEdgesRatio: 0, manualTargetPoint: { x: 0.5, y: 0.5 }, isDisabled: false, hasInstantAnimation: false, ...extra } as ZoomRange)
const clock = (ms: number): string => `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, '0')}`

describe('sceneTitle', () => {
  it('takes the first sentence spoken in the span and skips hidden words', () => {
    expect(sceneTitle(words, 0, 2000)).toBe('Welcome to Recscene.')
    expect(sceneTitle(words, 1000, 2000)).toBe('Now')
    expect(sceneTitle(words, 2000, 5000)).toBeNull()
    expect(sceneTitle(null, 0, 1000)).toBeNull()
  })
  it('cuts long titles at a word with an ellipsis', () => {
    const long = Array.from({ length: 20 }, (_, i) => ({ text: `word${i}`, startMs: i * 10, endMs: i * 10 + 5 }))
    const t = sceneTitle(long, 0, 1000)
    expect(t?.endsWith('…')).toBe(true)
    expect((t ?? '').length).toBeLessThanOrEqual(48)
    expect(t).toMatch(/ word\d+…$/)
  })
})

describe('sceneCards', () => {
  it('makes one card per clip and a faded cut card for every removed span', () => {
    const clips = [clip('a', 500, 3000), clip('b', 4000, 6000, { speed: 2 })]
    const cards = sceneCards(clips, 7000, { transcript: words })
    expect(cards.map((c) => c.kind)).toEqual(['cut', 'clip', 'cut', 'clip', 'cut'])
    const [head, a, gap, b, tail] = cards
    expect(head).toMatchObject({ clipId: 'a', restoreEdge: 'start', durationMs: 500, outputStartMs: 0, title: 'Welcome to' })
    expect(a).toMatchObject({ clipId: 'a', index: 1, outputStartMs: 0, durationMs: 2500, title: 'Recscene.' })
    expect(gap).toMatchObject({ clipId: 'b', restoreEdge: 'start', sourceStartMs: 3000, sourceEndMs: 4000, outputStartMs: 2500, title: 'Removed', spoken: false })
    expect(b).toMatchObject({ index: 2, outputStartMs: 2500, durationMs: 1000, title: 'the cutout' })
    expect(tail).toMatchObject({ clipId: 'b', restoreEdge: 'end', sourceStartMs: 6000, sourceEndMs: 7000, index: 2 })
  })
  it('has no cut cards for a single full clip and names scenes without speech', () => {
    const cards = sceneCards([clip('a', 0, 5000)], 5000.4)
    expect(cards).toHaveLength(1)
    expect(cards[0]).toMatchObject({ kind: 'clip', title: 'Scene 1', spoken: false, badges: [] })
  })
  it('sorts clips before numbering', () => {
    const cards = sceneCards([clip('b', 3000, 5000), clip('a', 0, 3000)], 5000)
    expect(cards.map((c) => c.clipId)).toEqual(['a', 'b'])
    expect(cards.map((c) => c.index)).toEqual([1, 2])
  })
})

describe('sceneBadges', () => {
  it('counts what plays in the clip in track colours', () => {
    const c = clip('a', 0, 10000, { speed: 1.5, hideCursor: true })
    const badges = sceneBadges(c, {
      zooms: [zoom('z1', 100, 900), zoom('z2', 2000, 3000), zoom('z3', 4000, 5000, { presentation: 'loupe' } as Partial<ZoomRange>), zoom('z4', 6000, 7000, { isDisabled: true }), zoom('z5', 20000, 21000)],
      layouts: [{ id: 'l', sourceStartMs: 1000, sourceEndMs: 3000, type: 'cutout', cameraSize: null, cameraPositionPoint: { x: 0, y: 0 }, isDisabled: false }],
      masks: [
        { id: 'm1', sourceStartMs: 0, sourceEndMs: 1000, type: 'sensitive-data', region: { x: 0, y: 0, width: 0.1, height: 0.1 }, highlightMaskOpacity: 0.5, blurStrength: 10, featherEdge: true, isDisabled: false },
        { id: 'm2', sourceStartMs: 0, sourceEndMs: 1000, type: 'sensitive-data', region: { x: 0, y: 0, width: 0.1, height: 0.1 }, highlightMaskOpacity: 0.5, blurStrength: 10, featherEdge: true, isDisabled: false }
      ],
      voiceOvers: [{ id: 'v', file: 'v.wav', sourceStartMs: 500, voiceoverDurationMs: 1000, volume: 1, attachMode: 'first-frame', hideRecording: false, isDisabled: false, ai: { voiceId: 'nova', text: 'Hi' } }],
      captionStarts: [100, 2000, 30000],
      shortcutTimes: [300]
    })
    expect(badges).toEqual([
      { track: 'zoom', label: '2 zooms' },
      { track: 'zoom', label: 'Loupe' },
      { track: 'layout', label: 'Cutout' },
      { track: 'mask', label: '2 blurs' },
      { track: 'shortcut', label: 'Key' },
      { track: 'caption', label: '2 captions' },
      { track: 'voice', label: 'AI · Nova' },
      { track: 'clip', label: '1.5×' },
      { track: 'clip', label: 'No cursor' }
    ])
  })
})

describe('sceneAtOutput and chips', () => {
  it('finds the clip card under the playhead, skipping cut cards', () => {
    const cards = sceneCards([clip('a', 500, 3000), clip('b', 4000, 6000)], 7000)
    expect(sceneAtOutput(cards, 0)?.clipId).toBe('a')
    expect(sceneAtOutput(cards, 2499)?.clipId).toBe('a')
    expect(sceneAtOutput(cards, 2500)?.clipId).toBe('b')
    expect(sceneAtOutput([], 0)).toBeNull()
  })
  it('writes the time chip with tenths under a minute and clock time above', () => {
    const cards = sceneCards([clip('a', 0, 8200), clip('b', 9000, 80000)], 80000)
    expect(sceneChip(cards[0]!, clock)).toBe('0:00 · 8.2 s')
    expect(sceneChip(cards[1]!, clock)).toBe('0:08 · cut 0.8 s')
    expect(sceneChip(cards[2]!, clock)).toBe('0:08 · 1:11')
    expect(shortDuration(59_949, clock)).toBe('59.9 s')
  })
  it('reads the remembered mode and falls back to story', () => {
    expect(timelineModeFrom('tracks')).toBe('tracks')
    expect(timelineModeFrom('story')).toBe('story')
    expect(timelineModeFrom(null)).toBe('story')
  })
})

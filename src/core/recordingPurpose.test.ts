import { describe, expect, it } from 'vitest'
import { defaultProjectConfig } from './project'
import { applyPurpose, DEFAULT_PURPOSE, isPurposeId, PURPOSES, purposeById, purposeFor, purposeZoomLevel } from './recordingPurpose'

describe('purposes', () => {
  it('has the five purposes and a safe lookup', () => {
    expect(PURPOSES.map((p) => p.id)).toEqual(['walkthrough', 'demo', 'bug', 'social', 'plain'])
    expect(purposeById('bug').name).toBe('Bug report')
    expect(purposeById('nope').id).toBe(DEFAULT_PURPOSE)
    expect(isPurposeId('social')).toBe(true)
    expect(isPurposeId(3)).toBe(false)
  })
  it('remembers a purpose per source', () => {
    expect(purposeFor({ window: 'bug' }, 'window')).toBe('bug')
    expect(purposeFor({ window: 'bug' }, 'display')).toBe(DEFAULT_PURPOSE)
    expect(purposeFor(undefined, 'area')).toBe(DEFAULT_PURPOSE)
  })
  it('lays its settings over the seed and leaves the rest alone', () => {
    const seed = { ...defaultProjectConfig, backgroundPaddingRatio: 7 }
    const demo = applyPurpose(seed, purposeById('demo'))
    expect(demo.defaultLayout.type).toBe('cutout')
    expect(demo.showTranscript).toBe(false)
    expect(demo.backgroundPaddingRatio).toBe(7)
    const social = applyPurpose(seed, purposeById('social'))
    expect(social.defaultOutputAspectRatio).toBe('9:16')
    expect(social.transcriptSizeRatio).toBe(1.4)
    expect(applyPurpose(seed, purposeById('bug')).hideCamera).toBe(true)
  })
  it('turns the preferred zoom level into the purpose’s', () => {
    expect(purposeZoomLevel(purposeById('walkthrough'), 2)).toBe(2)
    expect(purposeZoomLevel(purposeById('demo'), 2)).toBe(1.5)
    expect(purposeZoomLevel(purposeById('demo'), 1.3)).toBe(1.3)
    expect(purposeZoomLevel(purposeById('social'), 2)).toBe(2.5)
    expect(purposeZoomLevel(purposeById('social'), 3)).toBe(3)
    expect(purposeZoomLevel(purposeById('bug'), 2)).toBeNull()
    expect(purposeZoomLevel(purposeById('walkthrough'), null)).toBeNull()
  })
})

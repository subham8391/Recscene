import { describe, expect, it } from 'vitest'
import { defaultExportSettings } from './exportSettings'
import { SHARE_TARGETS, shareEstimate, shareSummary, shareTarget, shareTargetFor } from './shareTargets'

describe('share targets', () => {
  it('matches settings to a row and falls back to Custom', () => {
    expect(shareTargetFor({ format: 'mp4', height: 1080, fps: 60, quality: 'high', gifDisableLoop: false })).toBe('youtube')
    expect(shareTargetFor({ format: 'mp4', height: 1080, fps: 60, quality: 'high', gifDisableLoop: true })).toBe('youtube')
    expect(shareTargetFor({ format: 'prores', height: 1080, fps: 60, quality: 'web', gifDisableLoop: false })).toBe('edit')
    expect(shareTargetFor({ format: 'gif', height: 720, fps: 24, quality: 'web', gifDisableLoop: true })).toBe('docs')
    expect(shareTargetFor({ format: 'gif', height: 720, fps: 24, quality: 'web', gifDisableLoop: false })).toBe('custom')
    expect(shareTargetFor(defaultExportSettings)).toBe('custom')
    expect(shareTargetFor({ format: 'mp4', height: 480, fps: 30, quality: 'medium', gifDisableLoop: false, frame: { width: 720, height: 340 } })).toBe('card')
    expect(shareTargetFor({ format: 'mp4', height: 1080, fps: 30, quality: 'medium', gifDisableLoop: false, frame: { width: 720, height: 340 } })).toBe('card')
    expect(shareTargetFor({ format: 'mp4', height: 480, fps: 30, quality: 'medium', gifDisableLoop: false, frame: { width: 720, height: 360 } })).toBe('custom')
    expect(shareTarget('nope' as 'custom').id).toBe('custom')
  })
  it('every row with settings matches itself', () => {
    for (const t of SHARE_TARGETS) if (t.settings) expect(shareTargetFor(t.settings)).toBe(t.id)
  })
  it('summarises settings and estimates sizes', () => {
    expect(shareSummary(defaultExportSettings)).toBe('MP4 · 1080p 30 · High')
    expect(shareSummary(shareTarget('card').settings!)).toBe('MP4 · 720 × 340 30 · Medium')
    expect(shareTarget('card').poster).toBe(true)
    expect(shareSummary({ format: 'gif', height: 2160, fps: 24, quality: 'high', gifDisableLoop: true })).toBe('GIF · 4K 24 · plays once')
    expect(shareSummary({ format: 'prores', height: 720, fps: 60, quality: 'web', gifDisableLoop: false })).toBe('ProRes 422 HQ · 720p 60')
    expect(shareEstimate(shareTarget('chat'), defaultExportSettings, 60_000, 16 / 9)).toMatch(/^~\d+(\.\d)? MB$/)
    expect(shareEstimate(shareTarget('custom'), defaultExportSettings, 60_000, 16 / 9)).toBe(shareEstimate(shareTarget('custom'), defaultExportSettings, 60_000, 16 / 9))
  })
})

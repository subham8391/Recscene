import { describe, expect, it } from 'vitest'
import { DEFAULT_SIZE_FACTOR, defaultExportSettings, estimateExport, learnedSizeFactor, targetBytes, exportSettingsFrom, formatBytes, formatExtension, formatSeconds, measuredRenderFps, outputSize, outputSizeFor, remainingSeconds, substitutePlaceholders, videoBitrate, vp9Bitrate } from './exportSettings'

describe('export settings', () => {
  it('parses with defaults', () => {
    expect(exportSettingsFrom(undefined)).toEqual(defaultExportSettings)
    expect(exportSettingsFrom({ format: 'gif', height: 720, fps: 60, quality: 'web', gifDisableLoop: true })).toEqual({ format: 'gif', height: 720, fps: 60, quality: 'web', gifDisableLoop: true, frame: null })
    expect(exportSettingsFrom({ height: 999, fps: 25 })).toMatchObject({ height: 1080, fps: 30 })
  })

  it('sizes output evenly and substitutes placeholders', () => {
    expect(outputSize(1080, 16 / 9)).toEqual({ width: 1920, height: 1080 })
    expect(outputSize(1080, 1.54)).toEqual({ width: 1664, height: 1080 })
    expect(outputSize(480, 9 / 16)).toEqual({ width: 270, height: 480 })
    expect(substitutePlaceholders('Demo %wx%h %rfps', { width: 1920, height: 1080 }, 30)).toBe('Demo 1920x1080 30fps')
  })

  it('scales bitrate and estimates size and time', () => {
    expect(videoBitrate('high', 1920, 1080, 30)).toBe(18_000_000)
    expect(videoBitrate('web', 3840, 2160, 60)).toBe(24_000_000)
    expect(videoBitrate('medium', 320, 180, 24)).toBe(Math.round(9_000_000 * 0.15 * 0.9))
    const e = estimateExport(defaultExportSettings, 10_000, 16 / 9, 25, 1)
    expect(e.frames).toBe(300)
    expect(e.bytes).toBe(22_500_000)
    // Dogfood 2026-12-12: a screen is mostly still, so the estimate is a share of the target until the app has measured its own.
    expect(estimateExport(defaultExportSettings, 10_000, 16 / 9, 25).bytes).toBe(Math.round(22_500_000 * DEFAULT_SIZE_FACTOR))
    expect(targetBytes(defaultExportSettings, { width: 1920, height: 1080 }, 10_000)).toBe(22_500_000)
    expect(targetBytes({ ...defaultExportSettings, format: 'gif' }, { width: 1920, height: 1080 }, 10_000)).toBeNull()
    expect(learnedSizeFactor(null, 32e6, 169e6)).toBeCloseTo(0.189, 3)
    expect(learnedSizeFactor(0.4, 32e6, 169e6)).toBeCloseTo(0.295, 3)
    expect(learnedSizeFactor(0.4, 0, 169e6)).toBe(0.4)
    expect(learnedSizeFactor(null, 500e6, 100e6)).toBe(1.2)
    expect(e.seconds).toBe(12)
    expect(estimateExport({ ...defaultExportSettings, format: 'gif', height: 480 }, 1000, 16 / 9).bytes).toBeGreaterThan(0)
  })

  it('formats and measures pace', () => {
    expect(formatBytes(22_500_000)).toBe('21.5 MB')
    expect(formatBytes(2 * 1024 ** 3)).toBe('2.00 GB')
    expect(formatSeconds(12)).toBe('12 s')
    expect(formatSeconds(125)).toBe('2 min 5 s')
    expect(remainingSeconds({ phase: 'rendering', frame: 100, frames: 300, startedAt: 0 }, 10_000)).toBe(20)
    expect(remainingSeconds({ phase: 'rendering', frame: 0, frames: 300, startedAt: 0 }, 10_000)).toBeNull()
    expect(measuredRenderFps(300, 10_000)).toBe(30)
  })
})

describe('ProRes (Export board)', () => {
  it('is a format with its own extension and a size estimate from its fixed bitrate', () => {
    expect(exportSettingsFrom({ format: 'prores' }).format).toBe('prores')
    expect(exportSettingsFrom({ format: 'avi' }).format).toBe('mp4')
    expect(formatExtension('prores')).toBe('mov')
    expect(formatExtension('mp4')).toBe('mp4')
    expect(formatExtension('gif')).toBe('gif')
    const s = { ...defaultExportSettings, format: 'prores' as const, height: 1080 as const, fps: 60 as const }
    const e = estimateExport(s, 10_000, 16 / 9, 30)
    // 1080p60 for 10 s at about 220 Mbit/s is about 275 MB, whatever the quality says
    expect(e.bytes).toBeGreaterThan(260e6)
    expect(e.bytes).toBeLessThan(290e6)
    expect(estimateExport({ ...s, quality: 'web' }, 10_000, 16 / 9, 30).bytes).toBe(e.bytes)
  })
})

describe('WebM', () => {
  it('is a format with VP9 bitrates by quality and a matching estimate', () => {
    expect(exportSettingsFrom({ format: 'webm' }).format).toBe('webm')
    expect(formatExtension('webm')).toBe('webm')
    expect(vp9Bitrate('web', 1920, 1080, 30)).toBe(4e6)
    expect(vp9Bitrate('medium', 1920, 1080, 30)).toBe(8e6)
    expect(vp9Bitrate('high', 3840, 2160, 60)).toBe(16e6 * 4 * 2)
    const s = { ...defaultExportSettings, format: 'webm' as const, quality: 'medium' as const, height: 1080 as const, fps: 30 as const }
    expect(estimateExport(s, 10_000, 16 / 9, 30, 1).bytes).toBe(10e6)
  })
})

describe('fixed frames (S4)', () => {
  it('uses the frame when one is set and parses it from disk', () => {
    expect(outputSizeFor({ height: 1080, frame: { width: 720, height: 340 } }, 16 / 9)).toEqual({ width: 720, height: 340 })
    expect(outputSizeFor({ height: 720, frame: null }, 16 / 9)).toEqual({ width: 1280, height: 720 })
    expect(exportSettingsFrom({ frame: { width: 1100, height: 620 } }).frame).toEqual({ width: 1100, height: 620 })
    expect(exportSettingsFrom({ frame: { width: 721, height: 'x' } }).frame).toBeNull()
    expect(exportSettingsFrom({}).frame).toBeNull()
    const a = estimateExport({ ...defaultExportSettings, frame: { width: 720, height: 340 } }, 60_000, 16 / 9)
    const b = estimateExport(defaultExportSettings, 60_000, 16 / 9)
    expect(a.bytes).toBeLessThan(b.bytes)
  })
})

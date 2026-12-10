import { describe, expect, it } from 'vitest'
import { newProject } from '../projectFile'
import { defaultProjectConfig } from '../project'
import { automaticChanges, isFreshRecording, NOTHING_AUTOMATIC, openingSummary, passSummary, SUMMARY_LEAD, withoutAutomaticChanges } from './summary'

const clicks = [1000, 2000, 6000, 7000, 12000].map((timeMs) => ({ timeMs, position: { x: 0.5, y: 0.5 }, button: 'left' as const }))
const base = (extra: Partial<Parameters<typeof newProject>[0]> = {}) =>
  newProject({ id: 'r', name: 'Demo', createdAt: '2026-12-10T00:00:00.000Z', durationMs: 20000, screen: { width: 1920, height: 1080, file: 'screen.mov' }, events: { clicks, keys: [{ timeMs: 500, label: '⌘S' } as never], cursor: [], cursorTypes: [] }, ...extra })

describe('summary', () => {
  it('knows a fresh recording from an edited one', () => {
    expect(isFreshRecording(base())).toBe(true)
    expect(isFreshRecording({ ...base(), updatedAt: 'x' })).toBe(false)
    expect(isFreshRecording({ ...base(), lastSavedAt: 'x' })).toBe(false)
  })
  it('lists what was done for the person', () => {
    const p = base({ mic: { file: 'mic.m4a' }, camera: { width: 1280, height: 720, file: 'camera.mov' }, config: { ...defaultProjectConfig, showShortcuts: true, defaultOutputAspectRatio: '9:16' } })
    expect(automaticChanges(p)).toEqual([`${p.zooms.length} zoom${p.zooms.length === 1 ? '' : 's'} from clicks`, 'camera overlay', 'captions on', '1 keystroke shown', '9:16 frame'])
    const s = openingSummary(p)
    expect(s.lead).toBe(SUMMARY_LEAD)
    expect(s.actions.map((a) => a.id)).toEqual(['review', 'undoAll'])
    expect(automaticChanges(base({ config: { ...defaultProjectConfig, hideCamera: true }, camera: { width: 1, height: 1, file: 'c' }, autoZoomLevel: null }))).toEqual(['camera hidden'])
  })
  it('says so when nothing automatic happened', () => {
    const s = openingSummary(base({ autoZoomLevel: null, config: { ...defaultProjectConfig, showTranscript: false } }))
    expect(s.text).toBe(NOTHING_AUTOMATIC)
    expect(s.actions).toEqual([])
  })
  it('removes every automatic change as one project edit', () => {
    const p = base({ camera: { width: 1, height: 1, file: 'c' }, config: { ...defaultProjectConfig, showShortcuts: true, defaultOutputAspectRatio: '9:16', hideCamera: true, backgroundPaddingRatio: 3 } })
    const manual = { ...p.zooms[0]!, id: 'manual', type: 'manual' as const }
    const next = withoutAutomaticChanges({ ...p, zooms: [...p.zooms, manual] })
    expect(next.zooms).toEqual([manual])
    expect(next.config.showShortcuts).toBe(false)
    expect(next.config.defaultOutputAspectRatio).toBeNull()
    expect(next.config.hideCamera).toBe(false)
    expect(next.config.showTranscript).toBe(false)
    expect(next.config.backgroundPaddingRatio).toBe(3)
    expect(automaticChanges(next)).toEqual(['camera overlay'])
  })
  it('wraps an enhance pass with one undo', () => {
    expect(passSummary('Removed 3 fillers').actions.map((a) => a.id)).toEqual(['review', 'undo'])
  })
})

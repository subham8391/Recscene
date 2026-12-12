import { describe, expect, it } from 'vitest'
import { newProject } from '../projectFile'
import { defaultProjectConfig } from '../project'
import { applyPlan, describeStep, directorMessages, directorModel, directorPromise, directorSettingsFrom, parsePlan, parseStep, planSummaryText, projectBrief, type PlanStep } from './director'

const clicks = [1000, 2000, 6000].map((timeMs) => ({ timeMs, position: { x: 0.5, y: 0.5 }, button: 'left' as const }))
const project = (camera = false) =>
  newProject({ id: 'r', name: 'Demo', createdAt: '2026-12-10T00:00:00.000Z', durationMs: 20000, screen: { width: 1920, height: 1080, file: 'screen.mov' }, ...(camera ? { camera: { width: 1280, height: 720, file: 'camera.mov' } } : {}), events: { clicks, keys: [{ timeMs: 500, label: '⌘S' } as never], cursor: [], cursorTypes: [] }, autoZoomLevel: null })
const ctx = { sourceDurationMs: 20000, defaultZoomLevel: 2 }

describe('director settings', () => {
  it('reads the provider, model and local address with defaults', () => {
    expect(directorSettingsFrom({})).toEqual({ provider: 'local', model: '', localUrl: 'http://127.0.0.1:11434' })
    expect(directorSettingsFrom({ directorProvider: 'openai', directorModel: ' gpt-4o ', directorLocalUrl: 'http://box:11434/' })).toEqual({ provider: 'openai', model: 'gpt-4o', localUrl: 'http://box:11434' })
    expect(directorModel({ provider: 'local', model: '', localUrl: '' })).toBe('llama3.1')
    expect(directorPromise({ provider: 'local' })).toMatch(/nothing leaves/)
    expect(directorPromise({ provider: 'openai' })).toMatch(/text only/)
  })
})

describe('brief', () => {
  it('carries times, kinds and words, never file names', () => {
    const p = { ...project(true), transcript: { language: 'en', generatedAt: 'x', words: [{ text: 'Hi', startMs: 100, endMs: 300 }, { text: 'um', startMs: 400, endMs: 500, hidden: true }] } }
    const b = projectBrief(p, 20000, 1234, { label: 'in this clip', startMs: 0, endMs: 5000 })
    expect(b.hasCamera).toBe(true)
    expect(b.words).toEqual([{ t: 100, w: 'Hi' }])
    expect(b.keystrokes).toEqual([{ timeMs: 500, label: '⌘S' }])
    expect(b.scope?.label).toBe('in this clip')
    expect(JSON.stringify(b)).not.toMatch(/\.mov|\.m4a|file/)
    expect(directorMessages(b, ' zoom in ').user).toContain('Request: zoom in')
  })
})

describe('parsePlan', () => {
  it('reads steps out of the first JSON object and reports the bad ones', () => {
    const r = parsePlan('Sure:\n{"steps":[{"kind":"addZoom","startMs":1000,"endMs":4000,"note":"Zoomed on the sidebar"},{"kind":"fly"},{"kind":"cut","startMs":"5000","endMs":6000}],"answer":""}\nDone.')
    expect(r.steps.map((s) => s.kind)).toEqual(['addZoom', 'cut'])
    expect(r.errors).toEqual(['unknown step "fly"'])
    expect(r.answer).toBeNull()
  })
  it('keeps a one-line answer and copes with no JSON', () => {
    expect(parsePlan('{"steps":[],"answer":"There is no camera in this project"}').answer).toBe('There is no camera in this project')
    expect(parsePlan('I cannot').errors.length).toBe(1)
    expect(parsePlan('{"steps":[}').errors).toEqual(['The plan could not be read.'])
  })
  it('validates each kind', () => {
    expect(parseStep({ kind: 'speed', startMs: 0, endMs: 1000 })).toHaveProperty('error')
    expect(parseStep({ kind: 'frame', ratio: '9:16' })).toMatchObject({ step: { kind: 'frame', ratio: '9:16' } })
    expect(parseStep({ kind: 'frame', ratio: 'auto' })).toMatchObject({ step: { ratio: null } })
    expect(parseStep({ kind: 'shareTarget', id: 'nope' })).toHaveProperty('error')
    expect(parseStep({ action: 'camera', hidden: 'true' })).toMatchObject({ step: { kind: 'camera', hidden: true } })
    expect(parseStep(null)).toHaveProperty('error')
  })
})

describe('applyPlan', () => {
  it('applies rows in order into one project and skips what cannot apply, with reasons', () => {
    const steps: PlanStep[] = [
      { kind: 'addZoom', startMs: 1000, endMs: 4000, zoom: 2.5, x: 0.2, y: 0.3, note: 'Zoomed on the sidebar' },
      { kind: 'addZoom', startMs: 2000, endMs: 5000, note: 'Overlapping' },
      { kind: 'cut', startMs: 10000, endMs: 12000, note: 'Cut the pause' },
      { kind: 'speed', startMs: 14000, endMs: 18000, speed: 2, note: 'Sped up the typing' },
      { kind: 'cursor', startMs: 0, endMs: 1000, hidden: true, note: 'Hid the cursor in the intro' },
      { kind: 'camera', hidden: true, note: 'Hid the camera' },
      { kind: 'captions', show: true, size: 1.4, position: 'top', note: 'Captions large at the top' },
      { kind: 'frame', ratio: '9:16', note: 'Vertical' },
      { kind: 'shareTarget', id: 'social', note: 'Share to X' },
      { kind: 'fillers', note: 'Removed fillers' }
    ]
    const r = applyPlan(project(), steps, ctx)
    expect(r.applied.map((s) => s.kind)).toEqual(['addZoom', 'cut', 'speed', 'cursor', 'captions', 'frame', 'shareTarget'])
    expect(r.skipped.map((s) => s.reason)).toEqual(['overlaps a zoom that is already there', 'there is no camera in this project', 'needs a transcript'])
    expect(r.project.zooms).toHaveLength(1)
    expect(r.project.zooms[0]).toMatchObject({ type: 'manual', zoom: 2.5, manualTargetPoint: { x: 0.2, y: 0.3 } })
    expect(r.project.clips.some((c) => c.sourceStartMs === 12000)).toBe(true)
    expect(r.project.clips.find((c) => c.sourceStartMs === 14000)?.speed).toBe(2)
    expect(r.project.clips.find((c) => c.sourceStartMs === 0)?.hideCursor).toBe(true)
    expect(r.project.clips.find((c) => c.sourceStartMs === 1000)?.hideCursor).toBe(false)
    expect(r.project.config).toMatchObject({ showTranscript: true, transcriptSizeRatio: 1.4, captionPosition: 'top', defaultOutputAspectRatio: '9:16' })
    expect(r.effects.map((e) => e.kind)).toEqual(['shareTarget'])
    expect(r.project.config.backgroundPaddingRatio).toBe(defaultProjectConfig.backgroundPaddingRatio)
    expect(planSummaryText(r.applied, r.skipped)).toMatch(/^7 changes applied; 3 skipped/)
  })
  it('handles camera layouts and masks when there is a camera', () => {
    const r = applyPlan(project(true), [
      { kind: 'defaultLayout', type: 'cutout', x: 0, y: 1, size: 0.3, note: 'Cutout bottom left' },
      { kind: 'addLayout', startMs: 2000, endMs: 5000, type: 'only-camera', note: 'Fullscreen camera' },
      { kind: 'addMask', startMs: 1000, endMs: 3000, type: 'sensitive-data', x: 0.1, y: 0.1, width: 0.3, height: 0.2, note: 'Blurred the email' },
      { kind: 'removeMask', id: 'nope', note: 'x' }
    ], ctx)
    expect(r.project.config.defaultLayout).toMatchObject({ type: 'cutout', cameraSize: 0.3, cameraPositionPoint: { x: 0, y: 1 } })
    expect(r.project.layouts[0]).toMatchObject({ type: 'only-camera', sourceStartMs: 2000, sourceEndMs: 5000 })
    expect(r.project.masks[0]).toMatchObject({ type: 'sensitive-data', region: { x: 0.1, y: 0.1, width: 0.3, height: 0.2 } })
    expect(r.skipped[0]?.reason).toBe('no mask "nope"')
  })
  it('describes rows with the track and time the Tracks view uses', () => {
    expect(describeStep({ kind: 'addZoom', startMs: 12400, endMs: 15000, zoom: 2, note: 'on the sidebar' })).toEqual({ timeMs: 12400, track: 'zoom', chip: 'Zoom 2×', text: 'on the sidebar' })
    expect(describeStep({ kind: 'frame', ratio: null, note: 'Auto frame' }).track).toBe('project')
    expect(describeStep({ kind: 'cut', startMs: 6000, endMs: 7000, note: 'at the end of the intro' }).chip).toBe('Cut')
  })
})

describe('recipes (S6)', () => {
  it('rebases times to fractions and back, within a frame', async () => {
    const { recipeFrom, applyRecipe, recipeFileName, recipeFromJson } = await import('./director')
    const steps: PlanStep[] = [
      { kind: 'addZoom', startMs: 30000, endMs: 33000, note: 'Zoomed' },
      { kind: 'cursor', startMs: 0, endMs: 6000, hidden: true, note: 'Hid the cursor' },
      { kind: 'captions', show: true, size: 1.3, note: 'Captions' },
      { kind: 'aiVoice', atMs: 60000, text: 'Hello', voiceId: 'nova', note: 'Voice' }
    ]
    const r = recipeFrom(' Onboarding treatment ', 'zoom on the sidebar', steps, 120000, new Date('2026-12-12T00:00:00Z'))
    expect(r.name).toBe('Onboarding treatment')
    expect(r.steps[0]).toMatchObject({ startMs: 0.25, endMs: 0.275 })
    expect(r.steps[3]).toMatchObject({ atMs: 0.5 })
    const back = applyRecipe(r, 60000)
    expect(back[0]).toMatchObject({ startMs: 15000, endMs: 16500 })
    expect(back[1]).toMatchObject({ startMs: 0, endMs: 3000, hidden: true })
    expect(back[2]).toEqual(steps[2])
    expect(back[3]).toMatchObject({ atMs: 30000 })
    expect(recipeFileName('Bug report: short/long?')).toBe('Bug report- short-long-.json')
    expect(recipeFromJson(JSON.parse(JSON.stringify(r)))?.steps).toHaveLength(4)
    expect(recipeFromJson({ name: 'x', steps: [{ kind: 'fly' }, { kind: 'camera', hidden: true }] })?.steps).toHaveLength(1)
    expect(recipeFromJson('nope')).toBeNull()
  })
})

describe('streaming (S7)', () => {
  it('reads the closed steps out of an unfinished answer', async () => {
    const { parsePartialPlan } = await import('./director')
    const full = '{"steps":[{"kind":"addZoom","startMs":1000,"endMs":4000,"note":"Zoomed on {the} sidebar"},{"kind":"cut","startMs":5000,"endMs":6000,"note":"Cut \\"it\\""},{"kind":"frame","ratio":"9:16","note":"Vert'
    expect(parsePartialPlan(full).map((s) => s.kind)).toEqual(['addZoom', 'cut'])
    expect(parsePartialPlan('{"steps":[')).toEqual([])
    expect(parsePartialPlan('Thinking…')).toEqual([])
    expect(parsePartialPlan('{"steps":[{"kind":"fly"},{"kind":"camera","hidden":true}],"answer":""}').map((s) => s.kind)).toEqual(['camera'])
  })
})

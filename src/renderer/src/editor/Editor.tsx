import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ACTIONS, actionForKey } from '@core/editor/actions'
import { withOverrides } from '@core/settings'
import { ASPECT_OPTIONS, aspectLabel, type Box } from '@core/editor/aspect'
import {
  applyTypingSuggestion,
  canResetAll,
  clipAtOutput,
  clipAtSource,
  clipSettings,
  joinClips,
  mergeWith,
  outputDurationMs,
  outputToSource,
  sourceToOutput,
  removeClip,
  removeTrim,
  resetAllClips,
  rippleRemoveBefore,
  splitClip,
  typingGroups,
  updateClip,
  type Clip,
  type ClipSettings,
  type TypingGroup
} from '@core/editor/clips'
import { applyCropAspect, cropFromFractions, cropToFractions } from '@core/editor/crop'
import { addZoomAt, automaticZooms, duplicateZoom, removeZoom, setAllDisabled, splitZoom, stepZoomLevel, updateZoom, zoomSettings, type ZoomRange, type ZoomSettings, isLoupe, type ZoomStyle, zoomAt } from '@core/editor/zooms'
import { addMaskAt, applyOpacityToAll, disableAllMasks, maskAt, maskSettings, nudgeRegion, pasteMaskSettings, removeMask, splitMask, updateMask, type Mask, type MaskSettings, type MaskType } from '@core/editor/masks'
import { addLayoutAt, applyCameraSizeToAll, layoutAt, layoutSettings, pasteLayoutSettings, removeLayout, splitLayout, stepPosition, updateLayout, type CameraLayout, type LayoutSettings, type LayoutType, type MoveDirection } from '@core/editor/cameraLayout'
import { appPrefsFrom } from '@core/appPrefs'
import { canRedo, canUndo, createHistory, record, redo, undo } from '@core/editor/history'
import { isAutoType } from '@core/editor/zooms'
import { LAYOUT_NAMES, usesCutout, WAIT_FOR_TASKS } from '@core/editor/cameraLayout'
import { maskLabel } from '@core/editor/masks'
import { languageName, fillerRangesAt } from '@core/editor/captions'
import { AnimationPanel } from './AnimationPanel'
import { EnhancePanel } from './EnhancePanel'
import { LutStudio } from './LutStudio'
import { customLutFile, customLutId, isCustomLut, parseCube, type Lut3D } from '@core/editor/lut'
import { ItemsPanel } from './ItemsPanel'
import { Icon } from './railIcons'
import { showsSidebar, showsTimeline, togglePreview, toggleSidebar, toggleTimeline, type LayoutState } from '@core/editor/layout'
import {
  goToFirstFrame,
  goToLastFrame,
  initialPlayback,
  playBackwardOrIncreaseSpeed,
  playForwardOrIncreaseSpeed,
  seek,
  setSpeed,
  SPEED_CHOICES,
  speedLabel,
  step,
  stopAndResetSpeed,
  tick,
  togglePlay,
  type PlaybackState
} from '@core/editor/playback'
import { CUT_TOO_SHORT, initialView, keepVisible, zoomView, type TimelineView } from '@core/editor/timelineView'
import type { Project } from '@core/project'
import { agoLabel, formatTransport } from '@core/time'
import type { OpenedProject } from '@core/projectFile'
import { BackgroundPanel } from './BackgroundPanel'
import { CameraPanel, LayoutPanel } from './CameraPanel'
import { MaskPanel } from './MaskPanel'
import { VoiceOverPanel } from './VoiceOverPanel'
import { VoiceoverRecorder } from './VoiceoverRecorder'
import { addVoiceOver, applyVolumeToAll as applyVoiceVolumeToAll, canStartAt, clampDuration as clampVoiceDuration, recordingLimitMs, removeVoiceOver, updateVoiceOver, VOICEOVER_ADDED, voiceOverPlayingAt, type VoiceOver } from '@core/editor/voiceovers'
import { DUCK_GAIN, enhanceSummary } from '@core/editor/enhance'
import { lookById } from '@core/editor/looks'
import { ShortcutsPanel } from './ShortcutsPanel'
import { AudioPanel } from './AudioPanel'
import { CaptionsPanel, TranscriptEditor } from './CaptionsPanel'
import { PresetsPopover } from './PresetsPopover'
import { applyPreset, type Preset } from '@core/editor/presets'
import { budgetLine, buildCues, cueOptionsFor, cuesOverBudget, cutRanges, WORD_BUDGET, detectFillers, fillerRanges, GENERATING_TOAST, longPauses, REGENERATE_WARNING, replaceWordText, setWordsHidden, subtitleFile, tightenPause, timedCues, wordsRange, type SubtitleFormat } from '@core/editor/captions'
import { backgroundSource, deviceGain, masterGain, micGain, musicGain, systemGain } from '@core/editor/audio'
import { silenceGaps as gapsOf, speechRanges, type TimeRange } from '@core/editor/speech'
import { ENABLE_QUESTION, isShown, setAllHidden, setHidden, setHiddenForLabel, setKindDisabled, shortcutEvents } from '@core/editor/shortcuts'
import { ClipPanel } from './ClipPanel'
import { CommandMenu } from './CommandMenu'
import { CursorPanel } from './CursorPanel'
import { ExportDialog } from './ExportDialog'
import { Snow } from './Snow'
import { detectMaskShifts } from './maskShift'
import type { FaceSample } from '@core/editor/faceTrack'
import { isSnowSeason } from '@core/snow'
import { CropTool } from './CropTool'
import { Stage, type StageHandle } from './Stage'
import { Timeline, type TrackId, type TrackVisibility } from './Timeline'
import { Disclosure } from './Disclosure'
import { outputRatio } from '@core/editor/aspect'
import { sceneCards, TIMELINE_MODE_KEY, timelineModeFrom, type SceneCard, type TimelineMode } from '@core/editor/story'
import { isFreshRecording, NOTHING_AUTOMATIC, openingSummary, passSummary, withoutAutomaticChanges, type Summary } from '@core/editor/summary'
import { applyPlan, describeStep, directorPromise, directorSettingsFrom, planSummaryText, projectBrief, recipeFrom, type DirectorScope, type DirectorSettings, type PlanStep, type Recipe } from '@core/editor/director'
import { shareTarget } from '@core/editor/shareTargets'
import { applyCheckFix, runChecks, type CheckContext } from '@core/editor/checks'
import { highlightCut, highlightSummary, openingHighlight, type HighlightInput } from '@core/editor/highlight'
import { posterOutputMs, posterSourceMs } from '@core/editor/poster'
import { drawPoster } from './posterDraw'
import type { ShareTargetId } from '@core/editor/shareTargets'
import type { ExportSettings } from '@core/editor/exportSettings'
import { Toasts, type PlainToast } from './Toast'
import { ZoomPanel } from './ZoomPanel'
import { useEditorPrefs } from './useEditorPrefs'

const PANELS: { id: string; label: string; key: string; color?: string }[] = [
  { id: 'background', label: 'Look', key: '⌘1', color: 'linear-gradient(135deg, #5a3a8a, #c9608a)' },
  { id: 'zooms', label: 'Zooms', key: '⌘2', color: 'var(--zoom)' },
  { id: 'cursor', label: 'Cursor', key: '⌘3', color: 'var(--text2)' },
  { id: 'camera', label: 'Camera', key: '⌘4', color: 'var(--layout)' },
  { id: 'audio', label: 'Audio', key: '⌘5', color: 'var(--voice)' },
  { id: 'captions', label: 'Captions', key: '⌘6', color: 'var(--caption)' },
  { id: 'overlays', label: 'Overlays', key: '⌘7', color: 'var(--mask)' },
  { id: 'enhance', label: 'Enhance', key: '⌘8', color: 'var(--accent)' },
  { id: 'clips', label: 'Clips', key: '⌘9', color: 'var(--clip)' }
]
/** Design system: the nine areas fold the old panels in; Animation lives under Zooms, Masks and Shortcuts under Overlays. */
const AREA_OF: Record<string, string> = { animations: 'zooms', masks: 'overlays', shortcuts: 'overlays' }

interface Props {
  opened: OpenedProject
  notice: string | null
  onDismissNotice: () => void
}

/** The editor shell (specs 48–79) around an open project. */
export function Editor({ opened, notice, onDismissNotice }: Props): React.JSX.Element {
  const [prefs, setPrefs] = useEditorPrefs()
  // Spec S2: a fresh vertical recording over 45 s opens already cut to 15 s, as one history step over the original.
  const openingCut = useMemo(() => openingHighlight(opened.project, opened.markers), [opened])
  const [history, setHistory] = useState(() => (openingCut ? record(createHistory(opened.project), { ...openingCut.project, updatedAt: new Date().toISOString() }) : createHistory(opened.project)))
  const project = history.present
  const [pb, setPb] = useState<PlaybackState>(() => initialPlayback(prefs.playbackLoop))
  const [preview, setPreview] = useState<number | null>(null)
  const [view, setView] = useState<TimelineView>(() => initialView(opened.project.recording.durationMs))
  const [visible, setVisible] = useState<TrackVisibility>({ zooms: true, layouts: !!opened.media.camera, masks: opened.project.masks.length > 0, shortcuts: opened.project.recording.keys.length > 0, captions: opened.project.transcript !== null, voiceovers: opened.project.voiceOvers.length > 0 })
  const [generating, setGenerating] = useState(false)
  /** Spec 205: model download and Whisper progress while generating. */
  const [transcriptProgress, setTranscriptProgress] = useState<{ task: string; value: number } | null>(null)
  useEffect(() => window.recscene.captions.onProgress((p) => setTranscriptProgress(p.task ? p : null)), [])
  const [presetsOpen, setPresetsOpen] = useState(false)
  const [transcriptEditing, setTranscriptEditing] = useState(false)
  const [wordSelection, setWordSelection] = useState<[number, number] | null>(null)
  const [showDeleted, setShowDeleted] = useState(true)
  const [layout, setLayout] = useState<LayoutState>('edit')
  const [panel, setPanel] = useState('background')
  const [overlayTab, setOverlayTab] = useState<'masks' | 'shortcuts'>('masks')
  const [timelineMode, setTimelineModeState] = useState<TimelineMode>(() => { try { return timelineModeFrom(localStorage.getItem(TIMELINE_MODE_KEY)) } catch { return 'story' } })
  const setTimelineMode = useCallback((m: TimelineMode) => { setTimelineModeState(m); try { localStorage.setItem(TIMELINE_MODE_KEY, m) } catch { /* private mode */ } }, [])
  const [overlay, setOverlay] = useState<'command' | 'guide' | null>(null)
  /** The Director's Preview: the plan applied to a copy, shown but never recorded. */
  const [previewProject, setPreviewProject] = useState<Project | null>(null)
  const [director, setDirector] = useState<DirectorSettings>(() => directorSettingsFrom({}))
  const [recipes, setRecipes] = useState<Recipe[]>([])
  /** Spec S6: the last plan the Director applied, until it is saved as a recipe. */
  const lastPlan = useRef<{ request: string; steps: PlanStep[] } | null>(null)
  useEffect(() => { void window.recscene.director.recipes().then(setRecipes) }, [])
  const [speedOpen, setSpeedOpen] = useState(false)
  const [aspectOpen, setAspectOpen] = useState(false)
  const [saved, setSaved] = useState<{ at: string | null; dirty: boolean; toast: string | null }>({ at: opened.project.lastSavedAt ?? null, dirty: !!openingCut, toast: null })
  const [toast, setToast] = useState<PlainToast | null>(null)
  // Design system (Toast): the summary card when a fresh recording opens, and after an Enhance pass or a Director plan.
  const [summary, setSummary] = useState<Summary | null>(() => {
    if (!isFreshRecording(opened.project)) return null
    const opening = openingSummary(opened.project)
    if (!openingCut) return opening
    return { lead: opening.lead || 'Made it a scene.', text: `${opening.text === NOTHING_AUTOMATIC ? '' : opening.text + ' '}${highlightSummary(openingCut.result, 15000)}`, actions: [{ id: 'review', label: 'Review' }, { id: 'undoAll', label: 'Undo all' }] }
  })
  const [sourceDurationMs, setSourceDurationMs] = useState(opened.project.recording.durationMs)
  const [selectedClipId, setSelectedClipId] = useState<string | null>(null)
  const [draftClips, setDraftClips] = useState<Clip[] | null>(null)
  const [clipboard, setClipboard] = useState<ClipSettings | null>(null)
  const [cropping, setCropping] = useState(false)
  const [selectedZoomId, setSelectedZoomId] = useState<string | null>(null)
  const [draftZooms, setDraftZooms] = useState<ZoomRange[] | null>(null)
  const [zoomClipboard, setZoomClipboard] = useState<ZoomSettings | null>(null)
  const [defaultZoomLevel, setDefaultZoomLevel] = useState(2)
  /** Spec 283: the style of the last edited zoom, reused for new ones. */
  const [zoomStyle, setZoomStyle] = useState<ZoomStyle>({})
  /** Spec 83: the timeline's scissors tool. */
  const [splitMode, setSplitMode] = useState(false)
  /** Spec 79: the seasonal snow preference; the season itself is a date check (localStorage.recsceneSnow = '1' in DevTools forces it, to check the effect out of season). */
  const [snowOn, setSnowOn] = useState(false)
  /** Spec 266: Settings › Advanced › Debug video frame info. */
  const [videoDebug, setVideoDebug] = useState(false)
  /** Spec 287: the custom .cube in use, parsed from the bundle. */
  const [lut, setLut] = useState<Lut3D | null>(null)
  const [lutStudioOpen, setLutStudioOpen] = useState(false)
  const lutId = project.config.lut
  useEffect(() => {
    if (!isCustomLut(lutId)) { return }
    let cancelled = false
    void window.recscene.project.mediaUrl(customLutFile(lutId)).then(async (url) => {
      if (!url) throw new Error('LUT not in the project')
      const text = await (await fetch(url)).text()
      if (!cancelled) setLut(parseCube(text))
    }).catch((e: unknown) => console.warn('LUT', e))
    return () => { cancelled = true }
  }, [lutId, opened.projectDir])
  const activeLut = isCustomLut(lutId) ? lut : null
  const importLut = (): void => {
    void window.recscene.project.importLut().then((file) => { if (file) edit({ ...project, config: { ...project.config, lut: customLutId(file), lutIntensity: 1 } }) }).catch((e: unknown) => notify(e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e)))
  }
  /** Face tracking: the helper's face samples for camera.mov, loaded when the toggle is on. */
  const [faces, setFaces] = useState<FaceSample[]>([])
  const wantFaces = project.config.enableFaceTracking && !!project.recording.camera
  useEffect(() => {
    if (!wantFaces) return
    let cancelled = false
    window.recscene.project.faces().then((f) => { if (!cancelled) setFaces(f) }).catch((e: unknown) => console.warn('face tracking', e))
    return () => { cancelled = true }
  }, [wantFaces, opened.projectDir])
  /** Spec 197: the detection preference and each mask's flagged source times. */
  const [detectShift, setDetectShift] = useState(false)
  const [detectedShifts, setMaskShifts] = useState<Record<string, number[]>>({})
  const maskShifts = detectShift ? detectedShifts : {}
  const snowSeason = useMemo(() => isSnowSeason(new Date()) || localStorage.getItem('recsceneSnow') === '1', [])
  useEffect(() => {
    void window.recscene.prefs.get().then((raw) => { setSnowOn(raw['enableSnow'] !== false); setVideoDebug(raw['enableVideoDebugInfo'] === true); setDetectShift(raw['detectMaskedContentShift'] === true) })
    return window.recscene.prefs.onChanged((s) => { setSnowOn(s.enableSnow); setVideoDebug(s.enableVideoDebugInfo); setDetectShift(s.detectMaskedContentShift) })
  }, [])
  const [selectedLayoutId, setSelectedLayoutId] = useState<string | null>(null)
  const [draftLayouts, setDraftLayouts] = useState<CameraLayout[] | null>(null)
  const [layoutClipboard, setLayoutClipboard] = useState<LayoutSettings | null>(null)
  const [selectedMaskId, setSelectedMaskId] = useState<string | null>(null)
  const [selectedVoiceOverId, setSelectedVoiceOverId] = useState<string | null>(null)
  const [draftVoiceOvers, setDraftVoiceOvers] = useState<VoiceOver[] | null>(null)
  /** Spec 221: the Voiceover editor, opened at a source and output time. */
  const [recorder, setRecorder] = useState<{ sourceMs: number; outputMs: number; limitMs: number; clipSpeed: number } | null>(null)
  /** Spec 292: the Enhance panel's Voiceover kind, the key state and a generation in flight. */
  const [voKind, setVoKind] = useState<'record' | 'ai'>('record')
  const [aiKeySet, setAiKeySet] = useState(false)
  const [aiGenerating, setAiGenerating] = useState(false)
  useEffect(() => {
    const check = (): void => void window.recscene.aiVoice.key().then((k) => setAiKeySet(k.set)).catch(() => undefined)
    check()
    window.addEventListener('focus', check)
    return () => window.removeEventListener('focus', check)
  }, [])
  const [draftMasks, setDraftMasks] = useState<Mask[] | null>(null)
  const [maskClipboard, setMaskClipboard] = useState<MaskSettings | null>(null)
  const [backgroundImageUrl, setBackgroundImageUrl] = useState<string | null>(null)
  const [exporting, setExporting] = useState(false)
  const [recBox, setRecBox] = useState<Box>({ x: 0, y: 0, width: 0, height: 0 })
  const stage = useRef<StageHandle>(null)
  const lastTick = useRef<number | null>(null)
  const timeRef = useRef(0)

  const base = previewProject ?? project
  const clips = draftClips ?? base.clips
  const zooms = draftZooms ?? base.zooms
  const selectedZoom = zooms.find((z) => z.id === selectedZoomId) ?? null
  const selectedZoomIndex = selectedZoom ? zooms.indexOf(selectedZoom) : -1
  const layouts = draftLayouts ?? base.layouts
  const selectedLayout = layouts.find((l) => l.id === selectedLayoutId) ?? null
  const selectedLayoutIndex = selectedLayout ? layouts.indexOf(selectedLayout) : -1
  const hasCamera = !!opened.media.camera && !!project.recording.camera
  const masks = draftMasks ?? base.masks
  // Spec 197: after edits settle, sample every mask's range; a new edit cancels a run in progress.
  const maskKey = project.masks.map((m) => `${m.id}:${m.sourceStartMs}:${m.sourceEndMs}:${m.region.x}:${m.region.y}:${m.region.width}:${m.region.height}`).join('|')
  useEffect(() => {
    if (!detectShift) return
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      void (async () => {
        const next: Record<string, number[]> = {}
        for (const m of project.masks) {
          if (controller.signal.aborted) return
          try { next[m.id] = await detectMaskShifts(opened.media.screen, m, project.recording.screen, controller.signal) } catch { next[m.id] = [] }
        }
        if (!controller.signal.aborted) setMaskShifts(next)
      })()
    }, 800)
    return () => { controller.abort(); window.clearTimeout(timer) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detectShift, maskKey, opened.media.screen])
  const selectedMask = masks.find((m) => m.id === selectedMaskId) ?? null
  const selectedMaskIndex = selectedMask ? masks.indexOf(selectedMask) : -1
  const voiceOvers = draftVoiceOvers ?? base.voiceOvers
  const selectedVoiceOver = voiceOvers.find((v) => v.id === selectedVoiceOverId) ?? null
  const selectedVoiceOverIndex = selectedVoiceOver ? voiceOvers.indexOf(selectedVoiceOver) : -1
  const voiceUrl = useCallback((file: string) => opened.media.screen.replace(/[^/]+$/, encodeURIComponent(file)), [opened.media.screen])
  /** Spec 285: the person matte, asked for once a cutout layout is in play. */
  const [matteError, setMatteError] = useState<string | null>(null)
  const [matteFile, setMatteFile] = useState<string | null>(null)
  const matteAsked = useRef(false)
  const cutoutInUse = hasCamera && usesCutout(project.config, layouts)
  const matteState: 'idle' | 'running' | 'ready' | 'failed' = matteFile ? 'ready' : matteError ? 'failed' : cutoutInUse ? 'running' : 'idle'
  useEffect(() => {
    if (!cutoutInUse || matteAsked.current) return
    matteAsked.current = true
    window.recscene.project.matte().then((file) => setMatteFile(file)).catch((e: unknown) => setMatteError((e instanceof Error ? e.message : String(e)).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')))
  }, [cutoutInUse])
  const matteUrl = matteFile ? voiceUrl(matteFile) : null
  const shownProject = draftZooms || draftLayouts || draftMasks ? { ...base, zooms: draftZooms ?? base.zooms, layouts: draftLayouts ?? base.layouts, masks: draftMasks ?? base.masks } : base
  const durationMs = outputDurationMs(clips)
  const sourceMs = outputToSource(clips, preview ?? pb.timeMs)
  const currentClip = clipAtOutput(clips, pb.timeMs)?.clip ?? null
  const selectedClip = clips.find((c) => c.id === selectedClipId) ?? null
  const selectedIndex = selectedClip ? clips.indexOf(selectedClip) : -1
  const typing = useMemo(() => typingGroups(project.recording.keys).filter((g) => !project.config.resolvedTypingSuggestions.includes(g.startMs)), [project.recording.keys, project.config.resolvedTypingSuggestions])

  useEffect(() => {
    timeRef.current = pb.timeMs
  }, [pb.timeMs])

  useEffect(() => {
    void window.recscene.prefs.get().then((raw) => { setDefaultZoomLevel(appPrefsFrom(raw).defaultZoomLevel ?? 2); setDirector(directorSettingsFrom(raw)) })
    return window.recscene.prefs.onChanged((next) => setDirector(directorSettingsFrom(next as unknown as Record<string, unknown>)))
  }, [])

  // Specs 218–219: the background track's url, from the bundle, the library folder or the project (that one needs main).
  const backgroundAudio = project.config.backgroundAudioFileName
  const [projectMusic, setProjectMusic] = useState<{ file: string; url: string } | null>(null)
  useEffect(() => {
    const src = backgroundSource(backgroundAudio)
    if (src?.kind !== 'project') return
    let cancelled = false
    void window.recscene.project.mediaUrl(src.file).then((url) => {
      if (!cancelled && url) setProjectMusic({ file: src.file, url })
    })
    return () => {
      cancelled = true
    }
  }, [backgroundAudio])
  const musicUrl = useMemo(() => {
    const src = backgroundSource(backgroundAudio)
    if (!src) return null
    if (src.kind === 'bundled') return `${opened.media.assets}/music/${src.id}.m4a`
    if (src.kind === 'library') return `${opened.media.library}/${encodeURIComponent(src.file)}`
    return projectMusic?.file === src.file ? projectMusic.url : null
  }, [backgroundAudio, opened.media.assets, opened.media.library, projectMusic])

  // Spec 286: speech ranges from the microphone track, decoded for every project with a mic track so the
  // checks can tell a silent take apart (dogfood 2026-12-12) and hide-during-silence has them ready.
  const [speech, setSpeech] = useState<{ url: string; ranges: TimeRange[] } | null>(null)
  const wantSpeech = !!opened.media.mic
  const micUrlForSpeech = opened.media.mic
  useEffect(() => {
    if (!wantSpeech || !micUrlForSpeech) return
    let cancelled = false
    void (async () => {
      try {
        const buf = await (await fetch(micUrlForSpeech)).arrayBuffer()
        const ctx = new AudioContext()
        const decoded = await ctx.decodeAudioData(buf)
        void ctx.close()
        if (!cancelled) setSpeech({ url: micUrlForSpeech, ranges: speechRanges(decoded.getChannelData(0), decoded.sampleRate) })
      } catch {
        if (!cancelled) setSpeech({ url: micUrlForSpeech, ranges: [] })
      }
    })()
    return () => {
      cancelled = true
    }
  }, [wantSpeech, micUrlForSpeech])
  const speechState: 'off' | 'checking' | 'found' | 'none' = !wantSpeech || project.config.hideDuringSilenceMs === null ? 'off' : !speech || speech.url !== micUrlForSpeech ? 'checking' : speech.ranges.length ? 'found' : 'none'
  const micSilent = wantSpeech && !!speech && speech.url === micUrlForSpeech && speech.ranges.length === 0
  const silenceGaps = useMemo(() => (wantSpeech && speech && speech.url === micUrlForSpeech && speech.ranges.length && project.config.hideDuringSilenceMs !== null ? gapsOf(speech.ranges, sourceDurationMs, project.config.hideDuringSilenceMs) : []), [wantSpeech, speech, micUrlForSpeech, sourceDurationMs, project.config.hideDuringSilenceMs])

  const backgroundImage = project.config.backgroundImage
  useEffect(() => {
    if (!backgroundImage) return
    void window.recscene.project.mediaUrl(backgroundImage).then(setBackgroundImageUrl)
  }, [backgroundImage])

  const importBackground = (source: File | ArrayBuffer): void => {
    void window.recscene.project
      .importBackgroundImage(source)
      .then((r) => {
        setBackgroundImageUrl(r.url)
        edit({ ...project, config: { ...project.config, backgroundType: 'image', backgroundImage: r.file } })
      })
      .catch((err: unknown) => notify(err instanceof Error ? err.message.replace(/^.*?: (?=[A-Z])/, '') : String(err)))
  }

  // The playback clock (specs 52–57); the loop preference is global (spec 57) and the view follows the playhead (spec 59).
  const loop = prefs.playbackLoop
  useEffect(() => {
    if (!pb.playing) {
      lastTick.current = null
      return
    }
    let raf = 0
    const frame = (now: number): void => {
      const elapsed = lastTick.current === null ? 0 : now - lastTick.current
      lastTick.current = now
      setPb((p) => tick({ ...p, loop }, elapsed, durationMs))
      setView((v) => keepVisible(v, timeRef.current, durationMs))
      raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
  }, [pb.playing, durationMs, loop])

  const edit = useCallback((next: Project) => {
    setHistory((h) => record(h, { ...next, updatedAt: new Date().toISOString() }))
    setSaved((s) => ({ ...s, dirty: true }))
  }, [])

  const save = useCallback(async () => {
    const { lastSavedAt } = await window.recscene.project.save(project)
    setSaved({ at: lastSavedAt, dirty: false, toast: 'Project saved' })
    window.setTimeout(() => setSaved((s) => ({ ...s, toast: null })), 2000)
    // The projects home shows the edited look: cache a small frame next to the project file.
    void drawPoster(project, opened.media.screen, opened.media.assets, backgroundImage ? backgroundImageUrl : null, posterSourceMs(project, project.clips), 360).then((png) => window.recscene.library.saveThumbnail(opened.projectDir, png)).catch(() => undefined)
  }, [project, opened.projectDir, backgroundImage, backgroundImageUrl, opened.media.assets, opened.media.screen])

  /** Back to the projects home; unsaved work is saved first (spec 73 autosaves anyway). */
  const closeProject = useCallback(async () => {
    if (saved.dirty) await save()
    await window.recscene.project.close()
  }, [saved.dirty, save])

  // Autosave every 30 s while dirty (spec 73).
  useEffect(() => {
    if (!prefs.autoSaveProject) return
    const id = window.setInterval(() => {
      if (saved.dirty) void save()
    }, 30_000)
    return () => window.clearInterval(id)
  }, [prefs.autoSaveProject, saved.dirty, save])

  const setClips = (next: Clip[]): void => edit({ ...project, clips: next })
  // Specs 205–212, 289–290: transcript generation and edit-by-transcript.
  const cues = useMemo(() => (project.transcript ? buildCues(project.transcript.words, cueOptionsFor({ captionOneLine: project.config.captionOneLine, captionBudget: project.config.captionBudget })) : []), [project.transcript, project.config.captionOneLine, project.config.captionBudget])
  const generateTranscript = (): void => {
    if (!opened.media.mic) return notify('No microphone recorded')
    if (project.transcript && !window.confirm(REGENERATE_WARNING)) return
    setGenerating(true)
    notify(GENERATING_TOAST)
    void window.recscene.captions
      .generate(project.config.transcriptLanguage === 'auto' ? null : project.config.transcriptLanguage, { method: project.config.transcriptMethod, model: project.config.whisperModel, prompt: project.config.whisperPrompt })
      .then((t) => {
        edit({ ...project, transcript: { ...t, words: detectFillers(t.words, t.language) }, config: { ...project.config, showTranscript: true } })
        setVisible((v) => ({ ...v, captions: true }))
        notify(t.words.length > 0 ? 'Transcript generated' : micSilent ? 'No speech found · the microphone track is silent' : 'Transcript generated, but no speech was recognised')
      })
      .catch((err: unknown) => notify(err instanceof Error ? err.message.replace(/^Error invoking remote method '[^']*': (Error: )?/, '') : String(err)))
      .finally(() => { setGenerating(false); setTranscriptProgress(null) })
  }
  const selectedWords = project.transcript && wordSelection ? project.transcript.words.slice(Math.min(...wordSelection), Math.max(...wordSelection) + 1) : []
  const exportTranscript = (format: SubtitleFormat): void => {
    const content = subtitleFile(timedCues(cues, clips), format)
    void window.recscene.captions.exportFile(format, content, project.name).then((p) => p && notify('Transcript exported'))
  }
  const notify = (text: string, action?: PlainToast['action']): void => setToast(action ? { text, action } : { text })
  // Dogfood 2026-12-12: a purpose that promised captions left the person to press Generate. A fresh recording
  // whose config shows captions starts the local transcript as it opens, when the model is already on this Mac.
  const autoTranscribed = useRef(false)
  useEffect(() => {
    if (autoTranscribed.current || !isFreshRecording(opened.project) || opened.project.transcript || !opened.project.config.showTranscript || !opened.media.mic) return
    autoTranscribed.current = true
    const method = opened.project.config.transcriptMethod
    const model = opened.project.config.whisperModel
    const timer = window.setTimeout(() => {
      void (method === 'whisper' ? window.recscene.captions.models().then((m) => m[model] === true) : Promise.resolve(true)).then((ready) => { if (ready) generateTranscript() })
    }, 600)
    return () => window.clearTimeout(timer)
    // generateTranscript closes over the live project; the ref keeps this to one start per opened recording.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opened])
  const summarise = (text: string): void => setSummary(passSummary(text))
  const clearToast = useCallback(() => setToast(null), [])
  const applyTyping = (group: TypingGroup, speed: number): void => {
    const r = applyTypingSuggestion(clips, group, speed)
    edit({ ...project, clips: r.clips, config: { ...project.config, resolvedTypingSuggestions: [...project.config.resolvedTypingSuggestions, group.startMs] } })
    if (!r.applied) notify('The part you want to cut is too short')
  }
  const ignoreTyping = (group: TypingGroup): void => edit({ ...project, config: { ...project.config, resolvedTypingSuggestions: [...project.config.resolvedTypingSuggestions, group.startMs] } })

  const setZooms = (next: ZoomRange[]): void => edit({ ...project, zooms: next })
  const setLayouts = (next: CameraLayout[]): void => edit({ ...project, layouts: next })
  const setMasks = (next: Mask[]): void => edit({ ...project, masks: next })
  const setVoiceOvers = (next: VoiceOver[]): void => edit({ ...project, voiceOvers: next })
  /** Spec 292: speaks the text at the playhead through the user's provider and lands it on the Voiceovers track. */
  const generateAiVoiceOver = (text: string, voiceId: string, replace?: VoiceOver, atSourceMs?: number): void => {
    const sourceMsAt = replace ? replace.sourceStartMs : atSourceMs ?? outputToSource(clips, pb.timeMs)
    const others = replace ? project.voiceOvers.filter((v) => v.id !== replace.id) : project.voiceOvers
    const error = canStartAt(others, sourceMsAt)
    if (error) return notify(error)
    setAiGenerating(true)
    window.recscene.aiVoice
      .generate(text, voiceId)
      .then((g) => {
        const limitMs = recordingLimitMs(others, sourceMsAt, sourceDurationMs)
        const item = { file: g.file, sourceStartMs: Math.round(sourceMsAt), voiceoverDurationMs: clampVoiceDuration(sourceMsAt, g.durationMs, limitMs), volume: replace?.volume ?? 1, attachMode: replace?.attachMode ?? ('all-frames' as const), hideRecording: replace?.hideRecording ?? false, isDisabled: replace?.isDisabled ?? false, ai: { voiceId: g.voiceId, text: g.text } }
        if (replace) {
          setVoiceOvers(updateVoiceOver(project.voiceOvers, replace.id, item))
          notify('Voiceover updated')
          return
        }
        const r = addVoiceOver(project.voiceOvers, item)
        if (r.error) return notify(r.error)
        setVoiceOvers(r.list)
        setVisible((v) => ({ ...v, voiceovers: true }))
        selectVoiceOver(r.voiceOver?.id ?? null)
        notify(VOICEOVER_ADDED)
      })
      .catch((e: unknown) => notify(e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e)))
      .finally(() => setAiGenerating(false))
  }
  const selectVoiceOver = (id: string | null): void => {
    setSelectedVoiceOverId(id)
    if (id) {
      setSelectedClipId(null)
      setSelectedZoomId(null)
      setSelectedLayoutId(null)
      setSelectedMaskId(null)
    }
  }
  /** Spec 221: open the Voiceover editor at a source time (the playhead by default). */
  const openRecorder = (sourceMsAt: number): void => {
    const error = canStartAt(project.voiceOvers, sourceMsAt)
    if (error) return notify(error)
    const clip = clipAtSource(clips, sourceMsAt)
    const out = sourceToOutput(clips, sourceMsAt)
    if (!clip || out === null) return notify('The playhead is outside the kept clips')
    const limitMs = Math.min(recordingLimitMs(project.voiceOvers, sourceMsAt, sourceDurationMs), clip.sourceEndMs)
    setPb((p) => ({ ...p, playing: false, timeMs: out }))
    setVisible((v) => ({ ...v, voiceovers: true }))
    setRecorder({ sourceMs: sourceMsAt, outputMs: out, limitMs, clipSpeed: clip.speed })
  }
  const selectMask = (id: string | null): void => {
    setSelectedMaskId(id)
    if (id) {
      setSelectedClipId(null)
      setSelectedZoomId(null)
      setSelectedLayoutId(null)
      setSelectedVoiceOverId(null)
    }
  }
  /** Specs 189–190, 192, 195: a new mask at a time, from a type or the copied settings. */
  const addMask = (sourceMsAt: number, type: MaskType = 'sensitive-data', settings?: MaskSettings): void => {
    const r = addMaskAt(masks, sourceMsAt, sourceDurationMs, type, settings)
    if (r.error) return notify(r.error)
    setMasks(r.masks)
    setVisible((v) => ({ ...v, masks: true }))
    selectMask(r.mask?.id ?? null)
    if (settings) notify('Mask applied')
  }
  /** Spec 196: show the mask's range on the timeline and seek to its start. */
  const focusMask = (mask: Mask, jump: boolean): void => {
    const a = sourceToOutput(clips, mask.sourceStartMs)
    const b = sourceToOutput(clips, mask.sourceEndMs)
    if (a === null) return notify('The mask lies in a cut part of the recording')
    const len = Math.max(1000, (b ?? durationMs) - a)
    setView(keepVisible({ startMs: Math.max(0, a - len * 0.25), visibleMs: len * 1.5 }, a, durationMs))
    if (jump) setPb((p) => seek(p, a, durationMs))
  }
  const addLayout = (sourceMsAt: number, type: LayoutType = 'only-camera'): void => {
    if (!hasCamera) return notify('No camera recorded')
    if (project.config.hideCamera) {
      if (!window.confirm('Webcam is disabled in your project, do you want to enable it?')) return
      edit({ ...project, config: { ...project.config, hideCamera: false } })
    }
    const r = addLayoutAt(layouts, sourceMsAt, sourceDurationMs, type, project.config.defaultLayout.cameraPositionPoint)
    if (r.error) return notify(r.error)
    setLayouts(r.layouts)
    setSelectedClipId(null)
    setSelectedZoomId(null)
    if (r.layout) setSelectedLayoutId(r.layout.id)
  }
  const moveLayoutCamera = (dir: MoveDirection): void => {
    if (!selectedLayout || selectedLayout.type !== 'both') return
    const next = stepPosition(selectedLayout.cameraPositionPoint, dir)
    if (next) setLayouts(updateLayout(layouts, selectedLayout.id, { cameraPositionPoint: next }))
  }
  const setDefaultLevel = (level: number): void => {
    setDefaultZoomLevel(level)
    void window.recscene.prefs.set({ defaultZoomLevel: level })
  }
  const addZoom = (sourceMsAt: number, type: 'follow-click-groups' | 'manual' = 'follow-click-groups'): void => {
    const r = addZoomAt(zooms, sourceMsAt, sourceDurationMs, defaultZoomLevel, type, undefined, zoomStyle)
    if (r.error) return notify(r.error)
    setZooms(r.zooms)
    setSelectedClipId(null)
    if (r.zoom) setSelectedZoomId(r.zoom.id)
  }

  const toggleTrack = (id: TrackId): void => {
    if (id === 'zooms') return
    // Spec 199: opening the Shortcuts track with labels off offers to turn them on.
    if (id === 'shortcuts' && !visible.shortcuts && project.recording.keys.length > 0 && !project.config.showShortcuts && window.confirm(ENABLE_QUESTION)) {
      edit({ ...project, config: { ...project.config, showShortcuts: true } })
    }
    setVisible((v) => ({ ...v, [id]: !v[id] }))
  }
  const shortcuts = useMemo(() => shortcutEvents(project.recording.keys, project.config), [project.recording.keys, project.config])
  const cards = useMemo(() => sceneCards(clips, sourceDurationMs, { transcript: project.transcript?.words ?? null, zooms, layouts, masks, voiceOvers, captionStarts: cues.map((c) => c.startMs), shortcutTimes: shortcuts.filter(isShown).map((k) => k.timeMs) }), [clips, sourceDurationMs, project.transcript, zooms, layouts, masks, voiceOvers, cues, shortcuts])
  const setShortcutConfig = (next: Project['config']): void => edit({ ...project, config: next })

  // The Director (design system, 5-director): the brief, the plan applied as one edit, Preview on a copy.
  const directorScope: DirectorScope | null = selectedClip
    ? { label: 'in this clip', startMs: selectedClip.sourceStartMs, endMs: selectedClip.sourceEndMs }
    : selectedZoom ? { label: 'in this zoom', startMs: selectedZoom.startMs, endMs: selectedZoom.endMs }
    : selectedLayout ? { label: 'in this layout', startMs: selectedLayout.sourceStartMs, endMs: selectedLayout.sourceEndMs }
    : selectedMask ? { label: 'in this mask', startMs: selectedMask.sourceStartMs, endMs: selectedMask.sourceEndMs }
    : null
  const planContext = {
    sourceDurationMs,
    defaultZoomLevel,
    fillers: (c: readonly Clip[]): Clip[] => (project.transcript ? cutRanges(c, fillerRangesAt(project.transcript.words, c, project.config.fillerLevel)) : [...c]),
    pauses: (c: readonly Clip[]): Clip[] => (project.transcript ? [...longPauses(project.transcript.words, c)].sort((a, b) => b.startMs - a.startMs).reduce((acc, p) => tightenPause(acc, p), [...c]) : [...c]),
    highlight: (c: readonly Clip[], targetMs: number): Clip[] => highlightCut(c, sourceDurationMs, targetMs, highlightInput).clips
  }
  // Spec S2: the 15-second cut from the beats the recording already has; one edit, reported in the summary card.
  const highlightInput: HighlightInput = { clicks: project.recording.clicks, flags: [...project.meta.recordingFlags, ...opened.markers.map((m) => m.timeMs)], words: project.transcript?.words ?? null, typing, zooms }
  const highlightTo = (targetMs: number): void => {
    const r = highlightCut(clips, sourceDurationMs, targetMs, highlightInput)
    edit({ ...project, clips: r.clips })
    setSummary({ lead: 'Highlight.', text: highlightSummary(r, targetMs), actions: [{ id: 'review', label: 'Review' }, { id: 'undo', label: 'Undo' }] })
    setTimelineMode('story')
  }
  // Spec S1: everything the export checks look at, from the state the editor already holds.
  const checkContext = (target: ShareTargetId, settings: Pick<ExportSettings, 'format'>): CheckContext => ({
    clips,
    sourceDurationMs,
    speech: speech && speech.url === micUrlForSpeech ? speech.ranges : null,
    typing,
    typingSpeed: prefs.typingPreferredSpeed,
    cursor: opened.cursor,
    target,
    settings,
    ratio: outputRatio(project.config.defaultOutputAspectRatio, project.config.recordingCrop ? { width: project.recording.screen.width * project.config.recordingCrop.width, height: project.recording.screen.height * project.config.recordingCrop.height } : project.recording.screen, project.config.backgroundPaddingRatio),
    matteState,
    cutoutInUse,
    generating,
    cuesOverBudget: cuesOverBudget(cues).length
  })
  const askDirector = (request: string): ReturnType<typeof window.recscene.director.plan> => window.recscene.director.plan(request, projectBrief(project, sourceDurationMs, sourceMs, directorScope))
  const applyDirector = (steps: PlanStep[], thenEdit: boolean, request = ''): void => {
    setPreviewProject(null)
    lastPlan.current = { request, steps }
    const r = applyPlan(project, steps, planContext)
    const changed = r.applied.some((st) => st.kind !== 'shareTarget' && st.kind !== 'aiVoice')
    if (changed) edit(r.project)
    for (const e of r.effects) {
      if (e.kind === 'shareTarget') { const t = shareTarget(e.id); if (t.settings) void window.recscene.export.saveSettings(t.settings, false) }
      else generateAiVoiceOver(e.text, e.voiceId, undefined, Math.max(0, Math.min(sourceDurationMs, e.atMs)))
    }
    setSummary({ lead: 'The Director applied the plan.', text: planSummaryText(r.applied, r.skipped), actions: [{ id: 'review', label: 'Review' }, ...(changed ? [{ id: 'undo' as const, label: 'Undo' }] : []), { id: 'saveRecipe', label: 'Save as recipe…' }] })
    if (thenEdit && changed) {
      setTimelineMode('tracks')
      const newZoom = r.project.zooms.find((z) => !project.zooms.some((o) => o.id === z.id))
      const newLayout = r.project.layouts.find((l) => !project.layouts.some((o) => o.id === l.id))
      const newMask = r.project.masks.find((m) => !project.masks.some((o) => o.id === m.id))
      const first = r.applied.map(describeStep).find((d) => d.timeMs !== null)
      const at = newZoom?.startMs ?? newLayout?.sourceStartMs ?? newMask?.sourceStartMs ?? first?.timeMs ?? null
      if (at !== null) { const o = sourceToOutput(r.project.clips, at); if (o !== null) setPb((p) => seek(p, o, outputDurationMs(r.project.clips))) }
      if (newZoom) { setSelectedZoomId(newZoom.id); setSelectedClipId(null); setSelectedLayoutId(null); setSelectedMaskId(null) }
      else if (newLayout) { setSelectedLayoutId(newLayout.id); setSelectedZoomId(null); setSelectedClipId(null); setSelectedMaskId(null) }
      else if (newMask) selectMask(newMask.id)
    }
  }
  const previewDirector = (steps: PlanStep[] | null): void => setPreviewProject(steps ? applyPlan(project, steps, planContext).project : null)

  const run = useCallback(
    (id: string): void => {
      const D = durationMs
      // Spec 256: feature use is counted by action id; transport keys are too frequent to be a signal.
      if (!/^(togglePlay|play|step|seek|frame)/.test(id)) void window.recscene.analytics.feature(id.split(':')[0] ?? id)
      switch (id) {
        case 'togglePlay': return setPb((p) => togglePlay(p, D))
        case 'playForwardOrIncreaseSpeed': return setPb((p) => playForwardOrIncreaseSpeed(p, D))
        case 'playBackwardOrIncreaseSpeed': return setPb((p) => playBackwardOrIncreaseSpeed(p, D))
        case 'stopAndResetSpeed': return setPb((p) => stopAndResetSpeed(p))
        case 'moveBackwards': return setPb((p) => step(p, 'back', false, D))
        case 'moveForwards': return setPb((p) => step(p, 'forward', false, D))
        case 'moveBackwardsFast': return setPb((p) => step(p, 'back', true, D))
        case 'moveForwardsFast': return setPb((p) => step(p, 'forward', true, D))
        case 'goToFirstFrame': return setPb((p) => goToFirstFrame(p))
        case 'goToLastFrame': return setPb((p) => goToLastFrame(p, D))
        case 'toggleLoop': return setPrefs({ playbackLoop: !prefs.playbackLoop })
        case 'timelineZoomIn': return selectedZoom ? setZooms(zooms.map((z) => (z.id === selectedZoom.id ? stepZoomLevel(z, 1) : z))) : setView((v) => zoomView(v, 0.75, D, pb.timeMs))
        case 'timelineZoomOut': return selectedZoom ? setZooms(zooms.map((z) => (z.id === selectedZoom.id ? stepZoomLevel(z, -1) : z))) : setView((v) => zoomView(v, 1.25, D, pb.timeMs))
        case 'toggleAudioScrubber': return setPrefs({ playbackAudioScrubber: !prefs.playbackAudioScrubber })
        case 'undo': return setHistory((h) => (canUndo(h) ? undo(h) : h))
        case 'redo': return setHistory((h) => (canRedo(h) ? redo(h) : h))
        case 'toggleSidebar': return setLayout((l) => toggleSidebar(l))
        case 'toggleTimeline': return setLayout((l) => toggleTimeline(l))
        case 'toggleStoryTracks': return setTimelineMode(timelineMode === 'story' ? 'tracks' : 'story')
        case 'autoHighlight': return void (setPanel('enhance'), setSelectedClipId(null), setSelectedZoomId(null), setSelectedLayoutId(null), setSelectedMaskId(null))
        case 'setPosterFrame': return void (edit({ ...project, config: { ...project.config, posterMs: Math.round(pb.timeMs) } }), notify('Poster frame set', { label: 'Automatic', run: () => edit({ ...project, config: { ...project.config, posterMs: null } }) }))
        case 'togglePreviewMode': return setLayout((l) => togglePreview(l))
        case 'toggleWaveform': return setPrefs({ hideAudioWaveform: !prefs.hideAudioWaveform })
        case 'toggleSmoothWaveform': return setPrefs({ enableSmoothWaveform: !prefs.enableSmoothWaveform })
        case 'toggleTimelineScrollbar': return setPrefs({ alwaysShowTimelineScrollbar: !prefs.alwaysShowTimelineScrollbar })
        case 'closeSidebarItem': return void (setOverlay(null), setSelectedClipId(null), setSelectedZoomId(null), setSelectedLayoutId(null), setSelectedMaskId(null), setCropping(false))
        case 'addSensitiveDataMask': return addMask(outputToSource(clips, pb.timeMs), 'sensitive-data')
        case 'addHighlightMask': return addMask(outputToSource(clips, pb.timeMs), 'highlight')
        case 'changeMaskTypeToHighlight': return selectedMask ? setMasks(updateMask(masks, selectedMask.id, { type: 'highlight' })) : undefined
        case 'changeMaskTypeToSensitiveData': return selectedMask ? setMasks(updateMask(masks, selectedMask.id, { type: 'sensitive-data' })) : undefined
        case 'toggleMaskDisabled': return selectedMask ? setMasks(updateMask(masks, selectedMask.id, { isDisabled: !selectedMask.isDisabled })) : undefined
        case 'disableAllMasks': return setMasks(disableAllMasks(masks))
        case 'copyMask':
          if (!selectedMask) return
          setMaskClipboard(maskSettings(selectedMask))
          return notify('Mask copied')
        case 'applyHighlightOpacityToAll':
          if (!selectedMask) return
          setMasks(applyOpacityToAll(masks, selectedMask.highlightMaskOpacity))
          return notify('Highlight mask opacity applied to all masks')
        case 'focusTimelineOnMask': return selectedMask ? focusMask(selectedMask, true) : undefined
        case 'focusTimelineOnMaskStart': return selectedMask ? focusMask(selectedMask, true) : undefined
        case 'removeAllMasks': return void (setSelectedMaskId(null), setMasks([]))
        case 'muteMicrophone': return edit({ ...project, config: { ...project.config, muteMicrophone: !project.config.muteMicrophone } })
        case 'muteSystemAudio': return edit({ ...project, config: { ...project.config, muteSystemAudio: !project.config.muteSystemAudio } })
        case 'muteBackgroundAudio': return edit({ ...project, config: { ...project.config, muteBackgroundAudio: !project.config.muteBackgroundAudio } })
        case 'removeBackgroundAudio': return edit({ ...project, config: { ...project.config, backgroundAudioFileName: null } })
        case 'openAudioLibraryFolder': return void window.recscene.music.openLibraryFolder()
        case 'toggleShowShortcuts': return edit({ ...project, config: { ...project.config, showShortcuts: !project.config.showShortcuts } })
        case 'hideAllShortcuts': return setShortcutConfig(setAllHidden(project.config, shortcuts, true))
        case 'showAllShortcuts': return setShortcutConfig(setAllHidden(project.config, shortcuts, false))
        case 'toggleHideCamera': return hasCamera ? edit({ ...project, config: { ...project.config, hideCamera: !project.config.hideCamera } }) : notify('No camera recorded')
        case 'addLayout': return addLayout(outputToSource(clips, pb.timeMs), 'only-camera')
        case 'addBothLayout': return addLayout(outputToSource(clips, pb.timeMs), 'both')
        case 'addSplitLayout': return addLayout(outputToSource(clips, pb.timeMs), 'split')
        case 'addScreenLayout': return addLayout(outputToSource(clips, pb.timeMs), 'only-screen')
        case 'toggleLayoutDisabled': return selectedLayout ? setLayouts(updateLayout(layouts, selectedLayout.id, { isDisabled: !selectedLayout.isDisabled })) : undefined
        case 'copyLayout':
          if (!selectedLayout) return
          setLayoutClipboard(layoutSettings(selectedLayout))
          return notify('Layout copied')
        case 'applyCameraLayoutSizeToAll': {
          if (!selectedLayout || selectedLayout.cameraSize === null) return
          const r = applyCameraSizeToAll(project.config, layouts, selectedLayout.cameraSize)
          edit({ ...project, config: { ...project.config, ...r.config }, layouts: r.layouts })
          return notify('Camera size applied to all layouts')
        }
        case 'removeAllLayouts': return void (setSelectedLayoutId(null), setLayouts([]))
        case 'moveLayoutCameraUp': return moveLayoutCamera('up')
        case 'moveLayoutCameraDown': return moveLayoutCamera('down')
        case 'moveLayoutCameraLeft': return moveLayoutCamera('left')
        case 'moveLayoutCameraRight': return moveLayoutCamera('right')
        case 'setLayoutModeDefault': return selectedLayout ? setLayouts(updateLayout(layouts, selectedLayout.id, { type: 'both' })) : undefined
        case 'setLayoutModeFullscreen': return selectedLayout ? setLayouts(updateLayout(layouts, selectedLayout.id, { type: 'only-camera' })) : undefined
        case 'setLayoutModeHide': return selectedLayout ? setLayouts(updateLayout(layouts, selectedLayout.id, { type: 'only-screen' })) : undefined
        case 'addZoom': return addZoom(outputToSource(clips, pb.timeMs))
        case 'addManualZoom': return addZoom(outputToSource(clips, pb.timeMs), 'manual')
        case 'duplicateZoom': return selectedZoom ? setZooms(duplicateZoom(zooms, selectedZoom.id, sourceDurationMs)) : undefined
        case 'toggleZoomDisabled': return selectedZoom ? setZooms(updateZoom(zooms, selectedZoom.id, { isDisabled: !selectedZoom.isDisabled })) : undefined
        case 'toggleSplitMode': return setSplitMode((m) => !m)
        case 'toggleZoomLoupe': {
          if (!selectedZoom) return
          const presentation = isLoupe(selectedZoom) ? 'screen' : 'loupe'
          setZoomStyle((s) => ({ ...s, presentation }))
          return setZooms(updateZoom(zooms, selectedZoom.id, { presentation }))
        }
        case 'disableAllZooms': return setZooms(setAllDisabled(zooms, true))
        case 'enableAllZooms': return setZooms(setAllDisabled(zooms, false))
        case 'applyZoomLevelToAll':
          if (!selectedZoom) return
          setZooms(zooms.map((z) => ({ ...z, zoom: selectedZoom.zoom })))
          return notify('Zoom level applied to all zooms')
        case 'restoreDefaultZooms': return void (setSelectedZoomId(null), setZooms(automaticZooms(project.recording.clicks, sourceDurationMs, defaultZoomLevel)))
        case 'removeAllZooms': return void (setSelectedZoomId(null), setZooms([]))
        case 'cut':
          if (!selectedZoom) return
          setZoomClipboard(zoomSettings(selectedZoom))
          setSelectedZoomId(null)
          setZooms(removeZoom(zooms, selectedZoom.id))
          return notify('Zoom range copied')
        case 'splitSliceAtCurrentTime': {
          if (selectedMask) {
            const r = splitMask(masks, outputToSource(clips, pb.timeMs))
            if (r.error) return notify(r.error)
            return setMasks(r.masks)
          }
          if (selectedLayout) {
            const r = splitLayout(layouts, outputToSource(clips, pb.timeMs))
            if (r.error) return notify(r.error)
            return setLayouts(r.layouts)
          }
          if (selectedZoom) {
            const r = splitZoom(zooms, outputToSource(clips, pb.timeMs))
            if (r.error) return notify(r.error)
            return setZooms(r.zooms)
          }
          const r = splitClip(clips, outputToSource(clips, pb.timeMs))
          if (r.error) return notify(r.error)
          return setClips(r.clips)
        }
        case 'recordVoiceover': return openRecorder(outputToSource(clips, pb.timeMs))
        case 'removeAllVoiceovers': return void (setSelectedVoiceOverId(null), setVoiceOvers([]))
        case 'addAiVoiceover': return void (setPanel('enhance'), setVoKind('ai'))
        case 'track:voiceovers': return toggleTrack('voiceovers')
        case 'removeSlice': {
          if (selectedVoiceOver) {
            setSelectedVoiceOverId(null)
            return setVoiceOvers(removeVoiceOver(voiceOvers, selectedVoiceOver.id))
          }
          if (selectedMask) {
            setSelectedMaskId(null)
            return setMasks(removeMask(masks, selectedMask.id))
          }
          if (selectedLayout) {
            setSelectedLayoutId(null)
            return setLayouts(removeLayout(layouts, selectedLayout.id))
          }
          if (selectedZoom) {
            setSelectedZoomId(null)
            return setZooms(removeZoom(zooms, selectedZoom.id))
          }
          const target = selectedClip ?? currentClip
          if (!target || clips.length <= 1) return
          setSelectedClipId(null)
          return setClips(removeClip(clips, target.id))
        }
        case 'rippleRemoveSlice': {
          const next = rippleRemoveBefore(clips, outputToSource(clips, pb.timeMs))
          if (next.length === clips.length) return notify('No cut before the playhead')
          return setClips(next)
        }
        case 'mergeWithPrevious': return selectedClip ? setClips(mergeWith(clips, selectedClip.id, 'previous')) : undefined
        case 'mergeWithNext': return selectedClip ? setClips(mergeWith(clips, selectedClip.id, 'next')) : undefined
        case 'applySpeedToAll': return selectedClip ? setClips(clips.map((c) => ({ ...c, speed: selectedClip.speed }))) : undefined
        case 'resetAllClips':
          if (!canResetAll(clips, sourceDurationMs)) return
          if (!window.confirm('Are you sure you want to reset trims and cuts for all slices')) return
          setSelectedClipId(null)
          return setClips(resetAllClips(sourceDurationMs))
        case 'crop': return void (setPb((p) => ({ ...p, playing: false })), setCropping(true))
        case 'paste': {
          if (maskClipboard && (selectedMask || (!zoomClipboard && !clipboard && !layoutClipboard))) {
            if (selectedMask) {
              setMasks(pasteMaskSettings(masks, selectedMask.id, maskClipboard))
              return notify('Mask applied')
            }
            return addMask(outputToSource(clips, pb.timeMs), maskClipboard.type, maskClipboard)
          }
          if (selectedLayout && layoutClipboard) {
            setLayouts(pasteLayoutSettings(layouts, selectedLayout.id, layoutClipboard))
            return notify('Layout settings pasted')
          }
          if (zoomClipboard && (selectedZoom || !clipboard)) {
            if (selectedZoom) {
              setZooms(updateZoom(zooms, selectedZoom.id, zoomClipboard))
              return notify('Zoom range settings pasted')
            }
            const r = addZoomAt(zooms, outputToSource(clips, pb.timeMs), sourceDurationMs, zoomClipboard.zoom, zoomClipboard.type)
            if (r.error) return notify(r.error)
            setZooms(r.zoom ? updateZoom(r.zooms, r.zoom.id, zoomClipboard) : r.zooms)
            return notify('Zoom range settings pasted')
          }
          if (!clipboard) return
          const target = clipAtSource(clips, outputToSource(clips, pb.timeMs))
          if (!target) return
          setClips(updateClip(clips, target.id, clipboard))
          return notify('Slice settings pasted')
        }
        case 'track:zooms': return selectedZoom ? setZooms(updateZoom(zooms, selectedZoom.id, { zoom: 1 })) : undefined
        case 'track:layouts': return selectedZoom ? setZooms(updateZoom(zooms, selectedZoom.id, { zoom: 1.2 })) : toggleTrack('layouts')
        case 'track:shortcuts': return selectedZoom ? setZooms(updateZoom(zooms, selectedZoom.id, { zoom: 1.4 })) : toggleTrack('shortcuts')
        case 'track:masks': return selectedZoom ? setZooms(updateZoom(zooms, selectedZoom.id, { zoom: 1.6 })) : toggleTrack('masks')
        case 'track:captions': return selectedZoom ? setZooms(updateZoom(zooms, selectedZoom.id, { zoom: 1.8 })) : toggleTrack('captions')
        case 'copyZipProject': return void (save().then(() => window.recscene.project.copyZip()).then(() => notify('Copied project to clipboard')).catch(() => notify('Failed to copy project to clipboard')))
        case 'extractRawFiles': return void window.recscene.project.extractRaw().then((p) => p && notify('Raw recording files extracted')).catch(() => notify('Failed to extract raw recording files'))
        case 'reelMode:off': return setPrefs({ reelPreviewMode: null })
        case 'reelMode:instagram': return setPrefs({ reelPreviewMode: 'instagram' })
        case 'reelMode:tiktok': return setPrefs({ reelPreviewMode: 'tiktok' })
        case 'openSettings': return void window.recscene.settings.open()
        case 'checkForUpdates': return void window.recscene.settings.checkForUpdates()
        case 'openChangelog': return void window.recscene.settings.openChangelog()
        case 'sendFeedback': return void window.recscene.settings.sendFeedback()
        case 'openAppDataFolder': return void window.recscene.settings.openAppData()
        case 'presets':
        case 'createPreset': return setPresetsOpen(true)
        case 'importPreset': return void window.recscene.presets.importFile().then((p) => p && notify('Preset imported')).catch(() => notify('Not a Recscene preset file'))
        case 'generateTranscript':
        case 'regenerateTranscript': return generateTranscript()
        case 'toggleHideTranscript': return edit({ ...project, config: { ...project.config, showTranscript: !project.config.showTranscript } })
        case 'editTranscript': return void (setPanel('captions'), setTranscriptEditing(true))
        case 'exportTranscript': return exportTranscript('srt')
        case 'removeFillerWords': {
          if (!project.transcript) return
          const ranges = fillerRanges(project.transcript.words, clips)
          if (ranges.length === 0) return notify('No filler words to remove')
          setClips(cutRanges(clips, ranges))
          return summarise(`Removed ${ranges.length} filler word${ranges.length === 1 ? '' : 's'} from the video.`)
        }
        case 'tightenPauses': {
          if (!project.transcript) return
          const pauses = longPauses(project.transcript.words, clips)
          if (pauses.length === 0) return notify('No long pauses')
          setClips([...pauses].sort((a, b) => b.startMs - a.startMs).reduce((c, p) => tightenPause(c, p), clips))
          return summarise(`Tightened ${pauses.length} long pause${pauses.length === 1 ? '' : 's'}.`)
        }
        case 'save': return void save()
        case 'saveAs': return void window.recscene.project.saveAs(project)
        case 'openProject': return void window.recscene.project.pick()
        case 'openLastProject': return
        case 'showInFinder': return void window.recscene.project.showInFinder()
        case 'closeProject': return void closeProject()
        case 'copyFrame':
          if (selectedZoom) {
            setZoomClipboard(zoomSettings(selectedZoom))
            return notify('Zoom range copied')
          }
          if (selectedClip) {
            setClipboard(clipSettings(selectedClip))
            return notify('Slice settings copied')
          }
          return void stage.current?.frameAsPng(2160).then((png) => window.recscene.project.copyFrame(png)).then(() => setSaved((s) => ({ ...s, toast: 'Current frame image copied to clipboard' }))).catch(() => setSaved((s) => ({ ...s, toast: 'Failed to copy current frame to clipboard' })))
        case 'exportFrame':
          return void stage.current?.frameAsPng(2160).then((png) => window.recscene.project.exportFrame(png, pb.timeMs))
        case 'export': {
          if (cutoutInUse && matteState !== 'ready') return notify(WAIT_FOR_TASKS)
          return void (setPb((p) => ({ ...p, playing: false })), setExporting(true))
        }
        case 'commandMenu': return setOverlay((o) => (o === 'command' ? null : 'command'))
        case 'shortcutsGuide': return setOverlay((o) => (o === 'guide' ? null : 'guide'))
        default:
          if (id.startsWith('exportTranscript:')) return exportTranscript(id.slice('exportTranscript:'.length) as SubtitleFormat)
          if (id.startsWith('sidebar:')) {
            const target = id.slice('sidebar:'.length)
            setPanel(AREA_OF[target] ?? target)
            if (target === 'masks' || target === 'shortcuts') setOverlayTab(target)
            // Spec 204: the track shows itself when the Keyboard Shortcuts panel opens.
            if (id === 'sidebar:shortcuts' && project.recording.keys.length > 0) setVisible((v) => ({ ...v, shortcuts: true }))
          }
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [durationMs, pb.timeMs, prefs, project, save, closeProject, setPrefs, clips, selectedClip, currentClip, clipboard, sourceDurationMs, setClips, zooms, selectedZoom, zoomClipboard, defaultZoomLevel, setZooms, layouts, selectedLayout, layoutClipboard, hasCamera, setLayouts, addLayout, moveLayoutCamera, masks, selectedMask, maskClipboard, setMasks, addMask, focusMask, voiceOvers, selectedVoiceOver, setVoiceOvers, openRecorder, shortcuts, setShortcutConfig, generateTranscript, exportTranscript, timelineMode, setTimelineMode]
  )

  useEffect(() => window.recscene.onEditorAction(run), [run])

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (overlay) return
      const target = e.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return
      // Spec 289: in the transcript editor, ⌫ cuts the selected words from the video and ⌘⌫ from the transcript only.
      if (transcriptEditing && wordSelection && project.transcript && (e.key === 'Backspace' || e.key === 'Delete')) {
        e.preventDefault()
        if (e.metaKey) {
          edit({ ...project, transcript: { ...project.transcript, words: setWordsHidden(project.transcript.words, wordSelection[0], wordSelection[1], true) } })
          return notify('Transcript words hidden')
        }
        const r = wordsRange(selectedWords)
        if (r) {
          setClips(cutRanges(clips, [r]))
          notify('Transcript tokens deleted')
        }
        return
      }
      if (selectedMask && !e.metaKey && !e.altKey && !e.ctrlKey && e.key.startsWith('Arrow')) {
        const step = e.shiftKey ? 10 : 1
        const d: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }
        const v = d[e.key]
        if (v) {
          e.preventDefault()
          setMasks(updateMask(masks, selectedMask.id, { region: nudgeRegion(selectedMask.region, v[0], v[1], project.recording.screen) }))
          return
        }
      }
      if (selectedLayout && !e.metaKey && !e.altKey && !e.ctrlKey && !e.shiftKey) {
        const arrows: Record<string, string> = { ArrowUp: 'moveLayoutCameraUp', ArrowDown: 'moveLayoutCameraDown', ArrowLeft: 'moveLayoutCameraLeft', ArrowRight: 'moveLayoutCameraRight', '1': 'setLayoutModeDefault', '2': 'setLayoutModeFullscreen', '3': 'setLayoutModeHide' }
        const id = arrows[e.key]
        if (id) {
          e.preventDefault()
          run(id)
          return
        }
      }
      if (selectedZoom && !e.metaKey && !e.altKey && !e.ctrlKey && /^[0-9]$/.test(e.key)) {
        const presets = [defaultZoomLevel, 1, 1.2, 1.4, 1.6, 1.8, 2, 2.2, 2.4, 2.6]
        const level = presets[Number(e.key)]
        if (level !== undefined) {
          e.preventDefault()
          setZooms(updateZoom(zooms, selectedZoom.id, { zoom: level }))
          if (e.key !== '0') setDefaultLevel(level)
          return
        }
      }
      const action = actionForKey(e, withOverrides(ACTIONS, prefs.shortcutOverrides))
      if (!action) return
      e.preventDefault()
      run(action.id)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run, overlay, selectedZoom, zooms, defaultZoomLevel])

  const shownTime = preview ?? pb.timeMs
  const aspect = aspectLabel(project.config.defaultOutputAspectRatio, project.recording.screen)
  const panelDef = PANELS.find((p) => p.id === panel)
  // The rail lights the section of the selected item (Main board: Zooms while a zoom is selected).
  const activeRail = selectedZoom ? 'zooms' : selectedClip ? 'clips' : selectedMask ? 'overlays' : selectedLayout ? 'camera' : selectedVoiceOver ? 'audio' : (AREA_OF[panel] ?? panel)
  const hiddenShortcutCount = Object.keys(project.config.hiddenShortcuts ?? {}).length
  // Enhance board: the original audio sits at DUCK_GAIN while a voice-over plays.
  const duck = project.config.duckUnderVoiceOver && voiceOverPlayingAt(voiceOvers, clips, pb.timeMs) ? DUCK_GAIN : 1
  const panelSubtitle = panel === 'enhance' ? enhanceSummary(lookById(project.config.lut).name, project.config.clarity) : panel === 'cursor' ? 'whole project' : panel === 'camera' ? (hasCamera ? 'default layout' : 'no camera recorded') : panel === 'overlays' ? (overlayTab === 'shortcuts' ? `${project.recording.keys.length} pressed${hiddenShortcutCount ? ` · ${hiddenShortcutCount} hidden` : ''}` : `${masks.length} mask${masks.length === 1 ? '' : 's'}`) : panel === 'captions' && project.transcript ? (project.transcript.words.length ? `${languageName(project.transcript.language)} · ${cues.length} cues` : 'no speech found') : null
  // The stage badge (Main board): what the inspector is editing, in one line over the preview.
  const badge: { color: string; text: string } | null = selectedZoom
    ? { color: 'var(--zoom)', text: `Zoom ${selectedZoomIndex + 1} · ${isAutoType(selectedZoom.type) ? 'Auto' : 'Manual'} · ${Math.round(selectedZoom.zoom * 100)}%${isLoupe(selectedZoom) ? ' · Loupe' : ''}` }
    : selectedLayout
      ? { color: 'var(--layout)', text: `Layout ${selectedLayoutIndex + 1} · ${LAYOUT_NAMES[selectedLayout.type]}` }
      : selectedMask
        ? { color: 'var(--mask)', text: `Mask ${selectedMaskIndex + 1} · ${maskLabel(selectedMask)}` }
        : selectedClip
          ? { color: 'var(--clip)', text: `Clip ${selectedIndex + 1} · ${speedLabel(selectedClip.speed)}` }
          : panel === 'camera'
            ? { color: 'var(--layout)', text: `Default layout · ${LAYOUT_NAMES[project.config.defaultLayout.type]}` }
            : panel === 'background'
              ? { color: 'var(--text3)', text: `${project.config.backgroundType === 'image' ? 'Image' : project.config.backgroundType === 'color' ? 'Colour' : project.config.backgroundType === 'gradient' ? 'Gradient' : project.config.backgroundType === 'system' ? 'macOS wallpaper' : 'Wallpaper'} · padding ${project.config.backgroundPaddingRatio}% · corners ${project.config.windowBorderRadius} px` }
              : null
  const savedLabel = saved.toast ?? (saved.dirty ? 'unsaved changes' : saved.at ? `saved ${agoLabel(saved.at)}` : 'not saved yet')
  const sidebar = showsSidebar(layout)
  const timeline = showsTimeline(layout)
  const overlaySeg = (
    <div className="panel-body panel-body--tabs">
      <div className="seg" role="group" aria-label="Overlay kind">
        <button type="button" aria-pressed={overlayTab === 'masks'} onClick={() => setOverlayTab('masks')}>Masks</button>
        <button type="button" aria-pressed={overlayTab === 'shortcuts'} onClick={() => { setOverlayTab('shortcuts'); if (project.recording.keys.length > 0) setVisible((v) => ({ ...v, shortcuts: true })) }}>Keystrokes</button>
      </div>
    </div>
  )
  const restoreCard = (card: SceneCard): void => { if (card.restoreEdge) setClips(removeTrim(clips, card.clipId, card.restoreEdge, sourceDurationMs)) }

  return (
    <div className={`app app--${layout}${panel === 'masks' || selectedMask ? ' app--masks' : ''}`}>
      <header className="titlebar">
        <button type="button" className="btn btn--ghost titlebar__back" title="Projects ⌘⇧W" aria-label="Back to projects" onClick={() => run('closeProject')}><Icon name="back" size={16} /></button>
        <span className="titlebar__name">{project.name}</span>
        <span className="titlebar__project">· {savedLabel}</span>
        <div className="titlebar__verbs" role="group" aria-label="Mode">
          <div className="seg seg--verbs">
            <button type="button" aria-pressed={false} title="New recording ⇧⌘R" onClick={() => void window.recscene.openPicker()}>Record</button>
            <button type="button" aria-pressed title="The editor">Make</button>
            <button type="button" aria-pressed={false} title="Export ⌘E" onClick={() => run('export')}>Share</button>
          </div>
        </div>
        {snowSeason && <button type="button" className={`btn btn--ghost titlebar__snow${snowOn ? ' btn--on' : ''}`} aria-pressed={snowOn} title="Jingle all the way" aria-label="Seasonal snow" onClick={() => { setSnowOn(!snowOn); void window.recscene.prefs.set({ enableSnow: !snowOn }) }}>❄</button>}
        <button type="button" className="btn btn--ghost" title="The Director: every command by name ⌘K" onClick={() => run('commandMenu')}>Director <kbd>⌘K</kbd></button>
        <button type="button" className="btn btn--accent" title="Export ⌘E" onClick={() => run('export')}>Export <kbd>⌘E</kbd></button>
      </header>

      {sidebar && (
        <nav className="rail" aria-label="Editor panels">
          {PANELS.map((p) => (
            <button key={p.id} type="button" className={`rail__item${activeRail === p.id ? ' rail__item--on' : ''}`} aria-pressed={activeRail === p.id} title={`${p.label}${p.key ? ` ${p.key}` : ''}`} onClick={() => { setPanel(p.id); run('closeSidebarItem') }}><Icon name={p.id} /><span>{p.label}</span></button>
          ))}
        </nav>
      )}

      <main className="stage">
        <div className="stage__tools">
          <div className="menu-anchor">
            <button type="button" className="btn btn--ghost" aria-haspopup="listbox" aria-expanded={aspectOpen} title="Output aspect ratio" onClick={() => setAspectOpen((o) => !o)}><Icon name="aspect" size={15} />{aspect} <span className="muted">▾</span></button>
            {aspectOpen && (
              <div role="listbox" className="menu">
                {ASPECT_OPTIONS.map((o) => (
                  <button key={o.label} type="button" role="option" aria-selected={o.value === project.config.defaultOutputAspectRatio} className="menu__item" title={o.tip} onClick={() => { edit({ ...project, config: { ...project.config, defaultOutputAspectRatio: o.value } }); setAspectOpen(false) }}>
                    {o.label}
                  </button>
                ))}
              </div>
            )}
          </div>
          <button type="button" className={`btn btn--ghost${cropping ? ' btn--on' : ''}`} aria-pressed={cropping} title="Crop the recording (specs 100–101)" onClick={() => run('crop')}><Icon name="crop" size={15} />Crop <kbd>C</kbd></button>
          <button type="button" className={`btn btn--ghost${presetsOpen ? ' btn--on' : ''}`} title="Presets (specs 224–231)" onClick={() => setPresetsOpen(true)}><Icon name="presets" size={15} />Presets</button>
        </div>
        {badge && !cropping && <div className="stage__badge" aria-hidden="true"><span className="tl__dot" style={{ background: badge.color }} />{badge.text}</div>}
        {videoDebug && <pre className="stage__debug" aria-label="Video debug">{`source ${formatTransport(sourceMs)}  output ${formatTransport(pb.timeMs)}  frame ${Math.floor((pb.timeMs / 1000) * 60)} @60\nrate ${pb.speed}×  zoom ${(zoomAt(zooms, sourceMs)?.zoom ?? 1).toFixed(2)}×  quality ${prefs.playbackQualityMode}  preview ${prefs.playbackPreviewMaxHeight}p`}</pre>}
        {notice && (
          <p className="notice stage__notice" role="alert">
            {notice} <button type="button" className="btn btn--ghost" onClick={onDismissNotice}>Dismiss</button>
          </p>
        )}
        <Toasts
          toast={toast}
          onToastDone={clearToast}
          summary={summary}
          onSummaryClose={() => setSummary(null)}
          onSummaryAction={(id) => {
            if (id === 'review') { setTimelineMode('story'); setPanel('zooms'); run('closeSidebarItem') }
            else if (id === 'undoAll') { edit(withoutAutomaticChanges(project)); setSummary(null); notify('Automatic changes removed', { label: 'Redo', run: () => run('redo') }) }
            else if (id === 'undo') { run('undo'); setSummary(null) }
            else if (id === 'saveRecipe') {
              const plan = lastPlan.current
              if (!plan) return
              const name = window.prompt('Name this recipe', plan.request.slice(0, 40) || 'Treatment')
              if (!name) return
              const recipe = recipeFrom(name, plan.request, plan.steps, sourceDurationMs)
              void window.recscene.director.saveRecipe(recipe).then(() => window.recscene.director.recipes()).then((list) => { setRecipes(list); notify(`Recipe saved · ${recipe.name}`) }).catch((e: unknown) => notify(e instanceof Error ? e.message : String(e)))
            }
          }}
        />
        <Stage
          faces={wantFaces ? faces : []}
              lut={activeLut}
              matteUrl={matteUrl}
              ref={stage}
          project={shownProject}
          cursor={opened.cursor}
          cursorTypes={opened.cursorTypes}
          previewQuality={prefs.playbackQualityMode}
          motionBlur={prefs.previewMotionBlur}
          reelMode={prefs.reelPreviewMode}
          silenceGaps={silenceGaps}
          voiceOvers={voiceOvers}
          clips={clips}
          voiceUrl={voiceUrl}
          transportSpeed={pb.speed}
          sourceDurationMs={sourceDurationMs}
          clipState={{ hidden: !!currentClip?.hideCursor, smooth: !currentClip?.disableSmoothMouseMovement }}
          clickSoundUrl={(kind) => (project.config.clickSoundEffect ? opened.media.assets + `/sounds/clicks/${project.config.clickSoundEffect}/${kind}.wav` : null)}
          backgroundImageUrl={backgroundImage ? backgroundImageUrl : null}
          assetsUrl={opened.media.assets}
          screenUrl={opened.media.screen}
          micUrl={opened.media.mic}
          deviceAudioUrl={opened.media.deviceAudio}
          cameraUrl={opened.media.camera}
          selectedMaskId={selectedMaskId}
          onMaskRegionPreview={(id, region) => setDraftMasks(updateMask(masks, id, { region }))}
          onMaskRegionCommit={(id, region) => { setDraftMasks(null); setMasks(updateMask(project.masks, id, { region })) }}
          onSelectMask={selectMask}
          sourceMs={sourceMs}
          playing={pb.playing && preview === null && !cropping}
          rate={pb.speed * (currentClip?.speed ?? 1)}
          audio={{ mic: (currentClip ? micGain(currentClip, project.config) : 0) * duck, system: (currentClip ? systemGain(currentClip, project.config) : 0) * duck, device: (currentClip ? deviceGain(currentClip, project.config) : 0) * duck, music: musicGain(project.config), master: masterGain(project.config) }}
          micMode={project.config.microphoneMode}
          musicUrl={musicUrl}
          outputMs={preview ?? pb.timeMs}
          previewMaxHeight={prefs.playbackPreviewMaxHeight}
          onDuration={(ms) => {
            if (ms > 0 && Math.abs(ms - sourceDurationMs) > 50) {
              setSourceDurationMs(ms)
              setView(initialView(ms))
              const only = project.clips[0]
              if (project.clips.length === 1 && only && only.sourceStartMs === 0 && Math.abs(only.sourceEndMs - sourceDurationMs) < 50) setHistory(createHistory({ ...project, clips: [{ ...only, sourceEndMs: ms }] }))
            }
          }}
          onBox={setRecBox}
        >
          {cropping && (
            <CropTool
              recording={project.recording.screen}
              initial={project.config.recordingCrop}
              box={{ x: recBox.x - 16, y: recBox.y - 16, width: recBox.width, height: recBox.height }}
              onConfirm={(fractions) => { edit({ ...project, config: { ...project.config, recordingCrop: fractions } }); setCropping(false) }}
              onCancel={() => setCropping(false)}
            />
          )}
        </Stage>
        <div className="transport">
          <span className="transport__time">{formatTransport(shownTime)}</span>
          <span className="transport__total">/ {formatTransport(durationMs)}</span>
          <span className="transport__spacer" />
          <button type="button" className="transport__btn" aria-label="Go to first frame (⌘←)" onClick={() => run('goToFirstFrame')}>⏮</button>
          <button type="button" className="transport__play" aria-label={pb.playing ? 'Pause (Space)' : 'Play (Space)'} onClick={() => run('togglePlay')}>{pb.playing ? '❚❚' : '▶'}</button>
          <button type="button" className="transport__btn" aria-label="Go to last frame (⌘→)" onClick={() => run('goToLastFrame')}>⏭</button>
          <span className="transport__spacer" />
          <span className="transport__hint">J K L transport · ⌘K command menu · ⌘/ shortcuts</span>
          <div className="menu-anchor">
            <button type="button" className="btn btn--ghost" aria-haspopup="listbox" aria-expanded={speedOpen} title="Playback speed · L faster, J backward, K reset" onClick={() => setSpeedOpen((o) => !o)}>{speedLabel(pb.speed)}</button>
            {speedOpen && (
              <div role="listbox" className="menu menu--up">
                {SPEED_CHOICES.map((s) => (
                  <button key={s} type="button" role="option" aria-selected={Math.abs(pb.speed) === s} className="menu__item" onClick={() => { setPb((p) => setSpeed(p, p.speed < 0 ? -s : s)); setSpeedOpen(false) }}>{s}×</button>
                ))}
              </div>
            )}
          </div>
          <button type="button" className={`btn btn--ghost${prefs.playbackLoop ? ' btn--on' : ''}`} aria-pressed={prefs.playbackLoop} title="Loop playback" aria-label="Loop playback" onClick={() => run('toggleLoop')}><Icon name="loop" size={16} /></button>
          <select className="input" aria-label="Preview size" value={prefs.playbackPreviewMaxHeight} onChange={(e) => setPrefs({ playbackPreviewMaxHeight: Number(e.target.value) as 480 })}>
            {[480, 720, 1080, 1440, 2160].map((h) => <option key={h} value={h}>{h}p</option>)}
          </select>
          <button type="button" className="btn btn--ghost" title="Show command menu… ⌘K" onClick={() => run('commandMenu')}>⌘K</button>
        </div>
      </main>

      {sidebar && (
        <aside className="inspector" aria-label="Inspector">
          {selectedVoiceOver ? (
            <>
              <div className="inspector__head"><span className="tl__dot" style={{ background: 'var(--voice)' }} /><h2>Voiceover</h2><span className="muted">{selectedVoiceOverIndex + 1} of {voiceOvers.length}</span><span className="tl__spacer" /><button type="button" className="inspector__close" aria-label="Close" title="Close ⎋" onClick={() => setSelectedVoiceOverId(null)}><Icon name="close" size={14} /></button></div>
              <VoiceOverPanel
                list={voiceOvers}
                voiceOver={selectedVoiceOver}
                index={selectedVoiceOverIndex}
                onChange={(patch) => setVoiceOvers(updateVoiceOver(voiceOvers, selectedVoiceOver.id, patch))}
                onApplyVolumeToAll={() => { setVoiceOvers(applyVoiceVolumeToAll(voiceOvers, selectedVoiceOver.volume)); notify('Volume applied to all voiceovers') }}
                onRemove={() => { setSelectedVoiceOverId(null); setVoiceOvers(removeVoiceOver(voiceOvers, selectedVoiceOver.id)) }}
                onRegenerate={(text) => generateAiVoiceOver(text, selectedVoiceOver.ai?.voiceId ?? 'nova', selectedVoiceOver)}
                regenerating={aiGenerating}
              />
            </>
          ) : selectedMask ? (
            <>
              <div className="inspector__head"><span className="tl__dot" style={{ background: 'var(--mask)' }} /><h2>Mask</h2><span className="muted">{selectedMaskIndex + 1} of {masks.length}</span><span className="tl__spacer" /><button type="button" className="inspector__close" aria-label="Close" title="Close ⎋" onClick={() => setSelectedMaskId(null)}><Icon name="close" size={14} /></button></div>
              <MaskPanel
                masks={masks}
                mask={selectedMask}
                index={selectedMaskIndex}
                recording={project.recording.screen}
                offRange={maskAt(masks, sourceMs)?.id !== selectedMask.id}
                hasClipboard={maskClipboard !== null}
                detectShift={detectShift}
                onDetectShift={(on) => { setDetectShift(on); void window.recscene.prefs.set({ detectMaskedContentShift: on }) }}
                shifts={maskShifts[selectedMask.id] ?? []}
                onJump={(ms) => { const o = sourceToOutput(clips, ms); if (o !== null) setPb((p) => seek(p, o, durationMs)) }}
                onMask={(patch) => setMasks(updateMask(masks, selectedMask.id, patch))}
                onAction={run}
              />
            </>
          ) : selectedLayout ? (
            <>
              <div className="inspector__head"><span className="tl__dot" style={{ background: 'var(--layout)' }} /><h2>Camera layout</h2><span className="muted">{selectedLayoutIndex + 1} of {layouts.length}</span><span className="tl__spacer" /><button type="button" className="inspector__close" aria-label="Close" title="Close ⎋" onClick={() => setSelectedLayoutId(null)}><Icon name="close" size={14} /></button></div>
              <LayoutPanel
                config={project.config}
                layouts={layouts}
                layout={selectedLayout}
                index={selectedLayoutIndex}
                notPlaying={layoutAt(layouts, sourceMs)?.id !== selectedLayout.id}
                onLayouts={setLayouts}
                onAction={run}
              />
            </>
          ) : selectedZoom ? (
            <>
              <div className="inspector__head"><span className="tl__dot" style={{ background: 'var(--zoom)' }} /><h2>Zoom</h2><span className="muted">{selectedZoomIndex + 1} of {zooms.length} · {formatTransport(selectedZoom.startMs).slice(0, -1)} – {formatTransport(selectedZoom.endMs).slice(0, -1)}</span><span className="tl__spacer" /><button type="button" className="inspector__close" aria-label="Close" title="Close ⎋" onClick={() => setSelectedZoomId(null)}><Icon name="close" size={14} /></button></div>
              <ZoomPanel
                project={project}
                zooms={zooms}
                zoom={selectedZoom}
                index={selectedZoomIndex}
                cursor={opened.cursor}
                screenUrl={opened.media.screen}
                defaultZoomLevel={defaultZoomLevel}
                onZooms={setZooms}
                onConfig={(config) => edit({ ...project, config })}
                onDefaultLevel={setDefaultLevel}
                onDefaultStyle={setZoomStyle}
                onAction={run}
              />
            </>
          ) : selectedClip ? (
            <>
              <div className="inspector__head"><span className="tl__dot" style={{ background: 'var(--clip)' }} /><h2>Clip</h2><span className="muted">{selectedIndex + 1} of {clips.length}</span><span className="tl__spacer" /><button type="button" className="inspector__close" aria-label="Close" title="Close ⎋" onClick={() => setSelectedClipId(null)}><Icon name="close" size={14} /></button></div>
              <ClipPanel
                clips={clips}
                clip={selectedClip}
                index={selectedIndex}
                sourceDurationMs={sourceDurationMs}
                hasMic={!!opened.media.mic}
                hasSystemAudio={project.recording.systemAudio !== false}
                hasDeviceAudio={!!opened.media.deviceAudio}
                typing={typing}
                typingSpeed={prefs.typingPreferredSpeed}
                onTypingSpeed={(speed) => setPrefs({ typingPreferredSpeed: speed })}
                clipboard={clipboard}
                onClips={setClips}
                onAction={run}
                onApplyTyping={applyTyping}
                onIgnoreTyping={ignoreTyping}
                onCrop={() => run('crop')}
                onCropAspect={(ratio) => edit({ ...project, config: { ...project.config, recordingCrop: cropToFractions(applyCropAspect(cropFromFractions(project.config.recordingCrop, project.recording.screen), ratio, project.recording.screen), project.recording.screen) } })}
              />
            </>
          ) : (
            <>
          <div className="inspector__head"><span className="tl__dot" style={{ background: panelDef?.color ?? 'var(--text3)' }} /><h2>{panelDef?.label ?? 'Panel'}</h2>{panelSubtitle && <span className="muted">{panelSubtitle}</span>}</div>
          {panel === 'zooms' || panel === 'clips' || (panel === 'overlays' && overlayTab === 'masks') ? (
            <>
            {panel === 'overlays' && overlaySeg}
            <ItemsPanel
              kind={panel === 'overlays' ? 'masks' : panel}
              zooms={zooms}
              clips={clips}
              masks={masks}
              timeMs={pb.timeMs}
              onSelectZoom={(id) => { setSelectedZoomId(id); setSelectedClipId(null); setSelectedLayoutId(null); setSelectedMaskId(null) }}
              onSelectClip={(id) => { setSelectedClipId(id); setSelectedZoomId(null) }}
              onSelectMask={selectMask}
              onAdd={() => run(panel === 'zooms' ? 'addZoom' : 'addSensitiveDataMask')}
            />
            {panel === 'zooms' && (
              <Disclosure id="zooms-motion" label="Motion between zooms" flat>
                <AnimationPanel
                  config={project.config}
                  motionBlur={prefs.previewMotionBlur}
                  onConfig={(patch) => edit({ ...project, config: { ...project.config, ...patch } })}
                  onMotionBlur={(on) => setPrefs({ previewMotionBlur: on })}
                />
              </Disclosure>
            )}
            </>
          ) : panel === 'enhance' ? (
            <EnhancePanel
              config={project.config}
              hasCamera={hasCamera}
              hasMic={!!opened.media.mic}
              loupeZooms={zooms.filter(isLoupe).length}
              fillers={project.transcript ? { count: fillerRangesAt(project.transcript.words, clips, project.config.fillerLevel).length, pauses: longPauses(project.transcript.words, clips).length, language: languageName(project.transcript.language) } : null}
              voiceOverCount={voiceOvers.length}
              onConfig={(patch) => edit({ ...project, config: { ...project.config, ...patch } })}
              onHighlight={sourceDurationMs > 5000 ? highlightTo : null}
              outputMs={durationMs}
              onRemoveAll={() => {
                if (!project.transcript) return
                const ranges = fillerRangesAt(project.transcript.words, clips, project.config.fillerLevel)
                const pauses = longPauses(project.transcript.words, clips)
                const cut = cutRanges(clips, ranges)
                setClips([...longPauses(project.transcript.words, cut)].sort((a, b) => b.startMs - a.startMs).reduce((c, p) => tightenPause(c, p), cut))
                summarise(`Removed ${ranges.length} filler${ranges.length === 1 ? '' : 's'} and tightened ${pauses.length} pause${pauses.length === 1 ? '' : 's'}.`)
              }}
              onAction={run}
              onImportLut={importLut}
              onLutStudio={() => setLutStudioOpen(true)}
              voKind={voKind}
              onVoKind={setVoKind}
              aiKeySet={aiKeySet}
              aiGenerating={aiGenerating}
              onGenerateAi={(text, voiceId) => generateAiVoiceOver(text, voiceId)}
              onOpenSettings={() => void window.recscene.settings.open('advanced')}
            />
          ) : panel === 'background' ? (
            <BackgroundPanel
              project={project}
              assetsUrl={opened.media.assets}
              backgroundImageUrl={backgroundImage ? backgroundImageUrl : null}
              onConfig={(patch) => edit({ ...project, config: { ...project.config, ...patch } })}
              onPickImage={() => void window.recscene.project.pickBackgroundImage().then((r) => { if (r) { setBackgroundImageUrl(r.url); edit({ ...project, config: { ...project.config, backgroundType: 'image', backgroundImage: r.file } }) } })}
              onDropImage={importBackground}
              onPasteImage={importBackground}
            />
          ) : panel === 'camera' ? (
            <CameraPanel
              config={project.config}
              hasCamera={hasCamera}
              hasMic={!!opened.media.mic}
              speechState={speechState}
              micMuted={project.config.muteMicrophone}
              layouts={layouts}
              customPlaying={!!layoutAt(layouts, sourceMs) && !layoutAt(layouts, sourceMs)?.isDisabled}
              onConfig={(patch) => edit({ ...project, config: { ...project.config, ...patch } })}
              onAction={run}
                onImportLut={importLut}
                onLutStudio={() => setLutStudioOpen(true)}
                matteState={matteState}
                matteError={matteError}
            />
          ) : panel === 'captions' && transcriptEditing && project.transcript ? (
            <TranscriptEditor
              transcript={project.transcript}
              clips={clips}
              showDeleted={showDeleted}
              selection={wordSelection}
              onSelect={setWordSelection}
              onCutVideo={() => { const r = wordsRange(selectedWords); if (r) { setClips(cutRanges(clips, [r])); notify('Transcript tokens deleted') } }}
              onCutTranscript={() => { if (wordSelection && project.transcript) { edit({ ...project, transcript: { ...project.transcript, words: setWordsHidden(project.transcript.words, wordSelection[0], wordSelection[1], true) } }); notify('Transcript words hidden') } }}
              onRestore={() => {
                if (!wordSelection || !project.transcript) return
                const r = wordsRange(selectedWords)
                // Bring the range back into the video (undo the cut by extending the surrounding clips) and unhide the words.
                const words = setWordsHidden(project.transcript.words, wordSelection[0], wordSelection[1], false)
                let next = clips
                if (r) {
                  const sortedClips = [...clips].sort((a, b) => a.sourceStartMs - b.sourceStartMs)
                  next = sortedClips.map((c, i) => {
                    const prev = sortedClips[i - 1]
                    const after = sortedClips[i + 1]
                    let { sourceStartMs, sourceEndMs } = c
                    if (prev && prev.sourceEndMs <= r.startMs && c.sourceStartMs >= r.startMs && c.sourceStartMs <= r.endMs) sourceStartMs = prev.sourceEndMs
                    if (after && after.sourceStartMs >= r.endMs && c.sourceEndMs <= r.endMs && c.sourceEndMs >= r.startMs) sourceEndMs = after.sourceStartMs
                    return { ...c, sourceStartMs, sourceEndMs }
                  })
                  // Contiguous pieces with the same settings become one clip again.
                  next = next.reduce<Clip[]>((acc, c) => {
                    const prev = acc[acc.length - 1]
                    if (prev && prev.sourceEndMs === c.sourceStartMs && prev.speed === c.speed && prev.volume === c.volume && prev.hideCursor === c.hideCursor) acc[acc.length - 1] = { ...prev, sourceEndMs: c.sourceEndMs }
                    else acc.push(c)
                    return acc
                  }, [])
                }
                edit({ ...project, clips: next, transcript: { ...project.transcript, words } })
                notify('Transcript tokens restored')
              }}
              onPlay={() => { const r = wordsRange(selectedWords, 0); const o = r ? sourceToOutput(clips, r.startMs) : null; if (o !== null) setPb((p) => ({ ...seek(p, o, durationMs), playing: true })) }}
              onEditWord={(i, text) => { if (project.transcript) { edit({ ...project, transcript: { ...project.transcript, words: replaceWordText(project.transcript.words, i, text) } }); notify('Transcript word corrected') } }}
              onToggleDeleted={() => setShowDeleted((v) => !v)}
              onRemoveFillers={() => run('removeFillerWords')}
              onTightenPauses={() => run('tightenPauses')}
              onClose={() => { setTranscriptEditing(false); setWordSelection(null) }}
            />
          ) : panel === 'captions' ? (
            <CaptionsPanel
              config={project.config}
              transcript={project.transcript}
              cueCount={cues.length}
              hasMic={!!opened.media.mic}
              micSilent={micSilent}
              generating={generating}
              progress={transcriptProgress}
              onConfig={(patch) => edit({ ...project, config: { ...project.config, ...patch } })}
              onAction={run}
              budgetText={project.config.captionBudget ? `on · every cue under ${WORD_BUDGET} words` : budgetLine(cues)}
            />
          ) : panel === 'audio' ? (
            <AudioPanel
              config={project.config}
              hasMic={!!opened.media.mic}
              hasDeviceAudio={!!opened.media.deviceAudio}
              voiceOverCount={voiceOvers.length}
              assetsUrl={opened.media.assets}
              libraryUrl={opened.media.library}
              projectUrl={(file) => window.recscene.project.mediaUrl(file)}
              onConfig={(patch) => edit({ ...project, config: { ...project.config, ...patch } })}
              onAction={run}
            />
          ) : panel === 'overlays' ? (
            <>
            {overlaySeg}
            <ShortcutsPanel
              config={project.config}
              events={shortcuts}
              hasKeys={project.recording.keys.length > 0}
              trackVisible={visible.shortcuts}
              onConfig={(patch) => edit({ ...project, config: { ...project.config, ...patch } })}
              onHide={(t, hidden) => setShortcutConfig(setHidden(project.config, t, hidden))}
              onHideLabel={(label, hidden) => setShortcutConfig(setHiddenForLabel(project.config, shortcuts, label, hidden))}
              onHideAll={(hidden) => setShortcutConfig(setAllHidden(project.config, shortcuts, hidden))}
              onKind={(kind, disabled) => setShortcutConfig(setKindDisabled(project.config, kind, disabled))}
              onSeek={(ms) => { const o = sourceToOutput(clips, ms); if (o !== null) setPb((p) => seek(p, o, durationMs)) }}
              onToggleTrack={() => setVisible((v) => ({ ...v, shortcuts: !v.shortcuts }))}
            />
            </>
          ) : panel === 'cursor' ? (
            <CursorPanel
              config={project.config}
              hasCursor={opened.cursor.length > 0}
              clipHidden={!!currentClip?.hideCursor}
              onConfig={(patch) => edit({ ...project, config: { ...project.config, ...patch } })}
              onPreviewSound={() => {
                const url = project.config.clickSoundEffect ? opened.media.assets + `/sounds/clicks/${project.config.clickSoundEffect}/click.wav` : null
                if (!url) return
                const a = new Audio(url)
                a.volume = project.config.clickSoundEffectVolume
                void a.play().catch(() => undefined)
              }}
            />
          ) : null}
            </>
          )}
        </aside>
      )}

      {timeline && (
        <Timeline
          onAction={run}
          project={shownProject}
          clips={clips}
          typing={typing}
          maskShifts={maskShifts}
          splitMode={splitMode}
          onSplitMode={setSplitMode}
          onSplitAt={(outputMs, target) => {
            const ms = outputToSource(clips, outputMs)
            const r = target === 'zoom' ? splitZoom(zooms, ms) : target === 'layout' ? splitLayout(layouts, ms) : target === 'mask' ? splitMask(masks, ms) : splitClip(clips, ms)
            if (r.error) return notify(CUT_TOO_SHORT)
            if ('zooms' in r) setZooms(r.zooms)
            else if ('layouts' in r) setLayouts(r.layouts)
            else if ('masks' in r) setMasks(r.masks)
            else setClips(r.clips)
          }}
          sourceDurationMs={sourceDurationMs}
          markers={opened.markers}
          durationMs={durationMs}
          timeMs={pb.timeMs}
          view={view}
          setView={setView}
          visible={visible}
          toggleTrack={toggleTrack}
          onSeek={(ms) => setPb((p) => seek(p, ms, durationMs))}
          onPreview={setPreview}
          selectedClipId={selectedClipId}
          onSelectClip={(id) => { setSelectedClipId(id); if (id) setSelectedZoomId(null) }}
          onTrimPreview={setDraftClips}
          onTrimCommit={(next) => { setDraftClips(null); setClips(next) }}
          onRemoveTrim={(id, edge) => setClips(removeTrim(clips, id, edge, sourceDurationMs))}
          onJoin={(rightId) => setClips(joinClips(clips, rightId))}
          selectedZoomId={selectedZoomId}
          onSelectZoom={(id) => { setSelectedZoomId(id); if (id) { setSelectedClipId(null); setSelectedLayoutId(null); setSelectedMaskId(null) } }}
          onAddZoomAt={(ms) => addZoom(ms)}
          onZoomPreview={setDraftZooms}
          onZoomCommit={() => { const next = draftZooms; setDraftZooms(null); if (next) setZooms(next) }}
          hasCamera={hasCamera}
          selectedLayoutId={selectedLayoutId}
          onSelectLayout={(id) => { setSelectedLayoutId(id); if (id) { setSelectedZoomId(null); setSelectedClipId(null); setSelectedMaskId(null) } }}
          onAddLayoutAt={(ms) => addLayout(ms)}
          onLayoutPreview={setDraftLayouts}
          onLayoutCommit={() => { const next = draftLayouts; setDraftLayouts(null); if (next) setLayouts(next) }}
          selectedMaskId={selectedMaskId}
          onSelectMask={selectMask}
          onAddMaskAt={(ms) => addMask(ms)}
          onMaskPreview={setDraftMasks}
          onMaskCommit={() => { const next = draftMasks; setDraftMasks(null); if (next) setMasks(next) }}
          onHideShortcut={(t, hidden) => setShortcutConfig(setHidden(project.config, t, hidden))}
          onHideShortcutLabel={(label, hidden) => setShortcutConfig(setHiddenForLabel(project.config, shortcuts, label, hidden))}
          onHideAllShortcuts={(hidden) => setShortcutConfig(setAllHidden(project.config, shortcuts, hidden))}
          onSeekSource={(ms) => { const o = sourceToOutput(clips, ms); if (o !== null) setPb((p) => seek(p, o, durationMs)) }}
          selectedVoiceOverId={selectedVoiceOverId}
          onSelectVoiceOver={selectVoiceOver}
          onAddVoiceOverAt={openRecorder}
          onVoiceOverPreview={setDraftVoiceOvers}
          onVoiceOverCommit={() => { const next = draftVoiceOvers; setDraftVoiceOvers(null); if (next) setVoiceOvers(next) }}
          onRemoveVoiceOver={(id) => { if (selectedVoiceOverId === id) setSelectedVoiceOverId(null); setVoiceOvers(removeVoiceOver(voiceOvers, id)) }}
          onRemoveAllVoiceOvers={() => run('removeAllVoiceovers')}
          micUrl={opened.media.mic}
          showWaveform={!prefs.hideAudioWaveform}
          smoothWaveform={prefs.enableSmoothWaveform}
          alwaysShowScrollbar={prefs.alwaysShowTimelineScrollbar}
          audioScrubber={prefs.playbackAudioScrubber}
          onToggleAudioScrubber={() => run('toggleAudioScrubber')}
          mode={timelineMode}
          onMode={setTimelineMode}
          cards={cards}
          screenUrl={opened.media.screen}
          onRestoreCard={restoreCard}
          posterMs={posterOutputMs(project, clips)}
        />
      )}

      {recorder && (
        <VoiceoverRecorder
          startSourceMs={recorder.sourceMs}
          startOutputMs={recorder.outputMs}
          limitSourceMs={recorder.limitMs}
          sourceMs={sourceMs}
          outputMs={pb.timeMs}
          playing={pb.playing}
          preferredMicId={prefs.voiceoverPreferredMicrophoneId}
          onPreferredMic={(id) => setPrefs({ voiceoverPreferredMicrophoneId: id || null })}
          onPlay={() => setPb((p) => ({ ...p, timeMs: recorder.outputMs, playing: true, speed: 1 / recorder.clipSpeed, loop: false }))}
          onPause={() => setPb((p) => ({ ...p, playing: false, speed: 1 }))}
          onSaved={(v) => {
            const r = addVoiceOver(project.voiceOvers, v)
            if (r.error) return notify(r.error)
            setVoiceOvers(r.list)
            setRecorder(null)
            selectVoiceOver(r.voiceOver?.id ?? null)
            notify(VOICEOVER_ADDED)
          }}
          onNotice={notify}
          onClose={() => setRecorder(null)}
        />
      )}
      {presetsOpen && (
        <PresetsPopover
          config={project.config}
          currentProjectDir={opened.projectDir}
          onApply={(p: Preset) => { edit({ ...project, config: applyPreset(project.config, p.config) }); notify('Preset used'); setPresetsOpen(false) }}
          onNotice={notify}
          onClose={() => setPresetsOpen(false)}
        />
      )}
      {overlay && <CommandMenu mode={overlay} actions={withOverrides(ACTIONS, prefs.shortcutOverrides)} director={{ scope: directorScope?.label ?? null, promise: directorPromise(director), ask: askDirector, describe: describeStep, formatTime: (ms) => formatTransport(ms).slice(0, -1), onApply: (steps) => applyDirector(steps, false), onEdit: (steps) => applyDirector(steps, true), onPreview: previewDirector, recipes, durationMs: sourceDurationMs }} onRun={(id) => { setOverlay(null); run(id) }} onClose={() => { setOverlay(null); setPreviewProject(null) }} />}
      {lutStudioOpen && <LutStudio onClose={() => setLutStudioOpen(false)} onCreate={(name, cube) => { void window.recscene.project.saveLut(name, cube).then((file) => { edit({ ...project, config: { ...project.config, lut: customLutId(file), lutIntensity: 1 } }); setLutStudioOpen(false); notify('Camera LUT preset created') }).catch((e: unknown) => notify(e instanceof Error ? e.message : String(e))) }} />}
      {snowSeason && snowOn && <Snow paused={exporting} />}
      {exporting && (
        <ExportDialog
          input={{ project, clips, sourceDurationMs, faces: wantFaces ? faces : [], lut: activeLut, matteUrl, screenUrl: opened.media.screen, micUrl: opened.media.mic, deviceAudioUrl: opened.media.deviceAudio, cameraUrl: opened.media.camera, musicUrl, backgroundImageUrl: backgroundImage ? backgroundImageUrl : null, assetsUrl: opened.media.assets, cursor: opened.cursor, cursorTypes: opened.cursorTypes, silenceGaps, voiceUrl, projectName: project.name }}
          durationMs={durationMs}
          aspect={aspect}
          counts={{ zooms: zooms.length, masks: masks.length, layouts: layouts.length }}
          thumbnail={() => drawPoster(project, opened.media.screen, opened.media.assets, backgroundImage ? backgroundImageUrl : null, posterSourceMs(project, clips), 270)}
          checksFor={(target, settings) => runChecks(project, checkContext(target, settings))}
          onFixCheck={(check) => {
            if (check.fix?.highlightMs) { setExporting(false); highlightTo(check.fix.highlightMs); return }
            if (check.fix?.action) { setExporting(false); run(check.fix.action); return }
            const next = applyCheckFix(check, project, checkContext('custom', { format: 'mp4' }))
            if (next) { edit(next); notify('Fixed: ' + check.text.split(' · ')[0]) }
          }}
          onClose={() => setExporting(false)}
          onNotice={notify}
        />
      )}
    </div>
  )
}



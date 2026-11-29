/**
 * Export (specs 233–237, 240–241): renders every output frame to a canvas with
 * the same layout the stage uses, encodes H.264 with WebCodecs into an MP4
 * (or frames into a GIF), mixes the audio offline, and streams the result to
 * the main process. Camera and cursor springs are stepped deterministically
 * at the output frame rate, so the export matches the preview.
 */
import { GIFEncoder, applyPalette, quantize } from 'gifenc'
import { Muxer, StreamTarget } from 'mp4-muxer'
import { Muxer as WebmMuxer, StreamTarget as WebmStreamTarget } from 'webm-muxer'
import { outputRatio } from '@core/editor/aspect'
import { screenLayout, withAlpha } from '@core/editor/background'
import { cameraAtRest, cameraStep, cameraViewport, cursorAt, targetViewport, type CursorSample } from '@core/editor/camera'
import { clipAtOutput, isAudioMuted, outputDurationMs, outputToSource, sourceToOutput, type Clip } from '@core/editor/clips'
import { activeClickEffects, cursorAtRest, cursorBlurPx, cursorHotspot, cursorRotation, cursorStep, cursorTarget, cursorTypeAt, isPressed, removeShakes, type CursorTypeChange } from '@core/editor/cursor'
import { drawSprite } from './cursorSprites'
import { frameByKey, layoutFrame } from '@core/editor/deviceFrames'
import { screenBlurPx } from '@core/editor/camera'
import { outputSize, videoBitrate, vp9Bitrate, type ExportProgress, type ExportSettings, type ExportTarget } from '@core/editor/exportSettings'
import { isLoupe, loupeGeometry, zoomAt, type ZoomRange } from '@core/editor/zooms'
import { drawLoupe } from './loupeDraw'
import { faceAt, followFace, trackedCrop, type FaceSample } from '@core/editor/faceTrack'
import { CLARITY_FILTER_ID, clarityStrength, DUCK_GAIN } from '@core/editor/enhance'
import { drawCutout } from './cutoutDraw'
import { ensureClarityFilter } from './cameraLooks'
import { playingOutputRanges } from '@core/editor/voiceovers'
import { applyLut, type Lut3D } from '@core/editor/lut'
import { cameraMotionAtRest, cameraMotionStep, cameraTimeMs, cutoutEdges, effectiveLayout, motionBox, placeCamera, type CameraMotion } from '@core/editor/cameraLayout'
import { applySilence, type TimeRange } from '@core/editor/speech'
import { hiddenOutputRanges, recordingHiddenAt, voiceOverSegments } from '@core/editor/voiceovers'
import { cameraFilter } from '@core/editor/looks'
import { ensureSharpenFilter } from './cameraLooks'
import { activeMask } from '@core/editor/masks'
import type { Project } from '@core/project'
import { drawMask } from './maskDraw'
import { keyWidth, labelAt, labelMetrics, shortcutEvents } from '@core/editor/shortcuts'
import { deviceGain, masterGain, micGain, musicGain, musicSegments, systemGain } from '@core/editor/audio'
import { buildCues, captionMetrics, CUE_DEFAULTS, cueAt, ONE_LINE, spokenIndex } from '@core/editor/captions'
import { buildMicChain, peakOf, toMono } from './micGraph'

export interface ExportInput {
  project: Project
  clips: Clip[]
  sourceDurationMs: number
  screenUrl: string
  micUrl?: string
  /** Spec 19: the iPhone or iPad's own audio of a device recording. */
  deviceAudioUrl?: string
  /** Spec 8: the webcam track, composited per the camera layouts (148–164). */
  cameraUrl?: string
  /** Face tracking: face samples for the webcam; empty when off. */
  faces?: FaceSample[]
  /** Spec 287: the project's custom .cube, applied exactly to the camera. */
  lut?: Lut3D | null
  /** Spec 285: the person matte movie for cutout layouts. */
  matteUrl?: string | null
  /** Specs 218–219: background music, looping from the start. */
  musicUrl?: string | null
  backgroundImageUrl: string | null
  assetsUrl: string
  cursor: CursorSample[]
  /** Specs 134–136. */
  cursorTypes: CursorTypeChange[]
  /** Spec 286: silences long enough to hide the camera, in source time. */
  silenceGaps: TimeRange[]
  /** Specs 221, 292: media url of a voice-over file inside the bundle. */
  voiceUrl: (file: string) => string
  projectName: string
}

export interface ExportResult {
  path: string
}

function loadImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const i = new Image()
    i.crossOrigin = 'anonymous'
    i.onload = () => resolve(i)
    i.onerror = () => resolve(null)
    i.src = url
  })
}

function seekTo(video: HTMLVideoElement, seconds: number): Promise<void> {
  return new Promise((resolve) => {
    if (Math.abs(video.currentTime - seconds) < 0.0005 && video.readyState >= 2) return resolve()
    const done = (): void => {
      video.removeEventListener('seeked', done)
      resolve()
    }
    video.addEventListener('seeked', done)
    video.currentTime = seconds
  })
}

/** 16-bit stereo WAV from an AudioBuffer. */
function toWav(buffer: AudioBuffer): ArrayBuffer {
  const channels = Math.min(2, buffer.numberOfChannels)
  const frames = buffer.length
  const bytes = 44 + frames * channels * 2
  const out = new ArrayBuffer(bytes)
  const v = new DataView(out)
  const str = (o: number, s: string): void => { for (let i = 0; i < s.length; i += 1) v.setUint8(o + i, s.charCodeAt(i)) }
  str(0, 'RIFF'); v.setUint32(4, bytes - 8, true); str(8, 'WAVE'); str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, channels, true)
  v.setUint32(24, buffer.sampleRate, true); v.setUint32(28, buffer.sampleRate * channels * 2, true); v.setUint16(32, channels * 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, frames * channels * 2, true)
  const data = Array.from({ length: channels }, (_, c) => buffer.getChannelData(c))
  let o = 44
  for (let i = 0; i < frames; i += 1) {
    for (let c = 0; c < channels; c += 1) {
      const s = Math.max(-1, Math.min(1, data[c]![i] ?? 0))
      v.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true)
      o += 2
    }
  }
  return out
}

/** Mixes microphone (per clip volume and speed, muted above 2×) and click sounds into one stereo buffer of the output length. */
async function mixAudio(input: ExportInput, totalMs: number): Promise<AudioBuffer | null> {
  const cfg = input.project.config
  const rate = 48_000
  const length = Math.max(1, Math.ceil((totalMs / 1000) * rate))
  const ctx = new OfflineAudioContext(2, length, rate)
  const master = ctx.createGain()
  master.gain.value = masterGain(cfg)
  master.connect(ctx.destination)
  let any = false
  const decode = async (url: string): Promise<AudioBuffer | null> => {
    try {
      const data = await (await fetch(url)).arrayBuffer()
      return await ctx.decodeAudioData(data)
    } catch {
      return null
    }
  }
  /** Plays `buffer` for every clip at its speed through `gainOf`, into `into` (specs 213–215, 91, 93). */
  const playClips = (buffer: AudioBuffer, gainOf: (clip: Clip) => number, into: AudioNode): void => {
    let at = 0
    for (const clip of input.clips) {
      const len = (clip.sourceEndMs - clip.sourceStartMs) / 1000
      const g = gainOf(clip)
      if (g > 0) {
        const src = ctx.createBufferSource()
        src.buffer = buffer
        src.playbackRate.value = clip.speed
        const gain = ctx.createGain()
        gain.gain.value = g
        src.connect(gain).connect(into)
        src.start(at / 1000, clip.sourceStartMs / 1000, len)
        any = true
      }
      at += (len * 1000) / clip.speed
    }
  }
  // Spec 292: "Hide & Mute original recording" ducks the microphone and system audio while such a voice-over plays.
  const original = ctx.createGain()
  original.connect(master)
  for (const r of hiddenOutputRanges(input.project.voiceOvers, input.clips)) {
    original.gain.setValueAtTime(0, r.startMs / 1000)
    original.gain.setValueAtTime(1, r.endMs / 1000)
  }
  // Enhance board: duck the original audio under every voice-over.
  if (cfg.duckUnderVoiceOver) {
    for (const r of playingOutputRanges(input.project.voiceOvers, input.clips)) {
      original.gain.setTargetAtTime(DUCK_GAIN, Math.max(0, r.startMs / 1000 - 0.1), 0.05)
      original.gain.setTargetAtTime(1, r.endMs / 1000, 0.1)
    }
  }
  // Microphone (214, 217, 14): cleaned up by the mode's chain, folded to mono unless stereo mode is on.
  const micRaw = input.micUrl && !cfg.muteMicrophone ? await decode(input.micUrl) : null
  if (micRaw) {
    const mic = cfg.microphoneInStereoMode ? micRaw : toMono(ctx, micRaw)
    const chain = buildMicChain(ctx, cfg.microphoneMode, peakOf(mic))
    chain.output.connect(original)
    playClips(mic, (clip) => micGain(clip, cfg), chain.input)
  }
  // System audio (215): the screen file's audio track, when the recording captured one.
  if (!cfg.muteSystemAudio && cfg.systemAudioVolume > 0) {
    const sys = await decode(input.screenUrl)
    if (sys) playClips(sys, (clip) => systemGain(clip, cfg), original)
  }
  // External device audio (19, 95, 216): the iPhone or iPad's own track, in source time like the microphone.
  if (input.deviceAudioUrl && !cfg.muteExternalDeviceAudio && cfg.externalDeviceAudioVolume > 0) {
    const dev = await decode(input.deviceAudioUrl)
    if (dev) playClips(dev, (clip) => deviceGain(clip, cfg), original)
  }
  // Voice-overs (221, 292): each segment plays its piece of the file at the clip's speed when synchronized.
  const voiceBuffers = new Map<string, AudioBuffer | null>()
  for (const seg of voiceOverSegments(input.project.voiceOvers, input.clips)) {
    const v = seg.voiceOver
    if (!voiceBuffers.has(v.file)) voiceBuffers.set(v.file, await decode(input.voiceUrl(v.file)))
    const buf = voiceBuffers.get(v.file)
    if (!buf || v.volume <= 0) continue
    const src = ctx.createBufferSource()
    src.buffer = buf
    src.playbackRate.value = seg.rate
    const gain = ctx.createGain()
    gain.gain.value = v.volume
    src.connect(gain).connect(master)
    // Files are in source time (recorded while the source advanced at 1×), so offsets need no rate conversion.
    src.start(seg.atMs / 1000, seg.offsetMs / 1000, seg.lengthMs / 1000)
    any = true
  }
  // Background music (218–220): loops from the start in output time.
  const musicLevel = musicGain(cfg)
  if (input.musicUrl && musicLevel > 0) {
    const track = await decode(input.musicUrl)
    if (track) {
      const gain = ctx.createGain()
      gain.gain.value = musicLevel
      gain.connect(master)
      for (const seg of musicSegments(totalMs, track.duration * 1000)) {
        const src = ctx.createBufferSource()
        src.buffer = track
        src.connect(gain)
        src.start(seg.atMs / 1000, 0, seg.lengthMs / 1000)
        any = true
      }
    }
  }
  const sound = cfg.clickSoundEffect
  if (sound && !cfg.hideCursor) {
    const down = await decode(`${input.assetsUrl}/sounds/clicks/${sound}/down.wav`)
    if (down) {
      for (const click of input.project.recording.clicks) {
        const outMs = sourceToOutput(input.clips, click.timeMs)
        const clip = clipAtOutput(input.clips, outMs ?? -1)?.clip
        if (outMs === null || !clip || isAudioMuted(clip) || clip.hideCursor) continue
        const src = ctx.createBufferSource()
        src.buffer = down
        const gain = ctx.createGain()
        gain.gain.value = cfg.clickSoundEffectVolume
        src.connect(gain).connect(master)
        src.start(outMs / 1000)
        any = true
      }
    }
  }
  if (!any) return null
  return ctx.startRendering()
}

export async function runExport(
  input: ExportInput,
  settings: ExportSettings,
  target: ExportTarget,
  onProgress: (p: ExportProgress) => void,
  signal: AbortSignal
): Promise<ExportResult | null> {
  const { project } = input
  const cfg = project.config
  const crop = cfg.recordingCrop
  const rec = project.recording.screen
  const cropped = crop ? { width: rec.width * crop.width, height: rec.height * crop.height } : rec
  const ratio = outputRatio(cfg.defaultOutputAspectRatio, cropped, cfg.backgroundPaddingRatio)
  const size = outputSize(settings.height, ratio)
  const totalMs = outputDurationMs(input.clips)
  const frames = Math.max(1, Math.ceil((totalMs / 1000) * settings.fps))
  const startedAt = Date.now()
  let lastRenderMs = 0
  let lastQueue = 0
  const progress = (phase: ExportProgress['phase'], frame: number, message?: string): void => onProgress({ phase, frame, frames, startedAt, renderMs: lastRenderMs, queue: lastQueue, ...(message ? { message } : {}) })

  progress('preparing', 0)
  const job = await window.recscene.export.begin({ target, projectName: input.projectName, settings, size })
  if (!job) return null

  const video = document.createElement('video')
  // The media scheme answers with CORS headers; a plain load would taint the canvas and block VideoFrame.
  video.crossOrigin = 'anonymous'
  video.src = input.screenUrl
  video.muted = true
  video.preload = 'auto'
  await new Promise<void>((resolve, reject) => {
    video.onloadeddata = () => resolve()
    video.onerror = () => reject(new Error('Could not load the recording'))
  })
  const bgImage = cfg.backgroundType === 'image' && input.backgroundImageUrl ? await loadImage(input.backgroundImageUrl) : cfg.backgroundType === 'system' ? await loadImage(`${input.assetsUrl}/backgrounds/${cfg.backgroundSystemName}.svg`) : null
  const camRec = project.recording.camera
  let camVideo: HTMLVideoElement | null = null
  if (input.cameraUrl && camRec) {
    camVideo = document.createElement('video')
    camVideo.crossOrigin = 'anonymous'
    camVideo.src = input.cameraUrl
    camVideo.muted = true
    camVideo.preload = 'auto'
    const ok = await new Promise<boolean>((resolve) => {
      camVideo!.onloadeddata = () => resolve(true)
      camVideo!.onerror = () => resolve(false)
    })
    if (!ok) camVideo = null
  }
  let matteVideo: HTMLVideoElement | null = null
  if (input.matteUrl && camVideo) {
    matteVideo = document.createElement('video')
    matteVideo.crossOrigin = 'anonymous'
    matteVideo.src = input.matteUrl
    matteVideo.muted = true
    matteVideo.preload = 'auto'
    const ok = await new Promise<boolean>((resolve) => {
      matteVideo!.onloadeddata = () => resolve(true)
      matteVideo!.onerror = () => resolve(false)
    })
    if (!ok) matteVideo = null
  }
  let camMotion: CameraMotion | null = null
  let followed: { x: number; y: number } | null = null
  const camFilter = cameraFilter(input.lut ? { ...cfg, lut: 'original' } : cfg)
  if (cfg.sharpen01 > 0.001) ensureSharpenFilter(cfg.sharpen01)
  const shortcuts = shortcutEvents(project.recording.keys, cfg)
  const cues = project.transcript ? buildCues(project.transcript.words, cfg.captionOneLine ? ONE_LINE : CUE_DEFAULTS) : []

  const canvas = new OffscreenCanvas(size.width, size.height)
  const ctx = canvas.getContext('2d', { alpha: false })
  if (!ctx) throw new Error('No canvas context')
  const exportScale = size.width / 1920
  const laidWhole0 = screenLayout(size, cropped, cfg.backgroundPaddingRatio, cfg.insetPadding, exportScale)
  // Specs 185–187: with a device frame the recording takes the frame's screen rectangle inside the padded area.
  const deviceFrame = cfg.enableDeviceMockup ? frameByKey(cfg.deviceFrameKey) : null
  const frameLayout = deviceFrame ? layoutFrame(deviceFrame, { width: laidWhole0.screen.width, height: laidWhole0.screen.height }, cropped, cfg.adjustDeviceFrameToRecordingSize) : null
  const laidWhole = frameLayout ? { ...laidWhole0, screen: { x: laidWhole0.screen.x + frameLayout.screen.x, y: laidWhole0.screen.y + frameLayout.screen.y, width: frameLayout.screen.width, height: frameLayout.screen.height } } : laidWhole0
  const screenRadiusPx = frameLayout ? frameLayout.screenRadius : cfg.windowBorderRadius * exportScale
  const radius = screenRadiusPx
  const samples = removeShakes(input.cursor, cfg.removeCurshorShakeTreshold, rec)
  const spring = cfg.screenMovementSpring
  let camera = cameraAtRest({ center: { x: 0.5, y: 0.5 }, scale: 1 })
  let lastZoom: ZoomRange | null = null
  let cursorMotion = cursorAtRest(cursorAt(samples, 0))
  let cursorOpacity = 1
  const dt = 1000 / settings.fps

  const drawFrame = (outputMs: number): void => {
    const sourceMs = outputToSource(input.clips, outputMs)
    const clip = clipAtOutput(input.clips, outputMs)?.clip
    // Camera layout at this moment (148–164): a split layout leaves the screen only part of the frame.
    const effBase = applySilence(effectiveLayout(cfg, project.layouts, sourceMs), cfg, input.silenceGaps, sourceMs, cfg.muteMicrophone)
    const eff = recordingHiddenAt(project.voiceOvers, input.clips, outputMs) && effBase.type !== 'only-screen' ? { ...effBase, type: 'only-screen' as const } : effBase
    const activeZoom = zoomAt(project.zooms, sourceMs)
    const placed = camVideo && camRec ? placeCamera({ frame: size, cameraFrame: camRec, type: eff.type, cameraSize: eff.cameraSize, position: eff.cameraPositionPoint, config: cfg, zoomed: !!activeZoom && !activeZoom.isDisabled, paddingRatio: cfg.backgroundPaddingRatio / 100 }) : null
    let laid = laidWhole
    if (placed && eff.type === 'split') {
      const r = placed.screen
      const l = screenLayout({ width: r.width, height: r.height }, cropped, cfg.backgroundPaddingRatio, cfg.insetPadding, exportScale)
      laid = { screen: { ...l.screen, x: l.screen.x + r.x, y: l.screen.y + r.y }, outer: { ...l.outer, x: l.outer.x + r.x, y: l.outer.y + r.y } }
    }
    const screen = laid.screen
    // Background (165–173)
    if (cfg.backgroundType === 'color') {
      ctx.fillStyle = cfg.backgroundColor
      ctx.fillRect(0, 0, size.width, size.height)
    } else if (cfg.backgroundType === 'gradient' || !bgImage) {
      const g = cfg.backgroundGradient
      const grad = ctx.createLinearGradient(g.start.x * size.width, g.start.y * size.height, g.end.x * size.width, g.end.y * size.height)
      for (const stop of g.stops) grad.addColorStop(Math.max(0, Math.min(1, stop.at)), stop.color)
      ctx.fillStyle = cfg.backgroundType === 'gradient' ? grad : '#111'
      ctx.fillRect(0, 0, size.width, size.height)
    } else {
      const s = Math.max(size.width / bgImage.width, size.height / bgImage.height)
      ctx.save()
      if (cfg.backgroundBlur > 0) ctx.filter = `blur(${((cfg.backgroundBlur / 100) * size.width * 0.08).toFixed(1)}px)`
      ctx.drawImage(bgImage, (size.width - bgImage.width * s) / 2, (size.height - bgImage.height * s) / 2, bgImage.width * s, bgImage.height * s)
      ctx.restore()
    }
    // Inset band (181–183) and shadow (176–180)
    if (laid.outer.width > screen.width || laid.outer.height > screen.height) {
      ctx.fillStyle = withAlpha(cfg.insetColor, cfg.insetAlpha)
      ctx.beginPath()
      ctx.roundRect(laid.outer.x, laid.outer.y, laid.outer.width, laid.outer.height, radius + (screen.x - laid.outer.x))
      ctx.fill()
    }
    const shadowBox = deviceFrame && frameLayout ? { x: laidWhole0.screen.x + frameLayout.frame.x, y: laidWhole0.screen.y + frameLayout.frame.y, width: frameLayout.frame.width, height: frameLayout.frame.height, radius: frameLayout.radius } : { ...screen, radius }
    if (cfg.shadowIntensity > 0 && cfg.backgroundPaddingRatio > 0) {
      const rad = (cfg.shadowAngle * Math.PI) / 180
      ctx.save()
      ctx.shadowColor = `rgba(0,0,0,${cfg.shadowIntensity})`
      ctx.shadowBlur = cfg.shadowBlur * exportScale * (cfg.shadowIsDirectional ? 0.5 : 1)
      ctx.shadowOffsetX = Math.cos(rad) * cfg.shadowDistance * exportScale * (cfg.shadowIsDirectional ? 1 : 0.5)
      ctx.shadowOffsetY = Math.sin(rad) * cfg.shadowDistance * exportScale * (cfg.shadowIsDirectional ? 1 : 0.5)
      ctx.fillStyle = '#000'
      ctx.beginPath()
      ctx.roundRect(shadowBox.x, shadowBox.y, shadowBox.width, shadowBox.height, shadowBox.radius)
      ctx.fill()
      ctx.restore()
    }
    // Device frame (185–187): bezel, chin or stand, camera or notch.
    if (deviceFrame && frameLayout) {
      const fb = shadowBox
      const fs = screen
      const shorter = Math.min(fs.width, fs.height)
      ctx.fillStyle = deviceFrame.tone
      ctx.beginPath()
      ctx.roundRect(fb.x, fb.y, fb.width, fb.height, fb.radius)
      ctx.fill()
      ctx.fillStyle = deviceFrame.tone2
      if (deviceFrame.chin === 'lip') ctx.fillRect(fb.x, fb.y + fb.height - frameLayout.chinHeight, fb.width, frameLayout.chinHeight)
      if (deviceFrame.chin === 'chin') ctx.fillRect(fb.x, fb.y + fb.height - frameLayout.chinHeight, fb.width, frameLayout.chinHeight)
      if (deviceFrame.chin === 'stand') ctx.fillRect(fb.x + (fb.width - fs.width * 0.22) / 2, fb.y + fb.height - frameLayout.chinHeight, fs.width * 0.22, frameLayout.chinHeight)
      ctx.fillStyle = '#000'
      if (deviceFrame.notch === 'notch') { ctx.beginPath(); ctx.roundRect(fb.x + fb.width / 2 - shorter * 0.1, fb.y, shorter * 0.2, Math.max(4, (fs.y - fb.y) * 0.9), [0, 0, shorter * 0.02, shorter * 0.02]); ctx.fill() }
      if (deviceFrame.notch === 'island') { ctx.beginPath(); ctx.roundRect(fb.x + fb.width / 2 - shorter * 0.14, fs.y + shorter * 0.03, shorter * 0.28, shorter * 0.08, shorter * 0.04); ctx.fill() }
      if (deviceFrame.notch === 'camera') { ctx.beginPath(); ctx.arc(fb.x + fb.width / 2, fb.y + (fs.y - fb.y) / 2, Math.max(2, shorter * 0.006), 0, Math.PI * 2); ctx.fill() }
    }
    // Screen with camera (102–124)
    const cursorPos = cursorAt(samples, sourceMs)
    const targetView = targetViewport(sourceMs, project.zooms, () => cursorPos)
    camera = cameraStep(camera, targetView, dt, spring, !!zoomAt(project.zooms, sourceMs)?.hasInstantAnimation)
    const realView = cameraViewport(camera)
    if (activeZoom) lastZoom = activeZoom
    const presenting = activeZoom ?? lastZoom
    const loupe = isLoupe(presenting)
    // Spec 283: a loupe keeps the frame unzoomed and draws the magnified disc after the masks.
    const view = loupe ? { center: { x: 0.5, y: 0.5 }, scale: 1 } : realView
    ctx.save()
    ctx.beginPath()
    ctx.roundRect(screen.x, screen.y, screen.width, screen.height, radius)
    ctx.clip()
    // Specs 146–147: the screen's motion blur from pans and zoom changes.
    const screenBlur = loupe ? 0 : screenBlurPx(camera, screen.width, cfg.motionBlurAmount, cfg.motionBlurScreenMoveAmount, cfg.motionBlurScreenZoomAmount)
    // Spec 284: the clarity pass when the screen is drawn larger than its pixels.
    let clarity = 0
    if (cfg.clarity && !loupe && video.videoWidth > 0) {
      const motionPx = (Math.hypot(camera.x.velocity, camera.y.velocity) * screen.width * view.scale * dt) / 1000
      clarity = clarityStrength((screen.width * view.scale) / video.videoWidth, motionPx)
      if (clarity > 0) ensureClarityFilter(clarity)
    }
    const screenFilter = [screenBlur > 0.4 ? `blur(${screenBlur.toFixed(1)}px)` : '', clarity > 0 ? `url(#${CLARITY_FILTER_ID})` : ''].filter(Boolean).join(' ')
    if (screenFilter) ctx.filter = screenFilter
    ctx.translate(screen.x + screen.width / 2 - view.center.x * screen.width * view.scale, screen.y + screen.height / 2 - view.center.y * screen.height * view.scale)
    ctx.scale(view.scale, view.scale)
    const sx = crop ? crop.x * video.videoWidth : 0
    const sy = crop ? crop.y * video.videoHeight : 0
    const sw = crop ? crop.width * video.videoWidth : video.videoWidth
    const sh = crop ? crop.height * video.videoHeight : video.videoHeight
    ctx.drawImage(video, sx, sy, sw, sh, 0, 0, screen.width, screen.height)
    ctx.filter = 'none'
    // Masks (189–198) over the recording, before the cursor
    const am = activeMask(project.masks, sourceMs)
    if (am) drawMask(ctx, am, video, crop, { width: screen.width, height: screen.height }, size.width)
    if (loupe && presenting) {
      const geo = loupeGeometry(realView, presenting, { width: screen.width, height: screen.height })
      if (geo) drawLoupe(ctx, video, { sx, sy, sw, sh }, { x: 0, y: 0, width: screen.width, height: screen.height }, geo, presenting, exportScale)
    }
    // Cursor (125–147) in screen space
    const tgt = cursorTarget(samples, sourceMs, { startMs: 0, endMs: input.sourceDurationMs, config: cfg, clipHidden: !!clip?.hideCursor })
    const smooth = !cfg.disableMouseMovementSpring && !clip?.disableSmoothMouseMovement
    cursorMotion = cursorStep(cursorMotion, tgt.position, dt, cfg.mouseMovementSpring, smooth, isPressed(project.recording.clicks, sourceMs), cfg.mouseClickSpring)
    cursorOpacity += ((tgt.visible ? 1 : 0) - cursorOpacity) * Math.min(1, dt / 120)
    if (cursorOpacity > 0.01 && samples.length > 0) {
      const cs = Math.max(6, screen.height * 0.028 * cfg.cursorSize)
      if (cfg.clickEffect) {
        for (const fx of activeClickEffects(project.recording.clicks, sourceMs)) {
          const base = cs * 1.6 * (cfg.clickEffect === 'ripple' ? 1 + fx.progress * 2.2 : 1)
          ctx.beginPath()
          ctx.arc(fx.click.position.x * screen.width, fx.click.position.y * screen.height, base / 2, 0, Math.PI * 2)
          ctx.fillStyle = `rgba(143,121,255,${(0.18 * (1 - fx.progress)).toFixed(3)})`
          ctx.fill()
          ctx.lineWidth = 2
          ctx.strokeStyle = `rgba(143,121,255,${(0.95 * (1 - fx.progress)).toFixed(3)})`
          ctx.stroke()
        }
      }
      ctx.save()
      ctx.globalAlpha = Math.min(1, cursorOpacity)
      const blur = cursorBlurPx(cursorMotion, screen.width, cfg.motionBlurAmount, cfg.motionBlurCursorAmount)
      if (blur > 0.5) ctx.filter = `blur(${blur.toFixed(1)}px)`
      // Specs 125, 134–136: the sprite for the recorded cursor type, rotated around its hotspot.
      const type = cursorTypeAt(input.cursorTypes, sourceMs, cfg)
      const hot = cursorHotspot(type)
      ctx.translate(cursorMotion.x.value * screen.width, cursorMotion.y.value * screen.height)
      if (type === 'pointer') ctx.rotate((cursorRotation(cursorMotion, cfg.cursorRotateOnXMovementRatio, cfg.cursorBaseRotation) * Math.PI) / 180)
      const press = cursorMotion.press.value
      ctx.scale((cs / 24) * press, (cs / 24) * press)
      ctx.translate(-hot.x, -hot.y)
      drawSprite(ctx, cfg.cursorSet.id, type)
      ctx.restore()
    }
    ctx.restore()
    // Pressed-shortcut label (199–201) at the bottom centre of the screen box, outside the zoom.
    const shown = labelAt(shortcuts, sourceMs, cfg)
    if (shown) {
      const m = labelMetrics(screen.height, cfg.shortcutsSizeRatio)
      const widths = shown.event.keys.map((k) => keyWidth(k, m.key))
      const total = widths.reduce((a, b) => a + b, 0) + m.gap * (widths.length - 1) + m.pad * 2
      const x0 = screen.x + (screen.width - total) / 2
      const y0 = screen.y + screen.height - m.bottom - m.key - m.pad * 2
      ctx.save()
      ctx.globalAlpha = shown.opacity
      ctx.fillStyle = 'rgba(0,0,0,0.72)'
      ctx.beginPath()
      ctx.roundRect(x0, y0, total, m.key + m.pad * 2, m.radius + m.pad)
      ctx.fill()
      ctx.strokeStyle = 'rgba(255,255,255,0.18)'
      ctx.lineWidth = 1
      ctx.stroke()
      let x = x0 + m.pad
      ctx.font = `600 ${m.font.toFixed(1)}px ${'Inter, -apple-system, system-ui, sans-serif'}`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      shown.event.keys.forEach((k, i) => {
        const w = widths[i] ?? m.key
        ctx.fillStyle = 'rgba(255,255,255,0.14)'
        ctx.beginPath()
        ctx.roundRect(x, y0 + m.pad, w, m.key, m.radius)
        ctx.fill()
        ctx.fillStyle = 'rgba(0,0,0,0.4)'
        ctx.fillRect(x + m.radius / 2, y0 + m.pad + m.key - 2, w - m.radius, 2)
        ctx.fillStyle = '#fff'
        ctx.fillText(k, x + w / 2, y0 + m.pad + m.key / 2)
        x += w + m.gap
      })
      ctx.restore()
    }
    // Captions (208–209): one cue, wrapped to 80 % of the screen box, the spoken word in the accent colour.
    const cue = cfg.showTranscript ? cueAt(cues, sourceMs) : null
    if (cue) {
      const cm = captionMetrics(screen.height, cfg.transcriptSizeRatio)
      ctx.save()
      ctx.font = `600 ${cm.font.toFixed(1)}px Inter, -apple-system, system-ui, sans-serif`
      ctx.textBaseline = 'middle'
      const maxW = screen.width * cm.maxWidth - cm.pad * 2
      const lines: { text: string; from: number; to: number }[] = []
      let line: string[] = []
      let from = 0
      cue.words.forEach((w, i) => {
        const test = [...line, w.text].join(' ')
        if (line.length > 0 && ctx.measureText(test).width > maxW) {
          lines.push({ text: line.join(' '), from, to: i - 1 })
          line = [w.text]
          from = i
        } else line.push(w.text)
      })
      if (line.length > 0) lines.push({ text: line.join(' '), from, to: cue.words.length - 1 })
      const lineH = cm.font * 1.3
      const boxW = Math.max(...lines.map((l) => ctx.measureText(l.text).width)) + cm.pad * 2
      const boxH = lines.length * lineH + cm.pad * 1.2
      const cx = screen.x + screen.width / 2
      const top = cfg.captionPosition === 'top' ? screen.y + cm.margin : cfg.captionPosition === 'under-screen' ? Math.min(size.height - boxH, screen.y + screen.height + cm.margin * 0.3) : screen.y + screen.height - cm.margin - boxH
      if (cfg.captionBackground) {
        ctx.fillStyle = 'rgba(0,0,0,0.78)'
        ctx.beginPath()
        ctx.roundRect(cx - boxW / 2, top, boxW, boxH, cm.radius)
        ctx.fill()
      } else {
        ctx.shadowColor = 'rgba(0,0,0,0.9)'
        ctx.shadowBlur = cm.font * 0.15
      }
      const spoken = cfg.captionHighlightWord ? spokenIndex(cue, sourceMs) : -1
      lines.forEach((l, li) => {
        const y = top + cm.pad * 0.6 + lineH * (li + 0.5)
        let x = cx - ctx.measureText(l.text).width / 2
        for (let i = l.from; i <= l.to; i += 1) {
          const t = cue.words[i]!.text + (i < l.to ? ' ' : '')
          ctx.fillStyle = i === spoken ? '#45c77f' : '#fff'
          ctx.fillText(t, x, y)
          x += ctx.measureText(t).width
        }
      })
      ctx.restore()
    }
    // Webcam box (148–164), stepped with the same spring the stage uses.
    if (camVideo && camRec && placed) {
      camMotion = camMotion ? cameraMotionStep(camMotion, placed.camera, dt) : cameraMotionAtRest(placed.camera, size)
      const b = motionBox(camMotion)
      if (b.width > 1 && b.height > 1 && camMotion.alpha.value > 0.01 && camVideo.videoWidth > 0) {
        // Face tracking: a closer crop that follows the face.
        const face = cfg.enableFaceTracking && input.faces?.length ? faceAt(input.faces, cameraTimeMs(sourceMs, cfg)) : null
        followed = face ? followFace(followed, face, dt) : null
        const cr = followed ? trackedCrop(placed.crop, followed) : placed.crop
        const sxc = cr.x * camVideo.videoWidth
        const syc = cr.y * camVideo.videoHeight
        const swc = cr.width * camVideo.videoWidth
        const shc = cr.height * camVideo.videoHeight
        const scale = Math.max(b.width / swc, b.height / shc)
        const dw = swc * scale
        const dh = shc * scale
        if (eff.type === 'cutout' && matteVideo && matteVideo.videoWidth > 0) {
          // Spec 285: the presenter without a background, no corners or shadow.
          const tmp = new OffscreenCanvas(Math.max(1, Math.round(b.width)), Math.max(1, Math.round(b.height)))
          const tctx = tmp.getContext('2d')
          if (tctx) {
            const edges = cutoutEdges(cfg, tmp.height)
            drawCutout(tctx, camVideo, matteVideo, { width: camVideo.videoWidth, height: camVideo.videoHeight }, { width: matteVideo.videoWidth, height: matteVideo.videoHeight }, cr, { width: tmp.width, height: tmp.height }, { mirror: cfg.mirrorCamera, filter: camFilter, blurPx: edges.blurPx, insetPx: edges.insetPx })
            if (input.lut) {
              const img = tctx.getImageData(0, 0, tmp.width, tmp.height)
              applyLut(img.data, input.lut, cfg.lutIntensity)
              tctx.putImageData(img, 0, 0)
            }
            ctx.save()
            ctx.globalAlpha = Math.min(1, camMotion.alpha.value)
            ctx.drawImage(tmp, b.x, b.y)
            ctx.restore()
          }
        } else {
        ctx.save()
        ctx.globalAlpha = Math.min(1, camMotion.alpha.value)
        ctx.beginPath()
        ctx.roundRect(b.x, b.y, b.width, b.height, cfg.cameraRoundness * Math.min(b.width, b.height))
        ctx.clip()
        // Spec 287: look and sharpen.
        ctx.filter = camFilter || 'none'
        if (cfg.mirrorCamera) {
          ctx.translate(b.x + b.width, 0)
          ctx.scale(-1, 1)
          ctx.translate(-b.x, 0)
        }
        if (input.lut) {
          // The LUT is exact: draw the camera into its own canvas, look the pixels up, then composite.
          const tmp = new OffscreenCanvas(Math.max(1, Math.round(b.width)), Math.max(1, Math.round(b.height)))
          const tctx = tmp.getContext('2d', { willReadFrequently: true })
          if (tctx) {
            tctx.filter = camFilter || 'none'
            tctx.drawImage(camVideo, sxc, syc, swc, shc, (b.width - dw) / 2, (b.height - dh) / 2, dw, dh)
            const img = tctx.getImageData(0, 0, tmp.width, tmp.height)
            applyLut(img.data, input.lut, cfg.lutIntensity)
            tctx.putImageData(img, 0, 0)
            ctx.filter = 'none'
            ctx.drawImage(tmp, b.x, b.y)
          }
        } else {
          ctx.drawImage(camVideo, sxc, syc, swc, shc, b.x + (b.width - dw) / 2, b.y + (b.height - dh) / 2, dw, dh)
        }
        ctx.restore()
        }
      }
    }
  }

  const abort = (): never => {
    throw new DOMException('Export cancelled', 'AbortError')
  }

  try {
    if (settings.format === 'mp4') {
      const muxer = new Muxer({
        target: new StreamTarget({ onData: (chunk, position) => void window.recscene.export.chunk(job.id, chunk.buffer.slice(chunk.byteOffset, chunk.byteOffset + chunk.byteLength) as ArrayBuffer, position) }),
        video: { codec: 'avc', width: size.width, height: size.height, frameRate: settings.fps },
        fastStart: false
      })
      const codec = size.height > 1080 ? 'avc1.640033' : 'avc1.640028'
      const bitrate = videoBitrate(settings.quality, size.width, size.height, settings.fps)
      let encodeError: Error | null = null
      const encoder = new VideoEncoder({ output: (chunk, meta) => muxer.addVideoChunk(chunk, meta), error: (e) => { encodeError = e } })
      const support = await VideoEncoder.isConfigSupported({ codec, width: size.width, height: size.height, bitrate, framerate: settings.fps })
      if (!support.supported) throw new Error('No supported video encoder found')
      encoder.configure({ codec, width: size.width, height: size.height, bitrate, framerate: settings.fps, latencyMode: 'quality' })
      for (let i = 0; i < frames; i += 1) {
        if (signal.aborted) abort()
        const outputMs = (i * 1000) / settings.fps
        await seekTo(video, outputToSource(input.clips, outputMs) / 1000)
        if (camVideo) await seekTo(camVideo, cameraTimeMs(outputToSource(input.clips, outputMs), cfg) / 1000)
        if (matteVideo) await seekTo(matteVideo, cameraTimeMs(outputToSource(input.clips, outputMs), cfg) / 1000)
        const drawStart = performance.now()
        drawFrame(outputMs)
        lastRenderMs = performance.now() - drawStart
        const frame = new VideoFrame(canvas, { timestamp: Math.round(outputMs * 1000), duration: Math.round(dt * 1000) })
        encoder.encode(frame, { keyFrame: i % (settings.fps * 2) === 0 })
        frame.close()
        if (encodeError) throw encodeError
        lastQueue = encoder.encodeQueueSize
        if (encoder.encodeQueueSize > 8) await new Promise((r) => setTimeout(r, 10))
        progress('rendering', i + 1)
      }
      await encoder.flush()
      encoder.close()
      muxer.finalize()
      progress('audio', frames)
      const mixed = await mixAudio(input, totalMs)
      if (mixed) await window.recscene.export.audio(job.id, toWav(mixed))
    } else if (settings.format === 'webm') {
      // VP9 video and Opus audio, both through WebCodecs, muxed in the renderer; the main process only writes the stream.
      progress('audio', 0)
      const mixed = await mixAudio(input, totalMs)
      const muxer = new WebmMuxer({
        target: new WebmStreamTarget({ onData: (chunk, position) => void window.recscene.export.chunk(job.id, chunk.buffer.slice(chunk.byteOffset, chunk.byteOffset + chunk.byteLength) as ArrayBuffer, position) }),
        video: { codec: 'V_VP9', width: size.width, height: size.height, frameRate: settings.fps },
        ...(mixed ? { audio: { codec: 'A_OPUS', numberOfChannels: mixed.numberOfChannels, sampleRate: mixed.sampleRate } } : {}),
        type: 'webm'
      })
      const codec = 'vp09.00.10.08'
      const bitrate = vp9Bitrate(settings.quality, size.width, size.height, settings.fps)
      let encodeError: Error | null = null
      const encoder = new VideoEncoder({ output: (chunk, meta) => muxer.addVideoChunk(chunk, meta), error: (e) => { encodeError = e } })
      const support = await VideoEncoder.isConfigSupported({ codec, width: size.width, height: size.height, bitrate, framerate: settings.fps })
      if (!support.supported) throw new Error('No VP9 encoder is available for WebM')
      encoder.configure({ codec, width: size.width, height: size.height, bitrate, framerate: settings.fps, latencyMode: 'quality' })
      if (mixed) {
        const audioEncoder = new AudioEncoder({ output: (chunk, meta) => muxer.addAudioChunk(chunk, meta), error: (e) => { encodeError = e } })
        audioEncoder.configure({ codec: 'opus', sampleRate: mixed.sampleRate, numberOfChannels: mixed.numberOfChannels, bitrate: 128_000 })
        const step = Math.round(mixed.sampleRate / 50) // 20 ms packets
        const planar = new Float32Array(step * mixed.numberOfChannels)
        for (let at = 0; at < mixed.length; at += step) {
          const n = Math.min(step, mixed.length - at)
          for (let ch = 0; ch < mixed.numberOfChannels; ch += 1) mixed.copyFromChannel(planar.subarray(ch * n, ch * n + n), ch, at)
          const data = new AudioData({ format: 'f32-planar', sampleRate: mixed.sampleRate, numberOfFrames: n, numberOfChannels: mixed.numberOfChannels, timestamp: Math.round((at / mixed.sampleRate) * 1e6), data: planar.subarray(0, n * mixed.numberOfChannels) })
          audioEncoder.encode(data)
          data.close()
        }
        await audioEncoder.flush()
        audioEncoder.close()
      }
      for (let i = 0; i < frames; i += 1) {
        if (signal.aborted) abort()
        const outputMs = (i * 1000) / settings.fps
        await seekTo(video, outputToSource(input.clips, outputMs) / 1000)
        if (camVideo) await seekTo(camVideo, cameraTimeMs(outputToSource(input.clips, outputMs), cfg) / 1000)
        if (matteVideo) await seekTo(matteVideo, cameraTimeMs(outputToSource(input.clips, outputMs), cfg) / 1000)
        const drawStart = performance.now()
        drawFrame(outputMs)
        lastRenderMs = performance.now() - drawStart
        const frame = new VideoFrame(canvas, { timestamp: Math.round(outputMs * 1000), duration: Math.round(dt * 1000) })
        encoder.encode(frame, { keyFrame: i % (settings.fps * 2) === 0 })
        frame.close()
        if (encodeError) throw encodeError
        lastQueue = encoder.encodeQueueSize
        if (encoder.encodeQueueSize > 8) await new Promise((r) => setTimeout(r, 10))
        progress('rendering', i + 1)
      }
      await encoder.flush()
      encoder.close()
      muxer.finalize()
    } else if (settings.format === 'prores') {
      // No ProRes in WebCodecs: raw BGRA frames go to the helper's AVAssetWriter through a pipe.
      await window.recscene.export.encodeStart(job.id, { width: size.width, height: size.height, fps: settings.fps })
      for (let i = 0; i < frames; i += 1) {
        if (signal.aborted) abort()
        const outputMs = (i * 1000) / settings.fps
        await seekTo(video, outputToSource(input.clips, outputMs) / 1000)
        if (camVideo) await seekTo(camVideo, cameraTimeMs(outputToSource(input.clips, outputMs), cfg) / 1000)
        if (matteVideo) await seekTo(matteVideo, cameraTimeMs(outputToSource(input.clips, outputMs), cfg) / 1000)
        const drawStart = performance.now()
        drawFrame(outputMs)
        lastRenderMs = performance.now() - drawStart
        const img = ctx.getImageData(0, 0, size.width, size.height)
        swizzleToBgra(img.data)
        await window.recscene.export.frame(job.id, img.data.buffer as ArrayBuffer)
        progress('rendering', i + 1)
      }
      await window.recscene.export.encodeFinish(job.id)
      progress('audio', frames)
      const mixed = await mixAudio(input, totalMs)
      if (mixed) await window.recscene.export.audio(job.id, toWav(mixed))
    } else {
      const gif = GIFEncoder()
      const delay = Math.round(1000 / settings.fps)
      for (let i = 0; i < frames; i += 1) {
        if (signal.aborted) abort()
        const outputMs = (i * 1000) / settings.fps
        await seekTo(video, outputToSource(input.clips, outputMs) / 1000)
        if (camVideo) await seekTo(camVideo, cameraTimeMs(outputToSource(input.clips, outputMs), cfg) / 1000)
        if (matteVideo) await seekTo(matteVideo, cameraTimeMs(outputToSource(input.clips, outputMs), cfg) / 1000)
        const drawStart = performance.now()
        drawFrame(outputMs)
        lastRenderMs = performance.now() - drawStart
        const rgba = ctx.getImageData(0, 0, size.width, size.height).data
        const palette = quantize(rgba, settings.quality === 'high' ? 256 : settings.quality === 'medium' ? 128 : 64)
        const index = applyPalette(rgba, palette)
        gif.writeFrame(index, size.width, size.height, { palette, delay, repeat: settings.gifDisableLoop ? -1 : 0 })
        progress('rendering', i + 1)
      }
      gif.finish()
      const bytes = gif.bytes()
      await window.recscene.export.chunk(job.id, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, 0)
    }
    if (signal.aborted) abort()
    progress('finishing', frames)
    const done = await window.recscene.export.finish(job.id)
    progress('done', frames, done.path)
    return { path: done.path }
  } catch (error) {
    await window.recscene.export.cancel(job.id)
    if (error instanceof DOMException && error.name === 'AbortError') {
      progress('cancelled', 0)
      return null
    }
    progress('failed', 0, error instanceof Error ? error.message : String(error))
    throw error
  } finally {
    video.removeAttribute('src')
    video.load()
  }
}

/** Canvas pixels are RGBA; CoreVideo's 32BGRA wants the red and blue bytes swapped. */
export function swizzleToBgra(rgba: Uint8ClampedArray): void {
  const u32 = new Uint32Array(rgba.buffer, rgba.byteOffset, rgba.byteLength >> 2)
  for (let i = 0; i < u32.length; i += 1) {
    const v = u32[i]!
    u32[i] = (v & 0xff00ff00) | ((v & 0xff) << 16) | ((v >>> 16) & 0xff)
  }
}

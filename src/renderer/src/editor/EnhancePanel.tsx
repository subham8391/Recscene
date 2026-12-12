import { useState } from 'react'
import { HIGHLIGHT_TARGETS_MS } from '@core/editor/highlight'
import { formatClock } from '@core/recordingPicker'
import { CAMERA_LOOKS, lookById, lookFilter, sharpenLabel } from '@core/editor/looks'
import { clampSilenceMs, HIDE_SILENCE_DEFAULT_MS, HIDE_SILENCE_MAX_MS, HIDE_SILENCE_MIN_MS, NO_MIC_FOR_SILENCE } from '@core/editor/speech'
import { FILLER_LEVELS, type FillerLevel } from '@core/editor/enhance'
import type { Project } from '@core/project'
import { customLutName, isCustomLut } from '@core/editor/lut'
import { AI_CLONE_UNAVAILABLE, AI_NO_KEY, AI_NOTE, AI_PLACEHOLDER, AI_TEXT_MAX, AI_VOICES, generateLabel, trimAiText } from '@core/editor/aiVoice'
import { Icon } from './railIcons'

interface Props {
  config: Project['config']
  hasCamera: boolean
  hasMic: boolean
  /** How many zooms are loupes; a selected zoom edits itself in the Zoom panel. */
  loupeZooms: number
  /** Fillers at the chosen level and long pauses found in the transcript; null without a transcript. */
  fillers: { count: number; pauses: number; language: string } | null
  voiceOverCount: number
  onConfig: (patch: Partial<Project['config']>) => void
  onRemoveAll: () => void
  /** Spec S2: the 15-second cut; null when the recording is too short to cut. */
  onHighlight: ((targetMs: number) => void) | null
  outputMs: number
  onAction: (id: string) => void
  /** Spec 287: pick a .cube, or open the preset studio. */
  onImportLut: () => void
  onLutStudio: () => void
  /** Spec 292: the Voiceover card's kind, the key state and the generate call. */
  voKind: 'record' | 'ai'
  onVoKind: (kind: 'record' | 'ai') => void
  aiKeySet: boolean
  aiGenerating: boolean
  onGenerateAi: (text: string, voiceId: string) => void
  onOpenSettings: () => void
}

/** The Enhance rail section (Enhance board): clarity, loupe, looks, camera, fillers and voice-over in one place. */
export function EnhancePanel({ config, hasCamera, hasMic, loupeZooms, fillers, voiceOverCount, onConfig, onRemoveAll, onHighlight, outputMs, onAction, onImportLut, onLutStudio, voKind, onVoKind, aiKeySet, aiGenerating, onGenerateAi, onOpenSettings }: Props): React.JSX.Element {
  const [aiText, setAiText] = useState('')
  const [aiVoiceId, setAiVoiceId] = useState<string>(AI_VOICES[0]!.id)
  const look = lookById(config.lut)
  const [highlightMs, setHighlightMs] = useState<number>(HIGHLIGHT_TARGETS_MS[0])
  return (
    <div className="panel-body">
      <section className="card card--highlight">
        <div className="hd"><b>Highlight <span className="chip">Cut</span></b><span className="muted">{formatClock(outputMs)} now</span></div>
        <p className="note">Keeps the best beats, clicks, sentences and flags, and the ending; removes the rest as cuts you can restore.</p>
        <div className="seg" role="group" aria-label="Length">
          {HIGHLIGHT_TARGETS_MS.map((t) => <button key={t} type="button" aria-pressed={highlightMs === t} onClick={() => setHighlightMs(t)}>{t / 1000} s</button>)}
        </div>
        <button type="button" className="btn btn--accent" disabled={!onHighlight || outputMs <= highlightMs} title={!onHighlight ? 'Nothing to cut yet' : outputMs <= highlightMs ? 'Already shorter than that' : `Cut to ${highlightMs / 1000} s`} onClick={() => onHighlight?.(highlightMs)}>Make the cut</button>
      </section>
      <section className="card">
        <label className="toggle"><span><b>Clarity <span className="chip">Screen</span></b><small>Screen super-resolution: sharpens UI text when a zoom draws the recording larger than its pixels. Fades while the view moves.</small></span><input type="checkbox" checked={config.clarity} onChange={(e) => onConfig({ clarity: e.target.checked })} /></label>
      </section>

      <section className="sec">
        <div className="hd"><h3>Loupe zoom</h3><span>{loupeZooms ? `${loupeZooms} loupe${loupeZooms === 1 ? '' : 's'}` : 'None yet'}</span></div>
        <p className="note">A round magnifier that follows the cursor inside a zoom. Select a zoom on the timeline and pick Glass Loupe in its Zoom style; its size and magnification live there.</p>
        <button type="button" className="btn btn--ghost" onClick={() => onAction('addZoom')}>Add a zoom at the playhead</button>
      </section>

      <section className="sec">
        <div className="hd"><h3>Camera looks and LUT studio</h3><span>{config.lut === 'original' ? 'Off' : `${Math.round(config.lutIntensity * 100)}%`}</span></div>
        {!hasCamera && <p className="note">No camera was recorded for this project.</p>}
        <div className="looks" role="group" aria-label="Camera look">
          {CAMERA_LOOKS.map((l) => (
            <button key={l.id} type="button" aria-pressed={config.lut === l.id} title={l.description} disabled={!hasCamera} onClick={() => onConfig({ lut: l.id })}>
              <span className="looks__swatch" style={{ filter: lookFilter(l.id, 1) || undefined }} />
              {l.name}
            </button>
          ))}
        </div>
        <div className="hd"><span>Look intensity</span><span>{Math.round(config.lutIntensity * 100)}%</span></div>
        <input type="range" min={0} max={1} step={0.01} value={config.lutIntensity} aria-label="Look intensity" disabled={!hasCamera || config.lut === 'original'} onChange={(e) => onConfig({ lutIntensity: Number(e.target.value) })} />
        <div className="hd"><span>Sharpen</span><span>{sharpenLabel(config.sharpen01)}</span></div>
        <input type="range" min={0} max={1} step={0.01} value={config.sharpen01} aria-label="Sharpen" disabled={!hasCamera} onChange={(e) => onConfig({ sharpen01: Number(e.target.value) })} />
        {isCustomLut(config.lut) && <p className="note">Custom LUT: {customLutName(config.lut)} · <button type="button" className="link" onClick={() => onConfig({ lut: 'original' })}>Remove</button></p>}
        <div className="grid2">
          <button type="button" className="btn btn--ghost" disabled={!hasCamera} onClick={onImportLut}>Import .cube LUT…</button>
          <button type="button" className="btn btn--ghost" disabled={!hasCamera} onClick={onLutStudio}>Open LUT studio</button>
        </div>
      </section>

      <section className="card">
        <label className="toggle"><span><b>Camera cutout</b><small>Removes the background on device (Apple silicon only). Not built yet (issue #60).</small></span><input type="checkbox" disabled /></label>
        <label className="toggle"><span><b>Face tracking</b><small>Keeps your face centred in the bubble.</small></span><input type="checkbox" disabled={!hasCamera} checked={config.enableFaceTracking} onChange={(e) => onConfig({ enableFaceTracking: e.target.checked })} /></label>
        <label className="toggle"><span><b>Hide camera during silence</b><small>{hasMic ? (config.hideDuringSilenceMs !== null ? `After ${(config.hideDuringSilenceMs / 1000).toFixed(1)} s of silence (2–15 s).` : 'Drops the camera while nobody speaks.') : NO_MIC_FOR_SILENCE}</small></span><input type="checkbox" disabled={!hasMic || !hasCamera} checked={config.hideDuringSilenceMs !== null} onChange={(e) => onConfig({ hideDuringSilenceMs: e.target.checked ? HIDE_SILENCE_DEFAULT_MS : null })} /></label>
        {config.hideDuringSilenceMs !== null && hasCamera && (
          <div className="toggle__extra">
            <div className="hd"><span>Minimum silence</span><span>{(config.hideDuringSilenceMs / 1000).toFixed(1)} s</span></div>
            <input type="range" min={HIDE_SILENCE_MIN_MS} max={HIDE_SILENCE_MAX_MS} step={100} value={config.hideDuringSilenceMs} aria-label="Minimum silence" onChange={(e) => onConfig({ hideDuringSilenceMs: clampSilenceMs(Number(e.target.value)) })} />
          </div>
        )}
        <div className="toggle__extra">
          <div className="hd"><span>Camera delay</span><span>{config.cameraDelayMs} ms</span></div>
          <input type="range" min={-200} max={200} step={5} value={config.cameraDelayMs} aria-label="Camera delay" disabled={!hasCamera} onChange={(e) => onConfig({ cameraDelayMs: Number(e.target.value) })} />
        </div>
      </section>

      <section className="sec">
        <div className="hd"><h3>Fillers and pauses</h3><span>{fillers ? `${fillers.count} fillers · ${fillers.pauses} long pauses` : 'No transcript'}</span></div>
        {fillers && <p className="note">{fillers.count} fillers · {fillers.pauses} long pauses found · {fillers.language}</p>}
        <div className="seg" role="group" aria-label="Filler level">
          {FILLER_LEVELS.map((l) => <button key={l.id} type="button" aria-pressed={config.fillerLevel === l.id} onClick={() => onConfig({ fillerLevel: l.id as FillerLevel })}>{l.name}</button>)}
        </div>
        <p className="note">{FILLER_LEVELS.map((l) => l.sub).join(' ')}</p>
        <div className="grid2">
          <button type="button" className="btn btn--accent" disabled={!fillers || fillers.count + fillers.pauses === 0} onClick={onRemoveAll}>Remove all{fillers ? ` (${fillers.count} + ${fillers.pauses})` : ''}</button>
          <button type="button" className="btn btn--ghost" disabled={!fillers} onClick={() => onAction('editTranscript')}>Review one by one</button>
        </div>
        {!fillers && <p className="note">Generate a transcript in Captions first.</p>}
      </section>

      <section className="sec">
        <div className="hd"><h3>Voiceover</h3><span>{voiceOverCount ? `${voiceOverCount} on the track` : 'None yet'}</span></div>
        <div className="seg" role="group" aria-label="Voiceover kind">
          <button type="button" aria-pressed={voKind === 'record'} onClick={() => onVoKind('record')}>Record</button>
          <button type="button" aria-pressed={voKind === 'ai'} onClick={() => onVoKind('ai')}>AI</button>
        </div>
        {voKind === 'ai' ? (
          <section className="card card--ai">
            <label className="field--stack"><span>Voice</span>
              <select className="input" value={aiVoiceId} onChange={(e) => { if (e.target.value === 'clone') return; setAiVoiceId(e.target.value) }}>
                {AI_VOICES.map((v) => <option key={v.id} value={v.id}>{v.name} · {v.sub}</option>)}
                <option value="clone" disabled title={AI_CLONE_UNAVAILABLE}>Clone my voice…</option>
              </select>
            </label>
            <textarea className="input input--area" rows={3} maxLength={AI_TEXT_MAX} placeholder={aiKeySet ? AI_PLACEHOLDER : AI_NO_KEY} value={aiText} disabled={!aiKeySet} onChange={(e) => setAiText(e.target.value)} />
            <div className="row--ai">
              {aiKeySet ? (
                <button type="button" className="btn btn--accent" disabled={aiGenerating || trimAiText(aiText).length === 0} onClick={() => onGenerateAi(aiText, aiVoiceId)}>{aiGenerating ? 'Generating…' : generateLabel(aiText)}</button>
              ) : (
                <button type="button" className="btn btn--accent" onClick={onOpenSettings}>Open Settings</button>
              )}
              <small className="muted">{AI_NOTE}</small>
            </div>
          </section>
        ) : (
          <section className="card">
            <small className="muted">Records your microphone from the playhead while the video plays muted. The clip lands on the Voiceovers track.</small>
            <button type="button" className="btn btn--ghost" onClick={() => onAction('recordVoiceover')}><Icon name="audio" size={14} />Record voiceover</button>
          </section>
        )}
        <section className="card">
          <label className="toggle"><span><b>Podcast audio mode</b><small>Beta. Multi-band compression and de-esser tuned for voice.</small></span><input type="checkbox" disabled={!hasMic} checked={config.microphoneMode === 'podcast'} onChange={(e) => onConfig({ microphoneMode: e.target.checked ? 'podcast' : 'off' })} /></label>
          <label className="toggle"><span><b>Duck original audio under voiceover</b><small>Lowers mic and system audio by 70% while a voiceover plays.</small></span><input type="checkbox" checked={config.duckUnderVoiceOver} onChange={(e) => onConfig({ duckUnderVoiceOver: e.target.checked })} /></label>
        </section>
      </section>
      <p className="note">The camera's look is {look.name}. Fillers removed show as cuts on the Clips track · voiceovers sit on their own track and never move with cuts.</p>
    </div>
  )
}

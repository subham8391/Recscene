import {
  applySpeedToAll,
  canApplySpeedToAll,
  canResetAll,
  hasTrim,
  isAudioMuted,
  mergeWith,
  removeTrim,
  TYPING_SPEED_MAX,
  TYPING_SPEED_MIN,
  type Clip,
  type ClipSettings,
  type TypingGroup,
  typingCardText,
  updateClip,
  VOLUME_OPTIONS
} from '@core/editor/clips'
import { CROP_ASPECTS } from '@core/editor/crop'
import { formatTimecode, formatTransport } from '@core/time'

/** The Clips board's preset row; the slider reaches the rest (0.25–24×). */
const SPEED_PRESETS = [1, 1.5, 2, 3, 4]

interface Props {
  clips: Clip[]
  clip: Clip
  index: number
  sourceDurationMs: number
  hasMic: boolean
  /** Spec 94: the system-audio slider shows only when the recording has that track. */
  hasSystemAudio: boolean
  /** Spec 95: the device-audio slider shows only for iPhone or iPad recordings. */
  hasDeviceAudio: boolean
  typing: TypingGroup[]
  /** Spec 92: the remembered suggestion speed and how to change it. */
  typingSpeed: number
  onTypingSpeed: (speed: number) => void
  clipboard: ClipSettings | null
  onClips: (clips: Clip[]) => void
  onAction: (id: string) => void
  onApplyTyping: (group: TypingGroup, speed: number) => void
  onIgnoreTyping: (group: TypingGroup) => void
  onCrop: () => void
  onCropAspect: (ratio: number | null) => void
}

/** The Clip inspector from the Clips board (specs 80–99 controls). */
export function ClipPanel({ clips, clip, index, sourceDurationMs, hasMic, hasSystemAudio, hasDeviceAudio, typing, typingSpeed, onTypingSpeed, clipboard, onClips, onAction, onApplyTyping, onIgnoreTyping, onCrop, onCropAspect }: Props): React.JSX.Element {
  const set = (patch: Partial<ClipSettings>): void => onClips(updateClip(clips, clip.id, patch))
  const trimmed = hasTrim(clips, clip.id, sourceDurationMs)
  const prev = clips[index - 1]
  const next = clips[index + 1]

  return (
    <div className="panel-body">
      <section className="sec">
        <h3>Trim</h3>
        <div className="grid2">
          <label className="field--stack"><span>Start</span><input className="input input--num" value={formatTransport(clip.sourceStartMs)} readOnly /></label>
          <label className="field--stack"><span>End</span><input className="input input--num" value={formatTransport(clip.sourceEndMs)} readOnly /></label>
        </div>
        <div className="grid2">
          <button type="button" className="btn btn--ghost" disabled={!trimmed} onClick={() => onClips(removeTrim(clips, clip.id, 'both', sourceDurationMs))}>Reset trim</button>
          <button type="button" className="btn btn--ghost" disabled={!canResetAll(clips, sourceDurationMs)} onClick={() => onAction('resetAllClips')}>Reset all cuts and trims</button>
        </div>
        <p className="note">Drag the yellow handles at either end of a clip to trim. ⌘Z undoes a trim.</p>
      </section>

      <section className="sec">
        <div className="hd"><h3>Playback speed</h3><span>{clip.speed}×</span></div>
        <input type="range" min={0.25} max={24} step={0.05} value={clip.speed} onChange={(e) => set({ speed: Number(e.target.value) })} />
        <div className="seg" role="group" aria-label="Speed presets">
          {SPEED_PRESETS.map((s) => (
            <button key={s} type="button" aria-pressed={clip.speed === s} onClick={() => set({ speed: s })}>{s}×</button>
          ))}
        </div>
        <button type="button" className="btn btn--ghost" disabled={!canApplySpeedToAll(clips, clip.id)} onClick={() => onClips(applySpeedToAll(clips, clip.id))}>Apply speed to all clips</button>
        <p className="note">{isAudioMuted(clip) ? 'Above 2× the clip’s audio is muted automatically; the audio track shows it hatched.' : 'Above 2× the clip’s audio is muted automatically; the audio track shows it hatched.'}</p>
      </section>

      {typing.map((g) => {
        const t = typingCardText(g, typingSpeed, (ms) => formatTransport(ms).slice(0, -1))
        return (
          <section key={g.startMs} className="card card--typing" aria-label="Typing detected">
            <div className="row"><span className="dot" style={{ background: 'var(--clip)' }} /><b>{t.title}</b></div>
            <small>{t.question}</small>
            <div className="typing__actions">
              <button type="button" className="btn btn--accent" onClick={() => onApplyTyping(g, typingSpeed)}>{t.button}</button>
              <button type="button" className="btn btn--ghost" onClick={() => onIgnoreTyping(g)}>Ignore</button>
            </div>
            <details className="disclosure disclosure--flat">
              <summary>Change speed…</summary>
              <label className="field--inline">Speed<input type="range" min={TYPING_SPEED_MIN} max={TYPING_SPEED_MAX} step={0.5} value={typingSpeed} aria-label="Typing speed-up" onChange={(e) => onTypingSpeed(Number(e.target.value))} /><span>{typingSpeed.toFixed(1)}×</span></label>
            </details>
          </section>
        )
      })}
      {typing.length > 1 && <button type="button" className="btn btn--ghost" onClick={() => typing.forEach((g) => onApplyTyping(g, typingSpeed))}>Apply all suggestions <kbd>⌘↩</kbd></button>}

      {(hasMic || hasSystemAudio || hasDeviceAudio) && (
        <section className="sec">
          <h3>Audio for this clip</h3>
          {hasMic && <div className="hd"><label htmlFor="vmic">Microphone</label><span>{Math.round(clip.volume * 100)}%</span></div>}
          {hasMic && <input id="vmic" type="range" min={0} max={1} step={0.01} value={clip.volume} onChange={(e) => set({ volume: Math.round(Number(e.target.value) * 10) / 10 })} list="vol-options" />}
          <datalist id="vol-options">{VOLUME_OPTIONS.map((v) => <option key={v} value={v} />)}</datalist>
          {hasSystemAudio && <div className="hd"><label htmlFor="vsys">System audio</label><span>{Math.round(clip.systemAudioVolume * 100)}%</span></div>}
          {hasSystemAudio && <input id="vsys" type="range" min={0} max={1} step={0.01} value={clip.systemAudioVolume} onChange={(e) => set({ systemAudioVolume: Math.round(Number(e.target.value) * 10) / 10 })} list="vol-options" />}
          {hasDeviceAudio && <div className="hd"><label htmlFor="vdev">External device</label><span>{Math.round((clip.externalDeviceAudioVolume ?? 1) * 100)}%</span></div>}
          {hasDeviceAudio && <input id="vdev" type="range" min={0} max={1} step={0.01} value={clip.externalDeviceAudioVolume ?? 1} onChange={(e) => set({ externalDeviceAudioVolume: Math.round(Number(e.target.value) * 10) / 10 })} list="vol-options" />}
        </section>
      )}

      <section className="card">
        <label className="toggle"><span><b>Hide cursor in this clip</b><small>Hide mouse cursor during this part of the recording.</small></span><input type="checkbox" checked={clip.hideCursor} onChange={(e) => set({ hideCursor: e.target.checked })} /></label>
        {!clip.hideCursor && (
          <label className="toggle"><span><b>Smooth cursor</b><small>Off keeps the raw cursor motion for this clip only.</small></span><input type="checkbox" checked={!clip.disableSmoothMouseMovement} onChange={(e) => set({ disableSmoothMouseMovement: !e.target.checked })} /></label>
        )}
      </section>

      <section className="sec">
        <h3>Crop</h3>
        <div className="seg" role="group" aria-label="Crop aspect ratio">
          {CROP_ASPECTS.map((a) => <button key={a.label} type="button" onClick={() => onCropAspect(a.ratio)}>{a.label}</button>)}
        </div>
        <p className="note">Arrow keys move a handle 1 px, ⇧ 10 px, ⌘ 100 px. Crop applies to the whole project, not one clip.</p>
        <button type="button" className="btn btn--ghost" onClick={onCrop}>Crop…</button>
      </section>

      <section className="grid2">
        <button type="button" className="btn btn--ghost" onClick={() => onAction('splitSliceAtCurrentTime')}>Split at playhead <kbd>C</kbd></button>
        <button type="button" className="btn btn--ghost" disabled={!next} onClick={() => onClips(mergeWith(clips, clip.id, 'next'))}>Join with next</button>
        <button type="button" className="btn btn--ghost" disabled={!prev} onClick={() => onClips(mergeWith(clips, clip.id, 'previous'))}>Join with previous</button>
        <button type="button" className="btn btn--ghost" onClick={() => onAction('rippleRemoveSlice')}>Remove till previous cut <kbd>X</kbd></button>
        <button type="button" className="btn btn--ghost" onClick={() => onAction('copyFrame')}>Copy clip settings</button>
        <button type="button" className="btn btn--ghost" disabled={!clipboard} onClick={() => onAction('paste')}>Paste settings</button>
        <button type="button" className="btn btn--ghost" disabled={clips.length <= 1} onClick={() => onAction('resetAllClips')}>Remove all clips</button>
        <button type="button" className="btn btn--ghost btn--danger" disabled={clips.length <= 1} onClick={() => onAction('removeSlice')}>Remove clip <kbd>⌫</kbd></button>
      </section>
      <p className="note">Clip {index + 1} of {clips.length} · {formatTimecode(clip.sourceStartMs)} – {formatTimecode(clip.sourceEndMs)}</p>
    </div>
  )
}

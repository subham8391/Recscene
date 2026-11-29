import { useRef } from 'react'
import type { CursorSample } from '@core/editor/camera'
import { applyLevelToAll, isAutoType, isLoupe, LOUPE_RADIUS_MAX, LOUPE_RADIUS_MIN, loupeOptionsOf, SNAP_MAX, ZOOM_MAX, ZOOM_MIN, type ZoomRange, type ZoomStyle, updateZoom } from '@core/editor/zooms'
import { Icon } from './railIcons'
import type { Project } from '@core/project'
import { formatTimecode } from '@core/time'

interface Props {
  project: Project
  zooms: ZoomRange[]
  zoom: ZoomRange
  index: number
  cursor: CursorSample[]
  screenUrl: string
  defaultZoomLevel: number
  onZooms: (zooms: ZoomRange[]) => void
  onConfig: (config: Project['config']) => void
  onDefaultLevel: (level: number) => void
  /** Spec 283: the last edited style is reused for new zooms. */
  onDefaultStyle: (style: ZoomStyle) => void
  onAction: (id: string) => void
}

/** The Zoom inspector from the Main board (specs 105–123 controls). */
export function ZoomPanel({ project, zooms, zoom, index, screenUrl, onZooms, onConfig, onDefaultLevel, onDefaultStyle, onAction }: Props): React.JSX.Element {
  const picker = useRef<HTMLDivElement>(null)
  const set = (patch: Partial<ZoomRange>): void => onZooms(updateZoom(zooms, zoom.id, patch))
  const setStyle = (patch: ZoomStyle): void => { set(patch); onDefaultStyle({ presentation: zoom.presentation, loupeOptions: zoom.loupeOptions, ...patch }) }
  const auto = isAutoType(zoom.type)
  const loupe = isLoupe(zoom)
  const loupeOptions = loupeOptionsOf(zoom)
  const midMs = (zoom.startMs + zoom.endMs) / 2
  const place = (e: React.MouseEvent): void => {
    const r = picker.current?.getBoundingClientRect()
    if (!r || e.buttons === 0) return
    set({ manualTargetPoint: { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) } })
  }

  return (
    <div className="panel-body">
      <section className="sec">
        <h3>Zoom style</h3>
        <div className="modes modes--icons" role="radiogroup" aria-label="Zoom style">
          <button type="button" role="radio" aria-checked={!loupe} className={`mode mode--icon${!loupe ? ' mode--on' : ''}`} onClick={() => setStyle({ presentation: 'screen' })}><Icon name="zoomClassic" size={22} /><b>Classic</b></button>
          <button type="button" role="radio" aria-checked={loupe} className={`mode mode--icon${loupe ? ' mode--on' : ''}`} onClick={() => setStyle({ presentation: 'loupe' })}><Icon name="loupe" size={22} /><b>Glass Loupe</b></button>
        </div>
        {loupe && (
          <>
            <div className="hd"><h3>Glass Loupe size</h3><span>{Math.round(loupeOptions.radius01 * 100)}%</span></div>
            <input type="range" min={LOUPE_RADIUS_MIN} max={LOUPE_RADIUS_MAX} step={0.01} value={loupeOptions.radius01} aria-label="Glass Loupe size" onChange={(e) => setStyle({ loupeOptions: { ...loupeOptions, radius01: Number(e.target.value) } })} />
            <p className="note">A round magnifier over the unzoomed screen, following the same target as a classic zoom.</p>
          </>
        )}
      </section>

      <section className="sec">
        <h3>Zoom position</h3>
        <div className="seg" role="group" aria-label="Zoom position">
          <button type="button" aria-pressed={auto} onClick={() => set({ type: 'follow-mouse' })}>Auto</button>
          <button type="button" aria-pressed={!auto} onClick={() => set({ type: 'manual' })}>Manual</button>
        </div>
        <p className="note">Follows the clicks in this range. Manual: drag the dot on the preview to choose what to {loupe ? 'place the loupe on' : 'zoom in on'}.</p>
        {!auto && (
          <div ref={picker} className="target" style={{ aspectRatio: `${project.recording.screen.width} / ${project.recording.screen.height}` }} onMouseDown={place} onMouseMove={place} aria-label="Drag the dot to the part of the frame to zoom into">
            <video className="target__frame" src={`${screenUrl}#t=${(midMs / 1000).toFixed(2)}`} muted preload="metadata" />
            <span className="target__dot" style={{ left: `${zoom.manualTargetPoint.x * 100}%`, top: `${zoom.manualTargetPoint.y * 100}%` }} />
          </div>
        )}
      </section>

      <section className="sec">
        <div className="hd"><h3>Zoom level</h3><span>{Math.round(zoom.zoom * 100)}%</span></div>
        <input type="range" min={ZOOM_MIN} max={ZOOM_MAX} step={0.005} value={zoom.zoom} onChange={(e) => { set({ zoom: Number(e.target.value) }); onDefaultLevel(Number(e.target.value)) }} />
        <div className="hd hd--hint" aria-hidden="true"><span>{ZOOM_MIN}×</span><span>keys 1–9 pick a level · 0 default</span><span>{ZOOM_MAX}×</span></div>
        <button type="button" className="btn btn--ghost" disabled={zooms.length < 2} onClick={() => onZooms(applyLevelToAll(zooms, zoom.id))}>Apply zoom level to all other zooms</button>
      </section>

      {auto && (
        <section className="sec">
          <div className="hd"><h3>Snap to edges</h3><span>{Math.round(zoom.snapToEdgesRatio * 100)}% of visible area</span></div>
          <input type="range" min={0} max={SNAP_MAX} step={0.01} value={zoom.snapToEdgesRatio} onChange={(e) => set({ snapToEdgesRatio: Number(e.target.value) })} />
          <p className="note">If zoom center is close to edge of recording - it will snap to it, showing a bit of background on the side.</p>
        </section>
      )}

      <section className="card">
        {!loupe && <label className="toggle"><span><b>Instant animation</b><small>Apply the zoom without any animation.</small></span><input type="checkbox" checked={zoom.hasInstantAnimation} onChange={(e) => set({ hasInstantAnimation: e.target.checked })} /></label>}
        <label className="toggle"><span><b>Enabled</b><small>Disabled zooms stay on the track but do not zoom.</small></span><input type="checkbox" checked={!zoom.isDisabled} onChange={(e) => set({ isDisabled: !e.target.checked })} /></label>
        <label className="toggle"><span><b>Always keep zoomed in</b><small>Crops the view to the output ratio and follows the cursor for the whole video.</small></span><input type="checkbox" checked={project.config.alwaysKeepZoomedIn} onChange={(e) => onConfig({ ...project.config, alwaysKeepZoomedIn: e.target.checked })} /></label>
      </section>


      <section className="grid2">
        <button type="button" className="btn btn--ghost" onClick={() => onAction('splitSliceAtCurrentTime')}>Split at playhead <kbd>C</kbd></button>
        <button type="button" className="btn btn--ghost" onClick={() => onAction('duplicateZoom')}>Duplicate</button>
        <button type="button" className="btn btn--ghost" onClick={() => onAction('copyFrame')}>Copy zoom</button>
        <button type="button" className="btn btn--ghost" onClick={() => onAction('paste')}>Paste settings</button>
        <button type="button" className="btn btn--ghost" onClick={() => onAction(zooms.some((z) => !z.isDisabled) ? 'disableAllZooms' : 'enableAllZooms')}>{zooms.some((z) => !z.isDisabled) ? 'Disable all' : 'Enable all'}</button>
        <button type="button" className="btn btn--ghost" onClick={() => onAction('restoreDefaultZooms')}>Restore default zooms</button>
        <button type="button" className="btn btn--ghost" onClick={() => onAction('removeAllZooms')}>Remove all zooms</button>
        <button type="button" className="btn btn--ghost btn--danger" onClick={() => onAction('removeSlice')}>Remove <kbd>⌫</kbd></button>
      </section>
      <p className="note">Zoom {index + 1} of {zooms.length} · {formatTimecode(zoom.startMs)} – {formatTimecode(zoom.endMs)}{zoom.isSystem ? ' · created from clicks' : ''}</p>
    </div>
  )
}

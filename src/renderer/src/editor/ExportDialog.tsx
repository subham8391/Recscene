import { useEffect, useRef, useState } from 'react'
import { outputRatio } from '@core/editor/aspect'
import { DEFAULT_SIZE_FACTOR, defaultExportSettings, estimateExport, exportSettingsFrom, formatBytes, formatSeconds, FRAME_RATES, QUALITY_OPTIONS, remainingSeconds, RESOLUTIONS, type ExportProgress, type ExportSettings, type ExportTarget } from '@core/editor/exportSettings'
import type { Project } from '@core/project'
import { formatClock } from '@core/recordingPicker'
import { runExport, type ExportInput } from './exportEngine'
import { SHARE_TARGETS, shareEstimate, shareSummary, shareTarget, shareTargetFor } from '@core/editor/shareTargets'
import { checksHeading, type Check } from '@core/editor/checks'
import { Icon } from './railIcons'

interface Props {
  input: ExportInput
  durationMs: number
  /** "Auto (16:9)", for the summary line. */
  aspect: string
  counts: { zooms: number; masks: number; layouts: number }
  /** The current frame as PNG bytes, for the preview thumbnail. */
  thumbnail: (height?: number) => Promise<ArrayBuffer>
  onClose: () => void
  onNotice: (message: string) => void
  /** Spec S1: the checks for the chosen target, and the fix for one. */
  checksFor: (target: Parameters<typeof shareEstimate>[0]['id'], settings: ExportSettings) => Check[]
  onFixCheck: (check: Check) => void
}

/** Short quality copy from the Export board; the long descriptions stay in the settings model. */
const QUALITY_COPY: Record<string, { name: string; sub: string }> = {
  web: { name: 'Web', sub: 'Plays directly on websites. Compression slightly visible.' },
  medium: { name: 'Medium', sub: 'Good for sharing on social media.' },
  high: { name: 'High', sub: 'Highest quality, best for further editing.' }
}

const FORMATS: { id: ExportSettings['format']; name: string; sub: string }[] = [
  { id: 'mp4', name: 'MP4', sub: 'H.264 · plays everywhere' },
  { id: 'gif', name: 'GIF', sub: 'Plays once · large' },
  { id: 'webm', name: 'WebM', sub: 'VP9 · for the web' },
  { id: 'prores', name: 'ProRes', sub: '422 HQ · for editing' }
]

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`

/** The Export & share dialog from the Export board (specs 233–237, 240–241, 245, 247–248). */
export function ExportDialog({ input, durationMs, aspect, counts, thumbnail, onClose, onNotice, checksFor, onFixCheck }: Props): React.JSX.Element {
  const [settings, setSettings] = useState<ExportSettings | null>(null)
  const [progress, setProgress] = useState<ExportProgress | null>(null)
  const [now, setNow] = useState(() => 0)
  const [renderFps, setRenderFps] = useState(20)
  /** Dogfood 2026-12-12: the share of the target bitrate this Mac's exports have used; learned by main after each export. */
  const [sizeFactor, setSizeFactor] = useState(DEFAULT_SIZE_FACTOR)
  const [thumb, setThumb] = useState<string | null>(null)
  /** Spec 266: Settings › Advanced › Debug exports. */
  const [debug, setDebug] = useState(false)
  const [showPassed, setShowPassed] = useState(false)
  /** A coral check is said once in the status line; the next Export goes ahead. */
  const [acknowledged, setAcknowledged] = useState<string | null>(null)
  const abort = useRef<AbortController | null>(null)
  const project: Project = input.project
  const crop = project.config.recordingCrop
  const rec = project.recording.screen
  const ratio = outputRatio(project.config.defaultOutputAspectRatio, crop ? { width: rec.width * crop.width, height: rec.height * crop.height } : rec, project.config.backgroundPaddingRatio)
  const busy = progress !== null && progress.phase !== 'done' && progress.phase !== 'cancelled' && progress.phase !== 'failed'

  useEffect(() => {
    void window.recscene.prefs.get().then((raw) => setDebug(raw['enableExportDebugWindow'] === true))
  }, [])

  useEffect(() => {
    void window.recscene.export.settings().then((s) => { setSettings(exportSettingsFrom(s.last ?? s.defaults ?? undefined)); if (typeof s.sizeFactor === 'number') setSizeFactor(s.sizeFactor) })
  }, [])

  useEffect(() => {
    let url: string | null = null
    thumbnail()
      .then((png) => {
        url = URL.createObjectURL(new Blob([png], { type: 'image/png' }))
        setThumb(url)
      })
      .catch(() => setThumb(null))
    return () => {
      if (url) URL.revokeObjectURL(url)
    }
  }, [thumbnail])

  useEffect(() => {
    if (!busy) return
    const id = window.setInterval(() => setNow(Date.now()), 500)
    return () => window.clearInterval(id)
  }, [busy])

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && !busy) onClose()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [busy, onClose])

  const update = (patch: Partial<ExportSettings>): void => {
    setSettings((prev) => {
      // Spec S4: a hand-picked height leaves a fixed frame; the other controls keep it.
      const next = { ...(prev ?? defaultExportSettings), ...('height' in patch && !('frame' in patch) ? { frame: null } : {}), ...patch }
      void window.recscene.export.saveSettings(next, false)
      return next
    })
  }

  const start = async (target: ExportTarget): Promise<void> => {
    if (!settings) return
    const blocking = checksFor(shareTargetFor(settings), settings).find((c) => c.level === 'show')
    if (blocking && acknowledged !== blocking.text) { setAcknowledged(blocking.text); return }
    const controller = new AbortController()
    abort.current = controller
    try {
      const result = await runExport(input, settings, target, (p) => {
        setProgress(p)
        if (p.phase === 'rendering' && p.frame > 0) setRenderFps(Math.max(1, (p.frame / Math.max(1, Date.now() - p.startedAt)) * 1000))
      }, controller.signal)
      if (result && shareTarget(shareTargetFor(settings)).poster && settings.frame && target !== 'clipboard') {
        try { await window.recscene.export.poster(result.path, await thumbnail(settings.frame.height)) } catch { /* the movie is there; the poster is a bonus */ }
      }
      if (result) onNotice(target === 'clipboard' ? 'Copied to clipboard' : `Export completed · ${result.path}`)
      else if (!controller.signal.aborted) setProgress(null)
    } catch (e) {
      onNotice(e instanceof Error ? e.message : String(e))
    } finally {
      abort.current = null
    }
  }

  const remaining = progress ? remainingSeconds(progress, now) : null

  // The stored settings arrive asynchronously; the controls wait for them so a click never gets overwritten.
  if (!settings) {
    return (
      <div className="cmd__backdrop" onMouseDown={onClose}>
        <div role="dialog" aria-label="Export" className="export" onMouseDown={(e) => e.stopPropagation()}><p className="muted" style={{ padding: 20 }}>Loading export settings…</p></div>
      </div>
    )
  }
  const estimate = estimateExport(settings, durationMs, ratio, renderFps, sizeFactor)
  const chosenTarget = shareTargetFor(settings)
  const checks = checksFor(chosenTarget, settings)
  const open = checks.filter((c) => c.level !== 'ok')
  const passed = checks.filter((c) => c.level === 'ok')
  const isGif = settings.format === 'gif'
  const isProRes = settings.format === 'prores'
  const sizeWord = settings.frame ? `${settings.frame.width} × ${settings.frame.height}` : settings.height === 2160 ? '4K' : `${settings.height}p`
  const outputLine = isGif ? `GIF · ${sizeWord} · ${settings.fps} fps` : settings.format === 'webm' ? `WebM · ${sizeWord} · ${settings.fps} fps · ${QUALITY_COPY[settings.quality]?.name ?? settings.quality}` : isProRes ? `ProRes 422 HQ · ${sizeWord} · ${settings.fps} fps` : `MP4 · ${sizeWord} · ${settings.fps} fps · ${QUALITY_COPY[settings.quality]?.name ?? settings.quality}`
  const showing = progress && progress.phase !== 'cancelled' ? progress : null
  const pct = showing ? Math.round((showing.frame / Math.max(1, showing.frames)) * 100) : 0
  const phaseLabel = showing ? (showing.phase === 'preparing' ? 'Preparing' : showing.phase === 'rendering' ? `Exporting · ${pct}%` : showing.phase === 'audio' ? 'Mixing audio' : showing.phase === 'finishing' ? 'Finishing' : showing.phase === 'done' ? 'Export completed' : 'Export failed') : ''

  return (
    <div className="cmd__backdrop" onMouseDown={() => !busy && onClose()}>
      <div role="dialog" aria-label="Export" className="export" onMouseDown={(e) => e.stopPropagation()}>
        <aside className="export__side">
          <div className="export__thumb">{thumb && <img src={thumb} alt="" />}</div>
          <div className="export__meta">
            <b>{project.name}</b>
            <span className="muted">Duration {formatClock(durationMs)} · {aspect} · {plural(counts.zooms, 'zoom')}, {plural(counts.masks, 'mask')}{counts.layouts ? `, ${plural(counts.layouts, 'layout')}` : ''}</span>
          </div>
          <dl className="export__card">
            <dt>Output</dt><dd>{outputLine}</dd>
            <dt>Estimate</dt><dd>~{formatBytes(estimate.bytes)} · about {formatSeconds(estimate.seconds)}</dd>
            <dt>Saves to</dt><dd title="Export to file asks where; the quick export widget saves here.">~/Movies/Recscene</dd>
          </dl>
          {isGif && <p className="export__gifnote">GIFs play once and stop, without audio. Output size and export time are much bigger; keep it under a minute.</p>}
          {isProRes && <p className="export__gifnote">ProRes 422 HQ in a QuickTime movie with uncompressed audio, for editing in Final Cut or Premiere. Files are large.</p>}
          <span className="tl__spacer" />
          <p className="note">Quality does not change export time. 4K takes about 4× as long as HD. Only one export runs at a time.</p>
        </aside>

        <div className="export__main">
          <div className="export__head">
            <h2>Export</h2>
            <span className="tl__spacer" />
            <button type="button" className="btn btn--ghost btn--sm" disabled={busy} onClick={() => { void window.recscene.export.saveSettings(settings, true); onNotice('These settings will be used when using quick export or exporting from the widget') }}>Use as default settings</button>
            <button type="button" className="export__close" aria-label="Close" title="Close ⎋" disabled={busy} onClick={onClose}><Icon name="close" size={14} /></button>
          </div>

          <section>
            <h3>Where is it going?</h3>
            <div className="targets" role="radiogroup" aria-label="Share target">
              {SHARE_TARGETS.map((t) => (
                <button key={t.id} type="button" role="radio" className="target" aria-checked={chosenTarget === t.id} disabled={busy} onClick={() => { if (t.settings) update(t.settings) }} title={t.settings ? `Use these settings: ${shareSummary(t.settings)}` : 'The controls below'}>
                  <span className="target__mark" aria-hidden="true">{t.mark}</span>
                  <span className="target__text"><b>{t.name}</b><small>{t.id === 'custom' && chosenTarget === 'custom' ? shareSummary(settings) : t.sub}</small></span>
                  <span className="target__size">{shareEstimate(t, settings, durationMs, ratio, sizeFactor)}</span>
                </button>
              ))}
            </div>
          </section>

          <section className="checks" aria-label="Before you export">
            <h3>Before you export <span className="muted">· {checksHeading(checks)}</span></h3>
            <div className="checks__list">
              {open.map((c) => (
                <div key={c.id} className={`check check--${c.level}`}>
                  <i className="check__dot" aria-hidden="true" />
                  <span className="check__text">{c.text}</span>
                  {c.fix && <button type="button" className="btn btn--ghost btn--sm" disabled={busy} onClick={() => onFixCheck(c)}>{c.fix.label}</button>}
                </div>
              ))}
              {showPassed && passed.map((c) => (
                <div key={c.id} className="check check--ok"><i className="check__dot" aria-hidden="true" /><span className="check__text muted">{c.text}</span></div>
              ))}
              {passed.length > 0 && <button type="button" className="disclosure__toggle" onClick={() => setShowPassed((v) => !v)}>{showPassed ? '▾' : '▸'} {showPassed ? 'Hide' : 'Show'} {passed.length} passed</button>}
            </div>
            {acknowledged && !showing && <p className="check__ack" role="status">{acknowledged} · Export again to go ahead.</p>}
          </section>

          <section>
            <h3>Format{chosenTarget === 'custom' ? '' : <span className="muted"> · edited settings move to Custom</span>}</h3>
            <div className="cards cards--2" role="radiogroup" aria-label="Export format">
              {FORMATS.map((f) => (
                <button key={f.id} type="button" role="radio" className="card-opt" aria-checked={settings.format === f.id} disabled={busy} onClick={() => update({ format: f.id })}><b>{f.name}</b><small>{f.sub}</small></button>
              ))}
            </div>
            {isGif && <label className="toggle" style={{ marginTop: 8 }}><span><b>Disable loop</b><small>Exported GIF will only play once and then stop</small></span><input type="checkbox" checked={settings.gifDisableLoop} disabled={busy} onChange={(e) => update({ gifDisableLoop: e.target.checked })} /></label>}
          </section>

          <div className="grid2">
            <section>
              <h3>Resolution</h3>
              <div className="seg" role="group" aria-label="Resolution">
                {RESOLUTIONS.map((h) => <button key={h} type="button" aria-pressed={settings.height === h} disabled={busy} onClick={() => update({ height: h })}>{h === 2160 ? '4K' : `${h}p`}</button>)}
              </div>
            </section>
            <section>
              <h3>Frame rate</h3>
              <div className="seg" role="group" aria-label="Frame rate">
                {FRAME_RATES.map((f) => <button key={f} type="button" aria-pressed={settings.fps === f} disabled={busy} onClick={() => update({ fps: f })}>{f}</button>)}
              </div>
            </section>
          </div>

          <section>
            <h3>Quality</h3>
            <div className="cards cards--3" role="radiogroup" aria-label="Quality">
              {QUALITY_OPTIONS.map((q) => (
                <button key={q.id} type="button" role="radio" className="card-opt" aria-checked={settings.quality === q.id} disabled={busy || isGif || isProRes} title={isProRes ? 'ProRes 422 HQ has one quality' : q.description} onClick={() => update({ quality: q.id })}><b>{QUALITY_COPY[q.id]?.name ?? q.label}</b><small>{QUALITY_COPY[q.id]?.sub ?? q.description}</small></button>
              ))}
            </div>
          </section>

          <section className="export__dest">
            <button type="button" className="btn btn--accent" disabled={busy} onClick={() => void start('file')}><Icon name="download" size={16} />Export to file</button>
            <button type="button" className="btn btn--ghost" disabled={busy} onClick={() => void start('clipboard')}><Icon name="copy" size={16} />Copy to clipboard</button>
            <button type="button" className="btn btn--ghost" disabled title="Shareable links come later, for premium accounts"><Icon name="link" size={16} />Shareable link</button>
          </section>
          <p className="note" style={{ margin: '-6px 0 0' }}>Shareable links come later, for premium accounts: the video is uploaded and everyone with the link can watch and comment.</p>

          {showing && (
            <div className="export__status" role="status" aria-live="polite">
              <b>{phaseLabel}</b>
              <span className="export__bar"><span style={{ width: `${pct}%` }} /></span>
              {showing.phase === 'rendering' && remaining !== null && <span className="muted">about {formatSeconds(remaining)} left</span>}
              {busy && <button type="button" className="btn btn--ghost btn--sm btn--danger" onClick={() => abort.current?.abort()}>Stop</button>}
              {showing.phase === 'done' && showing.message && <button type="button" className="btn btn--ghost btn--sm" onClick={() => void window.recscene.export.reveal(showing.message!)}>Show in Finder</button>}
              {showing.phase === 'failed' && <span className="panel__error">{showing.message}</span>}
            </div>
          )}
          {debug && showing && (
            <pre className="export__debug" aria-label="Export debug">{`frame ${showing.frame} / ${showing.frames}  ·  render ${(showing.renderMs ?? 0).toFixed(1)} ms  ·  encoder queue ${showing.queue ?? 0}  ·  ${renderFps.toFixed(1)} fps  ·  ${(now ? (now - showing.startedAt) / 1000 : 0).toFixed(1)} s`}</pre>
          )}
        </div>
      </div>
    </div>
  )
}

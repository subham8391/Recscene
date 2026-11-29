import { useEffect, useRef, useState } from 'react'
import { parseCube, applyLut, STUDIO_DEFAULTS, studioCube, type StudioParams } from '@core/editor/lut'
import { Icon } from './railIcons'

interface Props {
  onCreate: (name: string, cube: string) => void
  onClose: () => void
}

const SLIDERS: { key: keyof StudioParams; label: string; min: number; max: number }[] = [
  { key: 'warmth', label: 'Warmth', min: -1, max: 1 },
  { key: 'pop', label: 'Background pop', min: 0, max: 1 },
  { key: 'contrast', label: 'Contrast', min: -1, max: 1 },
  { key: 'intensity', label: 'Color intensity', min: -1, max: 1 }
]

/** Spec 287's Color preset studio: four sliders write a .cube into the project. */
export function LutStudio({ onCreate, onClose }: Props): React.JSX.Element {
  const [name, setName] = useState('')
  const [params, setParams] = useState<StudioParams>(STUDIO_DEFAULTS)
  const preview = useRef<HTMLCanvasElement>(null)

  // The swatch: a test gradient through the preset, so the sliders show what they do.
  useEffect(() => {
    const c = preview.current
    const ctx = c?.getContext('2d', { willReadFrequently: true })
    if (!c || !ctx) return
    const g = ctx.createLinearGradient(0, 0, c.width, 0)
    g.addColorStop(0, '#2b2d42')
    g.addColorStop(0.35, '#e0a37a')
    g.addColorStop(0.7, '#8ac6d1')
    g.addColorStop(1, '#f2f2f5')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, c.width, c.height)
    const img = ctx.getImageData(0, 0, c.width, c.height)
    applyLut(img.data, parseCube(studioCube('preview', params, 9)), 1)
    ctx.putImageData(img, 0, 0)
  }, [params])

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])

  return (
    <div className="cmd__backdrop" onMouseDown={onClose}>
      <div className="lutstudio" role="dialog" aria-label="Color preset studio" onMouseDown={(e) => e.stopPropagation()}>
        <div className="export__head">
          <h2>Color preset studio</h2>
          <span className="tl__spacer" />
          <button type="button" className="export__close" aria-label="Close" onClick={onClose}><Icon name="close" size={14} /></button>
        </div>
        <canvas ref={preview} className="lutstudio__swatch" width={320} height={56} aria-hidden="true" />
        <label className="field--stack"><span>Preset name</span><input className="input" placeholder="My preset" value={name} onChange={(e) => setName(e.target.value)} /></label>
        {SLIDERS.map((s) => (
          <div key={s.key} className="sec">
            <div className="hd"><span>{s.label}</span><span>{params[s.key].toFixed(2)}</span></div>
            <input type="range" min={s.min} max={s.max} step={0.01} value={params[s.key]} aria-label={s.label} onChange={(e) => setParams({ ...params, [s.key]: Number(e.target.value) })} onDoubleClick={() => setParams({ ...params, [s.key]: STUDIO_DEFAULTS[s.key] })} />
          </div>
        ))}
        <p className="note">Writes a 17 × 17 × 17 .cube into the project. The preview shows it exactly in the export and as tone curves in the editor.</p>
        <div className="grid2">
          <button type="button" className="btn btn--accent" onClick={() => onCreate(name.trim() || 'My preset', studioCube(name.trim() || 'My preset', params))}>Create preset</button>
          <button type="button" className="btn btn--ghost" onClick={onClose}>Cancel</button>
        </div>
      </div>
    </div>
  )
}

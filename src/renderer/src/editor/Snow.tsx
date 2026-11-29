import { useEffect, useRef } from 'react'
import { createFlakes, SNOW_START_DELAY_MS, stepFlakes, type Flake } from '@core/snow'

interface Props {
  /** True pauses the animation (an export is running). */
  paused: boolean
}

/** Spec 79: a full-window canvas of falling flakes over the editor, never over the stage's own render. */
export function Snow({ paused }: Props): React.JSX.Element {
  const canvas = useRef<HTMLCanvasElement>(null)
  const pausedRef = useRef(paused)
  useEffect(() => {
    pausedRef.current = paused
  }, [paused])
  useEffect(() => {
    const el = canvas.current
    if (!el) return
    let flakes: Flake[] = createFlakes()
    let raf = 0
    let last = 0
    let timer = 0
    const frame = (now: number): void => {
      raf = requestAnimationFrame(frame)
      const dt = last ? now - last : 0
      last = now
      if (pausedRef.current || document.hidden) return
      const dpr = window.devicePixelRatio || 1
      const w = el.clientWidth
      const h = el.clientHeight
      if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) { el.width = Math.round(w * dpr); el.height = Math.round(h * dpr) }
      flakes = stepFlakes(flakes, dt)
      const ctx = el.getContext('2d')
      if (!ctx) return
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, w, h)
      ctx.fillStyle = '#fff'
      for (const f of flakes) {
        ctx.globalAlpha = f.alpha
        ctx.beginPath()
        ctx.arc(f.x * w, f.y * h, f.radius, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.globalAlpha = 1
    }
    timer = window.setTimeout(() => { raf = requestAnimationFrame(frame) }, SNOW_START_DELAY_MS)
    return () => { window.clearTimeout(timer); cancelAnimationFrame(raf) }
  }, [])
  return <canvas ref={canvas} className="snow" aria-hidden="true" />
}

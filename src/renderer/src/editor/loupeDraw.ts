import { loupeOptionsOf, type LoupeGeometry, type ZoomRange } from '@core/editor/zooms'

export interface SourceRect {
  sx: number
  sy: number
  sw: number
  sh: number
}

/**
 * Spec 283: draws the glass loupe over an already drawn, unzoomed frame. The
 * frame occupies `box` on the canvas; `src` is the footage rectangle that
 * maps onto it (the crop). The disc shows the footage magnified around its
 * centre, with a bevel, a rim highlight, a chromatic fringe and a shadow.
 */
export function drawLoupe(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, source: CanvasImageSource, src: SourceRect, box: { x: number; y: number; width: number; height: number }, geo: LoupeGeometry, zoom: Pick<ZoomRange, 'loupeOptions'>, px = 1): void {
  const o = loupeOptionsOf(zoom)
  const cx = box.x + geo.cx
  const cy = box.y + geo.cy
  const r = geo.r
  if (r < 1) return
  // Outer shadow
  ctx.save()
  ctx.shadowColor = 'rgba(0,0,0,0.45)'
  ctx.shadowBlur = Math.max(8, r * 0.25)
  ctx.shadowOffsetY = Math.max(2, r * 0.06)
  ctx.fillStyle = 'rgba(0,0,0,0.3)'
  ctx.beginPath()
  ctx.arc(cx, cy, r, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
  // Magnified footage, clipped to the disc
  ctx.save()
  ctx.beginPath()
  ctx.arc(cx, cy, r, 0, Math.PI * 2)
  ctx.clip()
  const m = geo.magnification
  ctx.translate(cx - (cx - box.x) * m, cy - (cy - box.y) * m)
  ctx.scale(m, m)
  ctx.drawImage(source, src.sx, src.sy, src.sw, src.sh, box.x, box.y, box.width, box.height)
  ctx.restore()
  if (!o.hasGlassOptics) return
  // Inner bevel: darkens towards the rim over bevelRatio of the radius
  ctx.save()
  ctx.beginPath()
  ctx.arc(cx, cy, r, 0, Math.PI * 2)
  ctx.clip()
  const bevel = ctx.createRadialGradient(cx, cy, r * (1 - o.bevelRatio), cx, cy, r)
  bevel.addColorStop(0, 'rgba(0,0,0,0)')
  bevel.addColorStop(1, 'rgba(0,0,0,0.38)')
  ctx.fillStyle = bevel
  ctx.fillRect(cx - r, cy - r, r * 2, r * 2)
  // A soft highlight on the upper left of the glass
  const shine = ctx.createRadialGradient(cx - r * 0.35, cy - r * 0.35, 0, cx - r * 0.35, cy - r * 0.35, r * 0.9)
  shine.addColorStop(0, 'rgba(255,255,255,0.14)')
  shine.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = shine
  ctx.fillRect(cx - r, cy - r, r * 2, r * 2)
  ctx.restore()
  // Chromatic fringe just inside the rim, then the rim itself
  const fringe = Math.max(0.5, 1.2 * px) * o.chromaticAberration
  if (fringe > 0.2) {
    ctx.save()
    ctx.lineWidth = fringe
    ctx.strokeStyle = 'rgba(255,60,60,0.28)'
    ctx.beginPath()
    ctx.arc(cx, cy, r - fringe * 1.5, 0, Math.PI * 2)
    ctx.stroke()
    ctx.strokeStyle = 'rgba(60,120,255,0.28)'
    ctx.beginPath()
    ctx.arc(cx, cy, r - fringe * 0.5, 0, Math.PI * 2)
    ctx.stroke()
    ctx.restore()
  }
  ctx.save()
  ctx.lineWidth = Math.max(1, 1.5 * px)
  ctx.strokeStyle = 'rgba(255,255,255,0.75)'
  ctx.beginPath()
  ctx.arc(cx, cy, r - ctx.lineWidth / 2, 0, Math.PI * 2)
  ctx.stroke()
  ctx.lineWidth = Math.max(1, px)
  ctx.strokeStyle = 'rgba(0,0,0,0.5)'
  ctx.beginPath()
  ctx.arc(cx, cy, r + ctx.lineWidth / 2, 0, Math.PI * 2)
  ctx.stroke()
  ctx.restore()
}

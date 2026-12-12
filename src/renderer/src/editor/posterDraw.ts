import { outputRatio } from '@core/editor/aspect'
import { screenLayout, withAlpha } from '@core/editor/background'
import type { Project } from '@core/project'

/**
 * Spec S3: the poster frame as a small composed still: the footage at the
 * poster time inside the project's background, padding and corners. Zooms,
 * masks and the camera are left out on purpose; the still has to be cheap
 * and never move the playhead.
 */
export async function drawPoster(project: Project, screenUrl: string, assetsUrl: string, backgroundImageUrl: string | null, sourceMs: number, height: number): Promise<ArrayBuffer> {
  const v = document.createElement('video')
  v.crossOrigin = 'anonymous'
  v.muted = true
  v.preload = 'auto'
  v.src = screenUrl
  await new Promise<void>((resolve, reject) => {
    v.onloadedmetadata = () => resolve()
    v.onerror = () => reject(new Error('Video failed to load'))
  })
  v.currentTime = Math.min(Math.max(0, v.duration - 0.05), Math.max(0, sourceMs / 1000))
  await new Promise<void>((resolve, reject) => {
    v.onseeked = () => resolve()
    v.onerror = () => reject(new Error('Video failed to seek'))
  })
  const rec = project.recording.screen
  const crop = project.config.recordingCrop
  const cropped = crop ? { width: rec.width * crop.width, height: rec.height * crop.height } : rec
  const ratio = outputRatio(project.config.defaultOutputAspectRatio, cropped, project.config.backgroundPaddingRatio)
  const canvas = document.createElement('canvas')
  canvas.height = height
  canvas.width = Math.round(height * ratio)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('No canvas')
  const bg = project.config
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  if (bg.backgroundType === 'color') {
    ctx.fillStyle = bg.backgroundColor
    ctx.fillRect(0, 0, canvas.width, canvas.height)
  } else if (bg.backgroundType === 'gradient') {
    const g = bg.backgroundGradient
    const grad = ctx.createLinearGradient(g.start.x * canvas.width, g.start.y * canvas.height, g.end.x * canvas.width, g.end.y * canvas.height)
    for (const stop of g.stops) grad.addColorStop(Math.max(0, Math.min(1, stop.at)), stop.color)
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, canvas.width, canvas.height)
  } else {
    const url = bg.backgroundType === 'image' ? backgroundImageUrl : `${assetsUrl}/backgrounds/${bg.backgroundSystemName}.svg`
    const img = url ? await new Promise<HTMLImageElement | null>((resolve) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => resolve(i); i.onerror = () => resolve(null); i.src = url }) : null
    if (img) {
      const s = Math.max(canvas.width / img.width, canvas.height / img.height)
      ctx.drawImage(img, (canvas.width - img.width * s) / 2, (canvas.height - img.height * s) / 2, img.width * s, img.height * s)
    }
  }
  const scale = canvas.width / 1920
  const lay = screenLayout({ width: canvas.width, height: canvas.height }, cropped, bg.backgroundPaddingRatio, bg.insetPadding, scale)
  const rad = bg.windowBorderRadius * scale
  if (lay.outer.width > lay.screen.width || lay.outer.height > lay.screen.height) {
    ctx.fillStyle = withAlpha(bg.insetColor, bg.insetAlpha)
    ctx.beginPath()
    ctx.roundRect(lay.outer.x, lay.outer.y, lay.outer.width, lay.outer.height, rad + Math.max(0, lay.screen.x - lay.outer.x))
    ctx.fill()
  }
  ctx.save()
  ctx.beginPath()
  ctx.roundRect(lay.screen.x, lay.screen.y, lay.screen.width, lay.screen.height, rad)
  ctx.clip()
  const sx = crop ? crop.x * v.videoWidth : 0
  const sy = crop ? crop.y * v.videoHeight : 0
  const sw = crop ? crop.width * v.videoWidth : v.videoWidth
  const sh = crop ? crop.height * v.videoHeight : v.videoHeight
  ctx.drawImage(v, sx, sy, sw, sh, lay.screen.x, lay.screen.y, lay.screen.width, lay.screen.height)
  ctx.restore()
  v.removeAttribute('src')
  v.load()
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('Could not encode the poster')
  return blob.arrayBuffer()
}

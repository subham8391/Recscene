import type { Crop } from '@core/editor/faceTrack'

type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D

/**
 * Spec 285: composites the webcam through its person matte into `ctx` at
 * (0, 0, width, height). Both sources are drawn with the same crop and
 * mirroring; the matte is softened by `blurPx` and pulled in by `insetPx`
 * (a minimum over four shifted copies), then keeps only the person's pixels.
 */
export function drawCutout(ctx: Ctx2D, camera: CanvasImageSource, matte: CanvasImageSource, source: { width: number; height: number }, matteSize: { width: number; height: number }, crop: Crop, box: { width: number; height: number }, options: { mirror: boolean; filter: string; blurPx: number; insetPx: number }): void {
  const { width, height } = box
  const sw = crop.width * source.width
  const sh = crop.height * source.height
  const scale = Math.max(width / sw, height / sh)
  const dw = sw * scale
  const dh = sh * scale
  const dx = (width - dw) / 2
  const dy = (height - dh) / 2
  const place = (c: Ctx2D, img: CanvasImageSource, size: { width: number; height: number }): void => {
    c.save()
    if (options.mirror) { c.translate(width, 0); c.scale(-1, 1) }
    c.drawImage(img, crop.x * size.width, crop.y * size.height, crop.width * size.width, crop.height * size.height, dx, dy, dw, dh)
    c.restore()
  }
  // the mask
  const mask = new OffscreenCanvas(Math.max(1, Math.round(width)), Math.max(1, Math.round(height)))
  const mctx = mask.getContext('2d')
  if (!mctx) return
  mctx.filter = options.blurPx > 0.3 ? `blur(${options.blurPx.toFixed(1)}px)` : 'none'
  place(mctx, matte, matteSize)
  mctx.filter = 'none'
  if (options.insetPx > 0.3) {
    const d = options.insetPx
    const copy = new OffscreenCanvas(mask.width, mask.height)
    copy.getContext('2d')?.drawImage(mask, 0, 0)
    mctx.globalCompositeOperation = 'darken'
    for (const [ox, oy] of [[d, 0], [-d, 0], [0, d], [0, -d]] as const) mctx.drawImage(copy, ox, oy)
    mctx.globalCompositeOperation = 'source-over'
  }
  // the helper writes a luminance matte, so its brightness becomes the alpha
  const img = mctx.getImageData(0, 0, mask.width, mask.height)
  const px = img.data
  for (let i = 0; i < px.length; i += 4) px[i + 3] = px[i] ?? 0
  mctx.putImageData(img, 0, 0)
  // the camera, kept where the mask is bright
  ctx.save()
  ctx.filter = options.filter || 'none'
  place(ctx, camera, source)
  ctx.filter = 'none'
  ctx.globalCompositeOperation = 'destination-in'
  ctx.drawImage(mask, 0, 0)
  ctx.restore()
}

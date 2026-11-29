import { regionDifference, regionPixels, sampleTimes, shiftTimes, type ShiftSample } from '@core/editor/maskShift'
import type { Mask } from '@core/editor/masks'

/**
 * Spec 197: samples the recording inside a mask's range on a hidden video and
 * returns the source times where the content under the mask moved. Runs in
 * the background between edits; `signal` cancels it.
 */
export async function detectMaskShifts(screenUrl: string, mask: Mask, recording: { width: number; height: number }, signal: AbortSignal): Promise<number[]> {
  const video = document.createElement('video')
  video.muted = true
  video.preload = 'auto'
  video.crossOrigin = 'anonymous'
  video.src = screenUrl
  await new Promise<void>((resolve, reject) => {
    video.onloadedmetadata = () => resolve()
    video.onerror = () => reject(new Error('Could not open the recording'))
  })
  const px = regionPixels(mask.region, { width: video.videoWidth || recording.width, height: video.videoHeight || recording.height })
  const canvas = document.createElement('canvas')
  canvas.width = px.dw
  canvas.height = px.dh
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return []
  const samples: ShiftSample[] = []
  let previous: Uint8ClampedArray | null = null
  for (const timeMs of sampleTimes(mask)) {
    if (signal.aborted) return []
    await new Promise<void>((resolve) => {
      video.onseeked = () => resolve()
      video.currentTime = timeMs / 1000
    })
    if (signal.aborted) return []
    ctx.drawImage(video, px.sx, px.sy, px.sw, px.sh, 0, 0, px.dw, px.dh)
    const data = ctx.getImageData(0, 0, px.dw, px.dh).data
    samples.push({ timeMs, diff: previous ? regionDifference(previous, data) : 0 })
    previous = data
    await new Promise((r) => setTimeout(r, 0))
  }
  video.removeAttribute('src')
  video.load()
  console.debug(`mask shift ${mask.id}: ${samples.map((s) => `${s.timeMs}:${s.diff.toFixed(3)}`).join(' ')}`)
  return shiftTimes(samples)
}

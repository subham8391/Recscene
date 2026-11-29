/**
 * Face tracking (Camera board; spec 287's enableFaceTracking): the helper
 * finds the face in camera.mov at 5 fps on device; the editor keeps that face
 * centred by showing a smaller, moving part of the webcam frame.
 */
import type { Point } from '../project'

export interface FaceSample {
  timeMs: number
  /** Fractions of the camera frame, top-left origin. */
  x: number
  y: number
  width: number
  height: number
}

export interface Crop {
  x: number
  y: number
  width: number
  height: number
}

/** How much closer the tracked view sits than the plain one. */
export const TRACK_ZOOM = 1.3
/** The face sits this much above the middle of the view (fraction of the view's height). */
export const TRACK_HEADROOM = 0.08
/** A sample older than this does not count as the face being there. */
export const FACE_MAX_GAP_MS = 600
/** Time constant of the follow, ms. */
export const FOLLOW_TAU_MS = 300

/** The centre of the nearest face sample to `timeMs`, or null when the face was not seen around then. */
export function faceAt(samples: readonly FaceSample[], timeMs: number, maxGapMs = FACE_MAX_GAP_MS): Point | null {
  let best: FaceSample | null = null
  for (const s of samples) {
    if (!best || Math.abs(s.timeMs - timeMs) < Math.abs(best.timeMs - timeMs)) best = s
  }
  if (!best || Math.abs(best.timeMs - timeMs) > maxGapMs) return null
  return { x: best.x + best.width / 2, y: best.y + best.height / 2 }
}

/** Moves the followed point towards the target with an exponential approach. */
export function followFace(prev: Point | null, target: Point, dtMs: number, tauMs = FOLLOW_TAU_MS): Point {
  if (!prev) return target
  const k = 1 - Math.exp(-Math.max(0, dtMs) / tauMs)
  return { x: prev.x + (target.x - prev.x) * k, y: prev.y + (target.y - prev.y) * k }
}

/** A crop `zoom` times smaller than `cover`, centred on the face with headroom, kept inside `cover`. */
export function trackedCrop(cover: Crop, face: Point, zoom = TRACK_ZOOM): Crop {
  const width = cover.width / zoom
  const height = cover.height / zoom
  const cx = face.x
  const cy = face.y + TRACK_HEADROOM * height
  const x = Math.min(cover.x + cover.width - width, Math.max(cover.x, cx - width / 2))
  const y = Math.min(cover.y + cover.height - height, Math.max(cover.y, cy - height / 2))
  return { x, y, width, height }
}

/**
 * How a cover-fitted video element shows `crop` out of `cover`: its size as a
 * multiple of the box and its offset as fractions of the box (negative moves
 * it up and left). `mirror` accounts for the element being flipped.
 */
export function cropToView(cover: Crop, crop: Crop, mirror = false): { scale: number; left: number; top: number } {
  const scale = cover.width / Math.max(1e-6, crop.width)
  const fx = (crop.x - cover.x) / cover.width
  const fy = (crop.y - cover.y) / cover.height
  const left = mirror ? -(1 - fx - 1 / scale) * scale : -fx * scale
  return { scale, left, top: -fy * scale }
}

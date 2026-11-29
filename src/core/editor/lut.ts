/**
 * Spec 287's custom colour: .cube 3D LUTs imported into the bundle and the
 * LUT studio that writes one from four sliders. Looks stay colour filters;
 * a LUT is exact in the export and approximated by per-channel curves in
 * the preview.
 */

export interface Lut3D {
  size: number
  /** size³ × 3 floats, red fastest, 0–1. */
  data: Float32Array
  title: string
}

export const LUT_PARSE_ERROR = 'Failed to parse LUT'
export const LUT_TOO_SMALL = 'a LUT needs at least 2 texels per edge'
export const LUT_PREFIX = 'cube:'

export const isCustomLut = (id: string): boolean => id.startsWith(LUT_PREFIX)
/** The bundle file a custom look id points at. */
export const customLutFile = (id: string): string => id.slice(LUT_PREFIX.length)
export const customLutId = (file: string): string => `${LUT_PREFIX}${file}`

/** "lut-my-preset.cube": a file name inside the bundle from a user-facing name. */
export function lutFileName(name: string): string {
  const slug = name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'preset'
  return `lut-${slug}.cube`
}

/** The name shown for a custom look: the file without "lut-" and ".cube", dashes as spaces. */
export function customLutName(id: string): string {
  return customLutFile(id).replace(/^lut-/, '').replace(/\.cube$/, '').replace(/-+/g, ' ')
}

/** Parses a .cube file (Adobe/Resolve format): TITLE, LUT_3D_SIZE, DOMAIN_MIN/MAX and size³ RGB rows. */
export function parseCube(text: string): Lut3D {
  let size = 0
  let title = ''
  let min = [0, 0, 0]
  let max = [1, 1, 1]
  const rows: number[] = []
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    const upper = line.toUpperCase()
    if (upper.startsWith('TITLE')) { title = line.slice(5).trim().replace(/^"|"$/g, ''); continue }
    if (upper.startsWith('LUT_3D_SIZE')) { size = Number(line.split(/\s+/)[1]); continue }
    if (upper.startsWith('LUT_1D_SIZE')) throw new Error(`${LUT_PARSE_ERROR}: 1D LUTs are not supported`)
    if (upper.startsWith('DOMAIN_MIN')) { min = line.split(/\s+/).slice(1, 4).map(Number); continue }
    if (upper.startsWith('DOMAIN_MAX')) { max = line.split(/\s+/).slice(1, 4).map(Number); continue }
    const parts = line.split(/\s+/).map(Number)
    if (parts.length < 3 || parts.slice(0, 3).some((n) => !Number.isFinite(n))) throw new Error(`${LUT_PARSE_ERROR}: unexpected line "${line.slice(0, 20)}"`)
    rows.push(parts[0]!, parts[1]!, parts[2]!)
  }
  if (!Number.isInteger(size) || size < 2) throw new Error(size > 0 ? `${LUT_PARSE_ERROR}: ${LUT_TOO_SMALL}` : `${LUT_PARSE_ERROR}: no LUT_3D_SIZE`)
  if (rows.length !== size * size * size * 3) throw new Error(`${LUT_PARSE_ERROR}: expected ${size * size * size} rows, found ${rows.length / 3}`)
  const data = new Float32Array(rows.length)
  for (let i = 0; i < rows.length; i += 1) {
    const c = i % 3
    const span = (max[c] ?? 1) - (min[c] ?? 0) || 1
    data[i] = Math.min(1, Math.max(0, (rows[i]! - (min[c] ?? 0)) / span))
  }
  return { size, data, title }
}

/** Trilinear lookup of one colour (0–1 each). */
export function sampleLut(lut: Lut3D, r: number, g: number, b: number): [number, number, number] {
  const n = lut.size
  const at = (ri: number, gi: number, bi: number, c: number): number => lut.data[((bi * n + gi) * n + ri) * 3 + c]!
  const fr = Math.min(1, Math.max(0, r)) * (n - 1)
  const fg = Math.min(1, Math.max(0, g)) * (n - 1)
  const fb = Math.min(1, Math.max(0, b)) * (n - 1)
  const r0 = Math.floor(fr), g0 = Math.floor(fg), b0 = Math.floor(fb)
  const r1 = Math.min(n - 1, r0 + 1), g1 = Math.min(n - 1, g0 + 1), b1 = Math.min(n - 1, b0 + 1)
  const tr = fr - r0, tg = fg - g0, tb = fb - b0
  const out: [number, number, number] = [0, 0, 0]
  for (let c = 0; c < 3; c += 1) {
    const c00 = at(r0, g0, b0, c) * (1 - tr) + at(r1, g0, b0, c) * tr
    const c10 = at(r0, g1, b0, c) * (1 - tr) + at(r1, g1, b0, c) * tr
    const c01 = at(r0, g0, b1, c) * (1 - tr) + at(r1, g0, b1, c) * tr
    const c11 = at(r0, g1, b1, c) * (1 - tr) + at(r1, g1, b1, c) * tr
    const c0 = c00 * (1 - tg) + c10 * tg
    const c1 = c01 * (1 - tg) + c11 * tg
    out[c] = c0 * (1 - tb) + c1 * tb
  }
  return out
}

/** Applies the LUT to RGBA pixels in place, mixed towards the original by intensity (0–1). */
export function applyLut(rgba: Uint8ClampedArray, lut: Lut3D, intensity = 1): void {
  const t = Math.min(1, Math.max(0, intensity))
  if (t <= 0) return
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    const [r, g, b] = sampleLut(lut, rgba[i]! / 255, rgba[i + 1]! / 255, rgba[i + 2]! / 255)
    rgba[i] = Math.round(rgba[i]! * (1 - t) + r * 255 * t)
    rgba[i + 1] = Math.round(rgba[i + 1]! * (1 - t) + g * 255 * t)
    rgba[i + 2] = Math.round(rgba[i + 2]! * (1 - t) + b * 255 * t)
  }
}

/**
 * The preview's approximation: per-channel curves sampled along the grey
 * ramp (`steps` points each, 0–1), for an SVG feComponentTransfer table.
 * Tone and tint survive; hue twists do not. Mixed by intensity.
 */
export function lutCurves(lut: Lut3D, intensity = 1, steps = 33): { r: number[]; g: number[]; b: number[] } {
  const t = Math.min(1, Math.max(0, intensity))
  const r: number[] = [], g: number[] = [], b: number[] = []
  for (let i = 0; i < steps; i += 1) {
    const v = i / (steps - 1)
    const [lr, lg, lb] = sampleLut(lut, v, v, v)
    r.push(v + (lr - v) * t)
    g.push(v + (lg - v) * t)
    b.push(v + (lb - v) * t)
  }
  return { r, g, b }
}

export const tableValues = (curve: number[]): string => curve.map((v) => (Math.round(v * 10000) / 10000).toString()).join(' ')

export interface StudioParams {
  /** −1…1: blue to orange. */
  warmth: number
  /** 0…1: a mild S-curve that lifts midtone contrast. */
  pop: number
  /** −1…1. */
  contrast: number
  /** −1…1: saturation. */
  intensity: number
}

export const STUDIO_DEFAULTS: StudioParams = { warmth: 0, pop: 0.2, contrast: 0.25, intensity: 0.15 }
export const STUDIO_COMMENT = 'Custom color preset created in Recscene.'

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v))

/** One colour through the studio's sliders. */
export function studioColor(p: StudioParams, r: number, g: number, b: number): [number, number, number] {
  let [x, y, z] = [r, g, b]
  // contrast around middle grey
  const c = 1 + Math.min(1, Math.max(-1, p.contrast)) * 0.6
  x = (x - 0.5) * c + 0.5; y = (y - 0.5) * c + 0.5; z = (z - 0.5) * c + 0.5
  // pop: S-curve on each channel
  const k = Math.min(1, Math.max(0, p.pop)) * 0.35
  const s = (v: number): number => v + k * Math.sin(Math.PI * 2 * v) * -0.25 * (v - 0.5) * 2
  x = s(x); y = s(y); z = s(z)
  // saturation
  const sat = 1 + Math.min(1, Math.max(-1, p.intensity)) * 0.6
  const l = 0.2126 * x + 0.7152 * y + 0.0722 * z
  x = l + (x - l) * sat; y = l + (y - l) * sat; z = l + (z - l) * sat
  // warmth: red up, blue down
  const w = Math.min(1, Math.max(-1, p.warmth)) * 0.08
  x += w; z -= w
  return [clamp01(x), clamp01(y), clamp01(z)]
}

/** The .cube text for a preset. */
export function studioCube(name: string, p: StudioParams, size = 17): string {
  const lines = [`TITLE "${name.replace(/"/g, "'")}"`, `# ${STUDIO_COMMENT}`, `LUT_3D_SIZE ${size}`]
  const f = (v: number): string => v.toFixed(6)
  for (let bi = 0; bi < size; bi += 1) for (let gi = 0; gi < size; gi += 1) for (let ri = 0; ri < size; ri += 1) {
    const [r, g, b] = studioColor(p, ri / (size - 1), gi / (size - 1), bi / (size - 1))
    lines.push(`${f(r)} ${f(g)} ${f(b)}`)
  }
  return lines.join('\n') + '\n'
}

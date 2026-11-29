/* global Buffer, setTimeout */
// Round-trips 30 generated frames through the helper's ProRes encoder and the QuickTime mux.
// Usage: node scripts/prores-roundtrip.mjs [out.mov]
import { execFileSync, spawn } from 'node:child_process'
import { constants, mkdtempSync, openSync, closeSync, writeSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'

const W = 320, H = 180, FPS = 30, FRAMES = 30
const dir = mkdtempSync(join(tmpdir(), 'prores-'))
const fifo = join(dir, 'frames.fifo')
const video = join(dir, 'video.mov')
const out = process.argv[2] ?? join(dir, 'out.mov')
execFileSync('mkfifo', [fifo])
const helper = spawn('native/bin/recscene-capture', [], { stdio: ['pipe', 'pipe', 'inherit'] })
const lines = createInterface({ input: helper.stdout })
const waitFor = (event) => new Promise((resolve, reject) => {
  const on = (line) => { const e = JSON.parse(line); if (e.event === event) { lines.off('line', on); resolve(e) } else if (e.event === 'error') { lines.off('line', on); reject(new Error(e.message)) } }
  lines.on('line', on)
})
helper.stdin.write(JSON.stringify({ cmd: 'encode', pipe: fifo, width: W, height: H, fps: FPS, codec: 'prores422hq', output: video }) + '\n')
const encoded = waitFor('encoded')
let fd = -1
for (let i = 0; fd < 0; i += 1) {
  try { const probe = openSync(fifo, constants.O_WRONLY | constants.O_NONBLOCK); fd = openSync(fifo, 'w'); closeSync(probe) } catch (e) { if (e.code !== 'ENXIO' || i > 500) throw e; await new Promise((r) => setTimeout(r, 20)) }
}
const frame = Buffer.alloc(W * H * 4)
for (let f = 0; f < FRAMES; f += 1) {
  for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) { const o = (y * W + x) * 4; frame[o] = (x + f * 8) & 255; frame[o + 1] = y & 255; frame[o + 2] = 128; frame[o + 3] = 255 }
  let off = 0
  while (off < frame.length) off += writeSync(fd, frame, off, frame.length - off)
}
closeSync(fd)
const e = await encoded
console.log('encoded', e.frames, 'frames', e.durationMs, 'ms')
helper.stdin.write(JSON.stringify({ cmd: 'mux', video, audio: null, output: out, container: 'mov' }) + '\n')
const m = await waitFor('muxed')
helper.stdin.write(JSON.stringify({ cmd: 'probe', path: out }) + '\n')
const p = await waitFor('probed')
console.log('muxed', m.durationMs, 'ms; probe', p.width + 'x' + p.height, p.durationMs, 'ms ->', out)
helper.stdin.end()
if (e.frames !== FRAMES || Math.abs(p.durationMs - 1000) > 1) { console.error('ROUNDTRIP FAILED'); process.exit(1) }
console.log('ROUNDTRIP OK')

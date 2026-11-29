import { micChain, normaliseGain, type Compressor, type MicrophoneMode } from '@core/editor/audio'

type AnyContext = AudioContext | OfflineAudioContext

/**
 * Builds the microphone clean-up chain (spec 217) in any audio context:
 * high-pass → low-pass → compressor → make-up and normalisation gain.
 * Returns the input node to connect the source to and the output node.
 */
export function buildMicChain(ctx: AnyContext, mode: MicrophoneMode, peak: number | null): { input: AudioNode; output: GainNode; chainGain: number } {
  const chain = micChain(mode)
  const output = ctx.createGain()
  let head: AudioNode = output
  const compressor = (p: Compressor): DynamicsCompressorNode => {
    const c = ctx.createDynamicsCompressor()
    c.threshold.value = p.threshold
    c.ratio.value = p.ratio
    c.knee.value = p.knee
    c.attack.value = p.attack
    c.release.value = p.release
    return c
  }
  if (chain.presence) {
    const f = ctx.createBiquadFilter()
    f.type = 'highshelf'
    f.frequency.value = chain.presence.hz
    f.gain.value = chain.presence.db
    f.connect(head)
    head = f
  }
  if (chain.bands) {
    // Spec 291 Podcast: split into three bands, compress each, sum them again.
    const sum = ctx.createGain()
    sum.connect(head)
    const split = ctx.createGain()
    const low = ctx.createBiquadFilter()
    low.type = 'lowpass'
    low.frequency.value = chain.bands.lowHz
    const midLow = ctx.createBiquadFilter()
    midLow.type = 'highpass'
    midLow.frequency.value = chain.bands.lowHz
    const midHigh = ctx.createBiquadFilter()
    midHigh.type = 'lowpass'
    midHigh.frequency.value = chain.bands.highHz
    const high = ctx.createBiquadFilter()
    high.type = 'highpass'
    high.frequency.value = chain.bands.highHz
    split.connect(low).connect(compressor(chain.bands.low)).connect(sum)
    split.connect(midLow).connect(midHigh).connect(compressor(chain.bands.mid)).connect(sum)
    split.connect(high).connect(compressor(chain.bands.high)).connect(sum)
    head = split
  }
  if (chain.deEss) {
    const f = ctx.createBiquadFilter()
    f.type = 'peaking'
    f.frequency.value = chain.deEss.hz
    f.Q.value = chain.deEss.q
    f.gain.value = chain.deEss.db
    f.connect(head)
    head = f
  }
  if (chain.compressor) {
    const c = compressor(chain.compressor)
    c.connect(head)
    head = c
  }
  if (chain.lowpassHz) {
    const f = ctx.createBiquadFilter()
    f.type = 'lowpass'
    f.frequency.value = chain.lowpassHz
    f.connect(head)
    head = f
  }
  if (chain.highpassHz) {
    const f = ctx.createBiquadFilter()
    f.type = 'highpass'
    f.frequency.value = chain.highpassHz
    f.connect(head)
    head = f
  }
  const chainGain = chain.makeup * (chain.normalise && peak !== null ? normaliseGain(peak) : 1)
  output.gain.value = chainGain
  return { input: head, output, chainGain }
}

/** Highest sample magnitude of a decoded track, for normalisation. */
export function peakOf(buffer: AudioBuffer): number {
  let peak = 0
  for (let ch = 0; ch < buffer.numberOfChannels; ch += 1) {
    const data = buffer.getChannelData(ch)
    for (let i = 0; i < data.length; i += 256) {
      const v = Math.abs(data[i] ?? 0)
      if (v > peak) peak = v
    }
  }
  return peak
}

/** Spec 14: a mono copy (channels averaged) of a buffer. */
export function toMono(ctx: AnyContext, buffer: AudioBuffer): AudioBuffer {
  if (buffer.numberOfChannels === 1) return buffer
  const mono = ctx.createBuffer(1, buffer.length, buffer.sampleRate)
  const out = mono.getChannelData(0)
  for (let ch = 0; ch < buffer.numberOfChannels; ch += 1) {
    const data = buffer.getChannelData(ch)
    for (let i = 0; i < data.length; i += 1) out[i] = (out[i] ?? 0) + (data[i] ?? 0) / buffer.numberOfChannels
  }
  return mono
}

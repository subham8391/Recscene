/**
 * AI voice-overs (spec 292; Enhance board "Voiceover"): text spoken by a
 * voice from a provider the user has a key for. Pure rules: the voices the
 * board offers, text limits, the duration estimate, the request body and
 * the WAV header reader. The main process holds the key and talks to the
 * provider; only the text leaves the Mac.
 */
import type { VoiceOver } from './voiceovers'

export type AiVoiceId = 'nova' | 'atlas' | 'mira'

export interface AiVoice {
  id: AiVoiceId
  name: string
  sub: string
  /** The provider's own voice name. */
  provider: string
}

/** The board's three voices, mapped onto OpenAI's text-to-speech voices. */
export const AI_VOICES: readonly AiVoice[] = [
  { id: 'nova', name: 'Nova', sub: 'warm, neutral', provider: 'nova' },
  { id: 'atlas', name: 'Atlas', sub: 'deep', provider: 'onyx' },
  { id: 'mira', name: 'Mira', sub: 'bright', provider: 'shimmer' }
]

export const AI_TEXT_MAX = 500
export const AI_NOTE = 'Generated online. Only the text leaves your Mac.'
export const AI_NO_KEY = 'Open Settings, paste your API key and press Save.'
export const AI_PLACEHOLDER = 'Type what the voice should say at the playhead…'
export const AI_CLONE_UNAVAILABLE = 'Clone my voice… is not available with this provider.'
export const AI_KEY_SUB = 'Your own OpenAI API key, kept encrypted on this Mac. AI voice-overs send only the text you type.'
export const AI_KEY_REFUSED = 'The API key was refused. Check it in Settings › Advanced.'
export const AI_EMPTY = 'Type what the voice should say first.'
export const AI_TTS_MODEL = 'gpt-4o-mini-tts'
export const AI_TTS_URL = 'https://api.openai.com/v1/audio/speech'

export const aiVoice = (id: string): AiVoice => AI_VOICES.find((v) => v.id === id) ?? AI_VOICES[0]!

/** The text as it is sent: trimmed and cut at the limit. */
export const trimAiText = (text: string): string => text.trim().slice(0, AI_TEXT_MAX)

/** About 2.6 spoken words a second, plus a breath; shown before generating. */
export function estimateDurationMs(text: string): number {
  const words = trimAiText(text).split(/\s+/).filter(Boolean).length
  return words === 0 ? 0 : Math.round((words / 2.6) * 1000 + 300)
}

export const generateLabel = (text: string): string => (estimateDurationMs(text) > 0 ? `Generate ${(estimateDurationMs(text) / 1000).toFixed(1)} s` : 'Generate')

/** OpenAI's speech request: a WAV so the file joins the recorded voice-overs unchanged. */
export function ttsRequest(text: string, voiceId: string): { model: string; voice: string; input: string; response_format: 'wav' } {
  return { model: AI_TTS_MODEL, voice: aiVoice(voiceId).provider, input: trimAiText(text), response_format: 'wav' }
}

/** A key's shape, so an obvious paste error is caught before a request. */
export const keyLooksValid = (key: string): boolean => /^sk-[A-Za-z0-9_-]{20,}$/.test(key.trim())
export const maskKey = (key: string): string => (key.length > 8 ? `${key.slice(0, 3)}…${key.slice(-4)}` : '…')

/** Reads a RIFF WAV header; null when the bytes are not a WAV. */
export function wavDurationMs(bytes: Uint8Array): number | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const tag = (at: number): string => String.fromCharCode(bytes[at] ?? 0, bytes[at + 1] ?? 0, bytes[at + 2] ?? 0, bytes[at + 3] ?? 0)
  if (bytes.length < 44 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') return null
  let at = 12
  let byteRate = 0
  while (at + 8 <= bytes.length) {
    const id = tag(at)
    const size = view.getUint32(at + 4, true)
    if (id === 'fmt ' && at + 16 <= bytes.length) byteRate = view.getUint32(at + 16, true)
    if (id === 'data') return byteRate > 0 ? Math.round((Math.min(size, bytes.length - at - 8) / byteRate) * 1000) : null
    at += 8 + size + (size % 2)
  }
  return null
}

/** The track and panel name: recorded ones count, AI ones name their voice. */
export function voiceOverName(v: Pick<VoiceOver, 'ai'>, index: number): string {
  return v.ai ? `AI · ${aiVoice(v.ai.voiceId).name}` : `Voiceover ${index + 1}`
}

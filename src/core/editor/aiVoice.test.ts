import { describe, expect, it } from 'vitest'
import { AI_TEXT_MAX, estimateDurationMs, generateLabel, keyLooksValid, maskKey, trimAiText, ttsRequest, voiceOverName, wavDurationMs } from './aiVoice'

describe('AI voice-overs (spec 292)', () => {
  it('estimates the length and labels the button', () => {
    expect(estimateDurationMs('')).toBe(0)
    expect(estimateDurationMs('Record the screen, make it a scene.')).toBe(Math.round((7 / 2.6) * 1000 + 300))
    expect(generateLabel('')).toBe('Generate')
    expect(generateLabel('one two three')).toBe('Generate 1.5 s')
    expect(trimAiText(' x'.repeat(600))).toHaveLength(AI_TEXT_MAX)
  })
  it('builds the request on the board voices and checks keys', () => {
    expect(ttsRequest('Hello ', 'atlas')).toEqual({ model: 'gpt-4o-mini-tts', voice: 'onyx', input: 'Hello', response_format: 'wav' })
    expect(ttsRequest('Hi', 'unknown').voice).toBe('nova')
    expect(keyLooksValid('sk-abcdefghijklmnopqrstuvwxyz')).toBe(true)
    expect(keyLooksValid('hello')).toBe(false)
    expect(maskKey('sk-abcdefghijklmnop1234')).toBe('sk-…1234')
  })
  it('reads a WAV header and names items', () => {
    const header = new Uint8Array(44 + 48_000)
    const w = new DataView(header.buffer)
    const put = (at: number, s: string): void => { for (let i = 0; i < 4; i++) header[at + i] = s.charCodeAt(i) }
    put(0, 'RIFF'); put(8, 'WAVE'); put(12, 'fmt '); w.setUint32(16, 16, true); w.setUint32(28, 48_000, true); put(36, 'data'); w.setUint32(40, 48_000, true)
    expect(wavDurationMs(header)).toBe(1000)
    expect(wavDurationMs(new Uint8Array(10))).toBeNull()
    expect(voiceOverName({ ai: { voiceId: 'mira', text: 'x' } }, 3)).toBe('AI · Mira')
    expect(voiceOverName({}, 3)).toBe('Voiceover 4')
  })
})

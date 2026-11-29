import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { app, ipcMain, net } from 'electron'
import { AI_EMPTY, AI_KEY_REFUSED, AI_NO_KEY, AI_TTS_URL, keyLooksValid, maskKey, trimAiText, ttsRequest, wavDurationMs } from '@core/editor/aiVoice'
import type { ProjectService } from './project'
import { SecretStore } from './secrets'

export interface AiKeyState {
  set: boolean
  masked: string | null
}

export interface GeneratedVoiceOver {
  file: string
  url: string
  durationMs: number
  voiceId: string
  text: string
}

/**
 * Spec 292's AI voice-overs through OpenAI's speech endpoint with the user's
 * own key (DECISIONS 2026-11-29). Each generation is cached by voice and
 * text in the app data folder, then copied into the project bundle as a WAV
 * like a recorded voice-over.
 */
export class AiVoiceService {
  private readonly secrets = new SecretStore(join(app.getPath('userData'), 'secrets.json'))

  constructor(private readonly projects: ProjectService) {
    ipcMain.handle('aiVoice:key', () => this.keyState())
    ipcMain.handle('aiVoice:setKey', (_e, key: string) => this.setKey(key))
    ipcMain.handle('aiVoice:generate', (_e, text: string, voiceId: string) => this.generate(text, voiceId))
  }

  keyState(): AiKeyState {
    const key = this.secrets.get('openai')
    return { set: !!key, masked: key ? maskKey(key) : null }
  }

  setKey(key: string): AiKeyState {
    const trimmed = key.trim()
    if (trimmed && !keyLooksValid(trimmed)) throw new Error('That does not look like an OpenAI API key (they start with "sk-").')
    this.secrets.set('openai', trimmed || null)
    return this.keyState()
  }

  async generate(text: string, voiceId: string): Promise<GeneratedVoiceOver> {
    const key = this.secrets.get('openai')
    if (!key) throw new Error(AI_NO_KEY)
    const input = trimAiText(text)
    if (!input) throw new Error(AI_EMPTY)
    const body = ttsRequest(input, voiceId)
    const cacheDir = join(app.getPath('userData'), 'tts-cache')
    const cached = join(cacheDir, `${createHash('sha256').update(`${body.model}|${body.voice}|${body.input}`).digest('hex')}.wav`)
    let wav = await readFile(cached).catch(() => null)
    if (!wav) {
      const response = await net.fetch(AI_TTS_URL, { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify(body) })
      if (response.status === 401) throw new Error(AI_KEY_REFUSED)
      if (!response.ok) throw new Error(`The voice could not be generated (${response.status}). ${await response.text().then((t) => t.slice(0, 200)).catch(() => '')}`.trim())
      wav = Buffer.from(await response.arrayBuffer())
      await mkdir(cacheDir, { recursive: true })
      await writeFile(cached, wav)
    }
    const durationMs = wavDurationMs(new Uint8Array(wav.buffer, wav.byteOffset, wav.byteLength))
    if (!durationMs) throw new Error('The provider did not return a WAV file.')
    const saved = await this.projects.saveVoiceOver(wav.buffer.slice(wav.byteOffset, wav.byteOffset + wav.byteLength) as ArrayBuffer)
    return { ...saved, durationMs, voiceId, text: input }
  }
}

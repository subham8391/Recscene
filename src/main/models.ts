import { createWriteStream } from 'node:fs'
import { mkdir, rename, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { app, net } from 'electron'
import { WHISPER_MODELS, whisperModelFile, whisperModelInfo, whisperModelUrl, type WhisperModel } from '@core/editor/captions'

/**
 * Spec 205: the whisper.cpp models, downloaded once into the app's models
 * folder (~/Library/Application Support/recscene/models). A download lands
 * in a .part file first, so a broken one is never mistaken for a model.
 */
export class ModelsService {
  get folder(): string {
    return join(app.getPath('userData'), 'models')
  }

  path(model: WhisperModel): string {
    return join(this.folder, whisperModelFile(model))
  }

  /** Which models are on disk. */
  async downloaded(): Promise<Record<WhisperModel, boolean>> {
    const out = {} as Record<WhisperModel, boolean>
    for (const m of WHISPER_MODELS) out[m.id] = await stat(this.path(m.id)).then((s) => s.size > 1_000_000).catch(() => false)
    return out
  }

  /** The model's path, downloading it first when needed; `onProgress` gets 0–1. */
  async ensure(model: WhisperModel, onProgress: (value: number) => void): Promise<string> {
    const file = this.path(model)
    if (await stat(file).then((s) => s.size > 1_000_000).catch(() => false)) return file
    await mkdir(this.folder, { recursive: true })
    const part = file + '.part'
    await rm(part, { force: true })
    const response = await net.fetch(whisperModelUrl(model))
    if (!response.ok || !response.body) throw new Error(`The ${whisperModelInfo(model).name} model could not be downloaded (${response.status}). Check the connection and try again.`)
    const total = Number(response.headers.get('content-length')) || whisperModelInfo(model).bytes
    let got = 0
    const counter = new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        got += chunk.byteLength
        onProgress(Math.min(0.999, got / total))
        controller.enqueue(chunk)
      }
    })
    await pipeline(Readable.fromWeb(response.body.pipeThrough(counter) as import('node:stream/web').ReadableStream<Uint8Array>), createWriteStream(part))
    await rename(part, file)
    onProgress(1)
    return file
  }
}

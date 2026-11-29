import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { whisperLanguage, whisperModelInfo, whisperWords, type Transcript, type TranscriptMethod, type WhisperModel } from '@core/editor/captions'
import type { CaptureClient } from './capture'
import { ModelsService } from './models'
import type { ProjectService } from './project'

/** What the editor asks for when generating (specs 205–207). */
export interface GenerateOptions {
  method: TranscriptMethod
  model: WhisperModel
  prompt: string
}

/** Specs 205–207, 212: generation through the helper's on-device engines and subtitle files. */
export class CaptionsService {
  readonly models = new ModelsService()

  constructor(
    private readonly helper: () => CaptureClient,
    private readonly projects: ProjectService
  ) {
    ipcMain.handle('captions:locales', () => this.helper().speechLocales().catch(() => [] as string[]))
    ipcMain.handle('captions:generate', (_e, locale: string | null, options?: GenerateOptions) => this.generate(locale, options ?? { method: 'system', model: 'base', prompt: '' }))
    ipcMain.handle('captions:models', () => this.models.downloaded())
    ipcMain.handle('captions:export', (_e, format: 'srt' | 'vtt' | 'txt', content: string, name: string) => this.exportFile(format, content, name))
  }

  private progress(task: string, value: number): void {
    for (const w of BrowserWindow.getAllWindows()) w.webContents.send('captions:progress', { task, value })
  }

  async generate(locale: string | null, options: GenerateOptions): Promise<Transcript> {
    const current = this.projects.currentOpened
    if (!current) throw new Error('No project is open')
    const mic = current.project.recording.microphone?.file
    if (!mic) throw new Error('No microphone recorded')
    const path = join(current.projectDir, mic)
    if (options.method === 'whisper') {
      // Spec 205: the model is fetched once, then whisper.cpp runs in the helper; both report progress.
      const name = whisperModelInfo(options.model).name
      const modelPath = await this.models.ensure(options.model, (v) => this.progress(`Downloading the ${name} model`, v))
      const helper = this.helper()
      const onProgress = (task: string, value: number): void => { if (task === 'transcribing') this.progress('Transcribing on this Mac', value) }
      helper.on('progress', onProgress)
      try {
        const r = await helper.transcribeWhisper(path, modelPath, whisperLanguage(locale ?? 'auto'), options.prompt.trim() || null)
        return { language: r.language, generatedAt: new Date().toISOString(), words: whisperWords(r.words) }
      } finally {
        helper.off('progress', onProgress)
        this.progress('', 1)
      }
    }
    const r = await this.helper().transcribe(path, locale)
    return { language: r.language, generatedAt: new Date().toISOString(), words: r.words.map((w) => ({ text: w.text, startMs: Math.round(w.startMs), endMs: Math.round(w.endMs) })) }
  }

  /** Spec 212: "Where to save the transcript?", then the file is revealed in Finder. */
  async exportFile(format: 'srt' | 'vtt' | 'txt', content: string, name: string): Promise<string | null> {
    const result = await dialog.showSaveDialog({ title: 'Where to save the transcript?', defaultPath: join(app.getPath('documents'), `${name}.${format}`), filters: [{ name: format.toUpperCase(), extensions: [format] }] })
    if (result.canceled || !result.filePath) return null
    await writeFile(result.filePath, content, 'utf8')
    shell.showItemInFolder(result.filePath)
    return result.filePath
  }
}

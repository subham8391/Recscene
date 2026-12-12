import { execFile } from 'node:child_process'
import { constants as fsConstants } from 'node:fs'
import { mkdir, open, rename, rm, stat, writeFile, type FileHandle } from 'node:fs/promises'
import { promisify } from 'node:util'
import { basename, join } from 'node:path'
import { existsSync } from 'node:fs'
import { app, BrowserWindow, clipboard, ClipboardItem, dialog, ipcMain, shell } from 'electron'
import { formatExtension, learnedSizeFactor, substitutePlaceholders, targetBytes, type ExportSettings, type ExportTarget } from '@core/editor/exportSettings'
import type { HelperEvent } from '@core/captureProtocol'

const execFileAsync = promisify(execFile)
type Encoding = { fifo: string; writer: FileHandle | null; done: Promise<Extract<HelperEvent, { event: 'encoded' }>>; failed: Error | null }
import type { CaptureClient } from './capture'
import type { Preferences } from './preferences'

export interface ExportJob {
  id: string
  target: ExportTarget
  /** Final destination for a file export; for the clipboard it is the temp exports folder. */
  destination: string
  settings: ExportSettings
}

/**
 * The file side of an export (specs 233, 240–241, 245): the renderer encodes
 * video and mixes audio, streams the MP4 (or GIF) here in chunks, and the
 * helper joins the audio in. Settings persist as the last used and, when
 * asked, as the defaults for quick export.
 */
export class ExportService {
  private jobs = new Map<string, { job: ExportJob; video: FileHandle; videoPath: string; audioPath: string | null; dir: string; encoding: Encoding | null; size?: { width: number; height: number; fps: number } }>()

  constructor(
    private readonly prefs: Preferences,
    private readonly client: () => CaptureClient,
    private readonly mainWindow: () => BrowserWindow | null,
    /** Spec 256: told when an export completes (format, length, target). */
    private readonly onFinished: (settings: ExportSettings, durationMs: number | null, target: ExportTarget) => void = () => undefined
  ) {
    ipcMain.handle('export:settings', () => ({ last: this.prefs.get('exportSettings') ?? null, defaults: this.prefs.get('defaultExportSettings') ?? null, sizeFactor: typeof this.prefs.get('exportSizeFactor') === 'number' ? (this.prefs.get('exportSizeFactor') as number) : null }))
    ipcMain.handle('export:saveSettings', (_e, settings: ExportSettings, asDefault: boolean) => this.prefs.set(asDefault ? { exportSettings: settings, defaultExportSettings: settings } : { exportSettings: settings }))
    ipcMain.handle('export:begin', (_e, args: { target: ExportTarget; projectName: string; settings: ExportSettings; size: { width: number; height: number } }) => this.begin(args))
    ipcMain.handle('export:chunk', (_e, id: string, chunk: ArrayBuffer, position: number) => this.chunk(id, chunk, position))
    ipcMain.handle('export:audio', (_e, id: string, wav: ArrayBuffer) => this.audio(id, wav))
    ipcMain.handle('export:encodeStart', (_e, id: string, size: { width: number; height: number; fps: number }) => this.encodeStart(id, size))
    ipcMain.handle('export:frame', (_e, id: string, bgra: ArrayBuffer) => this.frame(id, bgra))
    ipcMain.handle('export:encodeFinish', (_e, id: string) => this.encodeFinish(id))
    ipcMain.handle('export:finish', (_e, id: string) => this.finish(id))
    ipcMain.handle('export:cancel', (_e, id: string) => this.cancel(id))
    ipcMain.handle('export:reveal', (_e, path: string) => shell.showItemInFolder(path))
    // Spec S4: the Feature card target writes the poster frame as a PNG beside the movie.
    ipcMain.handle('export:poster', (_e, moviePath: string, png: ArrayBuffer) => this.writePoster(moviePath, png))
  }

  private clipboardDir(): string {
    return join(app.getPath('temp'), 'recscene-clipboard-exports')
  }

  private async writePoster(moviePath: string, png: ArrayBuffer): Promise<string> {
    const path = moviePath.replace(/\.[a-z0-9]+$/i, '') + ' poster.png'
    await writeFile(path, Buffer.from(png))
    return path
  }

  /** Picks the destination (a save dialog for files) and opens the temp video file. */
  private async begin(args: { target: ExportTarget; projectName: string; settings: ExportSettings; size: { width: number; height: number } }): Promise<ExportJob | null> {
    if (this.jobs.size > 0) throw new Error('Only one export can be active at a time')
    const ext = formatExtension(args.settings.format)
    const name = substitutePlaceholders(args.projectName, args.size, args.settings.fps)
    let destination: string
    const devDir = app.isPackaged ? undefined : process.env['RECSCENE_EXPORT_DIR']
    if (args.target === 'file' && devDir) {
      // Development only: scripted runs (the design audit, a dogfood from a terminal) save here without the dialog.
      await mkdir(devDir, { recursive: true })
      destination = join(devDir, `${name}.${ext}`)
      for (let n = 2; existsSync(destination); n += 1) destination = join(devDir, `${name} ${n}.${ext}`)
    } else if (args.target === 'file') {
      const result = await dialog.showSaveDialog({ title: 'Export video', defaultPath: join(app.getPath('home'), 'Movies', 'Recscene', `${name}.${ext}`), filters: [{ name: ext.toUpperCase(), extensions: [ext] }] })
      if (result.canceled || !result.filePath) return null
      destination = result.filePath.endsWith(`.${ext}`) ? result.filePath : `${result.filePath}.${ext}`
    } else if (args.target === 'quick') {
      // Specs 42–43: the quick export widget saves without asking, into the Movies folder.
      const dir = join(app.getPath('home'), 'Movies', 'Recscene')
      await mkdir(dir, { recursive: true })
      destination = join(dir, `${name}.${ext}`)
      for (let n = 2; existsSync(destination); n += 1) destination = join(dir, `${name} ${n}.${ext}`)
    } else {
      await mkdir(this.clipboardDir(), { recursive: true })
      destination = join(this.clipboardDir(), `${name} ${Date.now().toString(36)}.${ext}`)
    }
    const id = `export-${Date.now().toString(36)}`
    const dir = join(app.getPath('temp'), 'recscene-exports', id)
    await mkdir(dir, { recursive: true })
    const videoPath = join(dir, `video.${ext}`)
    const video = await open(videoPath, 'w')
    const job: ExportJob = { id, target: args.target, destination, settings: args.settings }
    this.jobs.set(id, { job, video, videoPath, audioPath: null, dir, encoding: null })
    return job
  }

  private async chunk(id: string, chunk: ArrayBuffer, position: number): Promise<void> {
    const j = this.jobs.get(id)
    if (!j) throw new Error('Export was cancelled')
    await j.video.write(Buffer.from(chunk), 0, chunk.byteLength, position)
  }

  private async audio(id: string, wav: ArrayBuffer): Promise<void> {
    const j = this.jobs.get(id)
    if (!j) throw new Error('Export was cancelled')
    j.audioPath = join(j.dir, 'audio.wav')
    await writeFile(j.audioPath, Buffer.from(wav))
  }

  /**
   * ProRes: WebCodecs has no ProRes encoder, so the renderer streams raw BGRA frames
   * through a named pipe to the helper, which writes them with AVAssetWriter.
   */
  private async encodeStart(id: string, size: { width: number; height: number; fps: number }): Promise<void> {
    const j = this.jobs.get(id)
    if (!j) throw new Error('Export was cancelled')
    j.size = size
    await j.video.close()
    await rm(j.videoPath, { force: true })
    const fifo = join(j.dir, 'frames.fifo')
    await execFileAsync('mkfifo', [fifo])
    const encoding: Encoding = { fifo, writer: null, done: this.client().encode({ pipe: fifo, width: size.width, height: size.height, fps: size.fps, output: j.videoPath }), failed: null }
    encoding.done.catch((e: Error) => { encoding.failed = e })
    j.encoding = encoding
    // The helper opens the pipe for reading once it has set up the writer; wait for that without blocking
    // forever if it fails first (a non-blocking open of a reader-less FIFO fails with ENXIO).
    for (let i = 0; ; i += 1) {
      if (encoding.failed) throw encoding.failed
      try {
        const probe = await open(fifo, fsConstants.O_WRONLY | fsConstants.O_NONBLOCK)
        encoding.writer = await open(fifo, 'w')
        await probe.close()
        break
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'ENXIO' || i > 1500) throw e
        await new Promise((r) => setTimeout(r, 20))
      }
    }
  }

  private async frame(id: string, bgra: ArrayBuffer): Promise<void> {
    const j = this.jobs.get(id)
    if (!j?.encoding?.writer) throw new Error('Export was cancelled')
    if (j.encoding.failed) throw j.encoding.failed
    const buf = Buffer.from(bgra)
    let written = 0
    while (written < buf.length) {
      const r = await j.encoding.writer.write(buf, written, buf.length - written)
      written += r.bytesWritten
    }
  }

  private async encodeFinish(id: string): Promise<{ durationMs: number; frames: number }> {
    const j = this.jobs.get(id)
    if (!j?.encoding) throw new Error('Export was cancelled')
    await j.encoding.writer?.close()
    j.encoding.writer = null
    const done = await j.encoding.done
    return { durationMs: done.durationMs, frames: done.frames }
  }

  /** Joins audio (MP4 and ProRes), moves the file into place and, for the clipboard target, puts it on the pasteboard. */
  /** Every finished rate-controlled export teaches the size estimate how much of its target a screen uses (dogfood 2026-12-12). */
  private async learnSize(settings: ExportSettings, size: { width: number; height: number } | undefined, path: string, durationMs: number | null): Promise<void> {
    if (!size || durationMs === null) return
    const target = targetBytes(settings, size, durationMs)
    if (target === null) return
    try {
      const bytes = (await stat(path)).size
      const previous = this.prefs.get('exportSizeFactor')
      this.prefs.set({ exportSizeFactor: learnedSizeFactor(typeof previous === 'number' ? previous : null, bytes, target) })
    } catch {
      /* the estimate just stays where it was */
    }
  }

  private async finish(id: string): Promise<{ path: string; durationMs: number | null }> {
    const j = this.jobs.get(id)
    if (!j) throw new Error('Export was cancelled')
    if (!j.encoding) await j.video.close()
    await mkdir(join(j.job.destination, '..'), { recursive: true })
    let durationMs: number | null = null
    if (j.job.settings.format === 'mp4' || j.job.settings.format === 'prores') {
      const muxed = await this.client().mux(j.videoPath, j.audioPath, j.job.destination, j.job.settings.format === 'prores' ? 'mov' : 'mp4')
      durationMs = muxed.durationMs
    } else {
      await rename(j.videoPath, j.job.destination)
    }
    await rm(j.dir, { recursive: true, force: true })
    this.jobs.delete(id)
    this.onFinished(j.job.settings, durationMs, j.job.target)
    await this.learnSize(j.job.settings, j.size, j.job.destination, durationMs)
    if (j.job.target === 'clipboard') {
      try {
        await clipboard.write([new ClipboardItem({ 'public.file-url': `file://${j.job.destination}`, 'text/plain': j.job.destination })])
      } catch {
        shell.showItemInFolder(j.job.destination)
      }
    }
    return { path: j.job.destination, durationMs }
  }

  private async cancel(id: string): Promise<void> {
    const j = this.jobs.get(id)
    if (!j) return
    this.jobs.delete(id)
    await j.video.close().catch(() => undefined)
    // Closing the pipe ends the helper's encode; its partial movie goes with the folder.
    await j.encoding?.writer?.close().catch(() => undefined)
    await j.encoding?.done.catch(() => undefined)
    await rm(j.dir, { recursive: true, force: true })
  }

  openRecentClipboardExports(): void {
    void shell.openPath(this.clipboardDir())
  }

  /** Drops any export still in flight when the app quits. */
  dispose(): void {
    for (const id of [...this.jobs.keys()]) void this.cancel(id)
  }

  static fileName(path: string): string {
    return basename(path)
  }
}

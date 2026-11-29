import { spawn as nodeSpawn, type ChildProcess } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import {
  parseHelperLine,
  serializeCommand,
  splitLines,
  type CameraInfo,
  type DeviceInfo,
  type HelperCommand,
  type HelperEvent,
  type Permissions,
  type StartOptions
} from '@core/captureProtocol'

type Terminal = Exclude<HelperEvent, { event: 'warning' } | { event: 'progress' }>
type Pending = { resolve: (e: Terminal) => void; reject: (e: Error) => void }

/** Minimal shape of the child process the client drives; a test can fake it. */
export interface HelperProcess {
  stdin: { write(chunk: string): unknown } | null
  stdout: EventEmitter | null
  stderr: EventEmitter | null
  on(event: 'exit', listener: (code: number | null) => void): unknown
  on(event: 'error', listener: (err: Error) => void): unknown
  kill(): unknown
}

export interface CaptureClientOptions {
  helperPath: string
  spawn?: (path: string) => HelperProcess
}

export class CaptureError extends Error {
  constructor(
    public readonly code: string,
    message: string
  ) {
    super(message)
    this.name = 'CaptureError'
  }
}

/**
 * Drives the native helper over stdin/stdout. Commands are answered in order,
 * one terminal event each; warnings and unsolicited errors are re-emitted.
 */
export class CaptureClient extends EventEmitter {
  private process: HelperProcess | null = null
  private pending: Pending[] = []
  private buffer = ''
  private readonly helperPath: string
  private readonly spawnFn: (path: string) => HelperProcess

  constructor(options: CaptureClientOptions) {
    super()
    this.helperPath = options.helperPath
    this.spawnFn = options.spawn ?? ((path) => nodeSpawn(path, [], { stdio: ['pipe', 'pipe', 'pipe'] }) as unknown as HelperProcess)
  }

  get running(): boolean {
    return this.process !== null
  }

  private ensure(): HelperProcess {
    if (this.process) return this.process
    const child = this.spawnFn(this.helperPath)
    child.stdout?.on('data', (chunk: Buffer | string) => this.onData(chunk.toString()))
    child.stderr?.on('data', (chunk: Buffer | string) => this.emit('stderr', chunk.toString()))
    child.on('error', (err) => this.fail(new CaptureError('spawn', err.message)))
    child.on('exit', (code) => {
      this.process = null
      this.fail(new CaptureError('exited', `capture helper exited with code ${code ?? 'null'}`))
    })
    this.process = child
    return child
  }

  private onData(text: string): void {
    const { lines, rest } = splitLines(this.buffer, text)
    this.buffer = rest
    for (const line of lines) {
      const event = parseHelperLine(line)
      if (!event) continue
      if (event.event === 'warning') {
        this.emit('warning', event.message)
        continue
      }
      if (event.event === 'progress') {
        this.emit('progress', event.task, event.value)
        continue
      }
      const head = this.pending.shift()
      if (head) head.resolve(event)
      else if (event.event === 'error') this.emit('error', new CaptureError(event.code, event.message))
    }
  }

  private fail(error: Error): void {
    const pending = this.pending
    this.pending = []
    for (const p of pending) p.reject(error)
    if (pending.length === 0 && this.listenerCount('error') > 0) this.emit('error', error)
  }

  private send<T extends Terminal['event']>(command: HelperCommand, expect: T): Promise<Extract<Terminal, { event: T }>> {
    const child = this.ensure()
    return new Promise((resolve, reject) => {
      this.pending.push({
        resolve: (event) => {
          if (event.event === 'error') reject(new CaptureError(event.code, event.message))
          else if (event.event === expect) resolve(event as Extract<Terminal, { event: T }>)
          else reject(new CaptureError('protocol', `expected ${expect}, got ${event.event}`))
        },
        reject
      })
      child.stdin?.write(serializeCommand(command))
    })
  }

  ping(): Promise<{ version: string }> {
    return this.send({ cmd: 'ping' }, 'pong')
  }

  async permissions(request = false): Promise<Permissions> {
    const { screen, inputMonitoring, accessibility, microphone, camera } = await this.send({ cmd: 'permissions', request }, 'permissions')
    return { screen, inputMonitoring, accessibility, microphone, camera: camera ?? 'notDetermined' }
  }

  /** Spec 8: the webcams the helper can record. */
  listCameras(): Promise<CameraInfo[]> {
    return this.send({ cmd: 'cameras' }, 'cameras').then((e) => e.cameras)
  }

  /** Spec 6: USB-connected iPhones and iPads. */
  listDevices(): Promise<DeviceInfo[]> {
    return this.send({ cmd: 'devices' }, 'devices').then((e) => e.devices)
  }

  listTargets(): Promise<Extract<HelperEvent, { event: 'targets' }>> {
    return this.send({ cmd: 'list' }, 'targets')
  }

  start(options: StartOptions): Promise<Extract<HelperEvent, { event: 'started' }>> {
    return this.send({ cmd: 'start', ...options }, 'started')
  }

  stop(): Promise<Extract<HelperEvent, { event: 'stopped' }>> {
    return this.send({ cmd: 'stop' }, 'stopped')
  }

  pause(): Promise<{ timeMs: number }> {
    return this.send({ cmd: 'pause' }, 'paused')
  }

  resume(): Promise<{ timeMs: number }> {
    return this.send({ cmd: 'resume' }, 'resumed')
  }

  mark(kind: 'marker' | 'flag'): Promise<{ timeMs: number }> {
    return this.send({ cmd: 'mark', kind }, 'marked')
  }

  cancel(): Promise<void> {
    return this.send({ cmd: 'cancel' }, 'cancelled').then(() => undefined)
  }

  probe(path: string): Promise<Extract<HelperEvent, { event: 'probed' }>> {
    return this.send({ cmd: 'probe', path }, 'probed')
  }

  importVideo(path: string, output: string): Promise<Extract<HelperEvent, { event: 'imported' }>> {
    return this.send({ cmd: 'import', path, output }, 'imported')
  }

  /** Spec 206: on-device transcription of an audio file. */
  transcribe(path: string, locale: string | null): Promise<Extract<HelperEvent, { event: 'transcribed' }>> {
    return this.send({ cmd: 'transcribe', path, locale }, 'transcribed')
  }

  /** Spec 205: whisper.cpp with the ggml model at `model`. */
  transcribeWhisper(path: string, model: string, language: string | null, prompt: string | null): Promise<Extract<HelperEvent, { event: 'transcribed' }>> {
    return this.send({ cmd: 'transcribe-whisper', path, model, language, prompt }, 'transcribed')
  }

  speechLocales(): Promise<string[]> {
    return this.send({ cmd: 'speechLocales' }, 'speechLocales').then((e) => e.locales)
  }

  mux(video: string, audio: string | null, output: string, container: 'mp4' | 'mov' = 'mp4'): Promise<Extract<HelperEvent, { event: 'muxed' }>> {
    return this.send({ cmd: 'mux', video, audio, output, container }, 'muxed')
  }

  /** Face tracking: the largest face per sample at 5 fps, normalised with a top-left origin. */
  faces(path: string): Promise<Extract<HelperEvent, { event: 'faces' }>> {
    return this.send({ cmd: 'faces', path }, 'faces')
  }

  /** Spec 285: writes a person matte of `path` as a grey movie at `output`. */
  matte(path: string, output: string): Promise<Extract<HelperEvent, { event: 'matted' }>> {
    return this.send({ cmd: 'matte', path, output }, 'matted')
  }

  /** Encodes raw BGRA frames arriving on `pipe` as ProRes 422 HQ; resolves when the pipe closes and the movie is written. */
  encode(options: { pipe: string; width: number; height: number; fps: number; output: string }): Promise<Extract<HelperEvent, { event: 'encoded' }>> {
    return this.send({ cmd: 'encode', codec: 'prores422hq', ...options }, 'encoded')
  }

  dispose(): void {
    this.process?.kill()
    this.process = null
  }
}

/** Where the helper binary lives in development and inside the packaged app. */
export function resolveHelperPath(appPath: string, resourcesPath: string, packaged: boolean): string {
  const candidates = packaged
    ? [join(resourcesPath, 'bin', 'recscene-capture')]
    : [join(appPath, 'native', 'bin', 'recscene-capture'), join(appPath, 'native', 'RecsceneCapture', '.build', 'release', 'recscene-capture')]
  return candidates.find((p) => existsSync(p)) ?? candidates[0]!
}

export type { HelperProcess as CaptureHelperProcess, ChildProcess }

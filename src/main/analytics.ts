import { randomUUID } from 'node:crypto'
import { app, ipcMain, net } from 'electron'
import { ANALYTICS_FLUSH_MS, canSend, durationBucket, endpointHost, enqueue, featureEvents, payload, sanitise, takeBatch, type AnalyticsEvent } from '@core/analytics'
import type { Preferences } from './preferences'

/**
 * Spec 256: anonymous usage events, queued in memory and posted in batches
 * to the build's endpoint (`MAIN_VITE_ANALYTICS_URL`) while the user has
 * opted in. Without an endpoint nothing is ever sent. The install id is a
 * random uuid kept in the preferences, never a hardware or account id.
 */
export class AnalyticsService {
  private queue: AnalyticsEvent[] = []
  private counts: Record<string, number> = {}
  private timer: NodeJS.Timeout | null = null
  private sending = false
  readonly endpoint: string | null

  constructor(
    private readonly prefs: Preferences,
    private readonly enabled: () => boolean
  ) {
    const env = import.meta.env as unknown as Record<string, string | undefined>
    this.endpoint = (!app.isPackaged && process.env['RECSCENE_ANALYTICS_URL']) || env['MAIN_VITE_ANALYTICS_URL'] || null
    ipcMain.handle('analytics:track', (_e, name: string, props: Record<string, unknown>) => this.track(name, props))
    ipcMain.handle('analytics:feature', (_e, feature: string) => this.feature(feature))
    ipcMain.handle('analytics:host', () => endpointHost(this.endpoint))
    this.track('app_opened', { version: app.getVersion(), arch: process.arch })
  }

  get host(): string | null {
    return endpointHost(this.endpoint)
  }

  /** Records an event when sending is possible; otherwise it is dropped on the spot, never stored. */
  track(name: string, props: Record<string, unknown>): void {
    if (!canSend(this.enabled(), this.endpoint)) return
    const event = sanitise(name, props, new Date().toISOString())
    if (!event) return
    this.queue = enqueue(this.queue, event)
    this.schedule()
  }

  /** Feature use is counted and sent as one event per feature at the next flush. */
  feature(feature: string): void {
    if (!canSend(this.enabled(), this.endpoint)) return
    this.counts[feature] = (this.counts[feature] ?? 0) + 1
    this.schedule()
  }

  recordingStarted(options: { target: { kind: string }; mic?: boolean; camera?: string | null; systemAudio?: boolean }): void {
    this.track('recording_started', { source: options.target.kind, mic: !!options.mic, camera: !!options.camera, systemAudio: !!options.systemAudio })
  }

  recordingStopped(result: { durationMs: number; camera: boolean }, source: string): void {
    this.track('recording_stopped', { source, duration: durationBucket(result.durationMs), camera: result.camera })
  }

  exportFinished(settings: { format: string; height: number; fps: number; quality: string }, durationMs: number | null, target: string): void {
    this.track('export_finished', { format: settings.format, height: settings.height, fps: settings.fps, quality: settings.quality, duration: durationMs === null ? 'unknown' : durationBucket(durationMs), target })
  }

  private installId(): string {
    const existing = this.prefs.get('analyticsInstallId')
    if (typeof existing === 'string' && existing.length >= 32) return existing
    const id = randomUUID()
    this.prefs.set({ analyticsInstallId: id })
    return id
  }

  private schedule(): void {
    if (this.timer) return
    this.timer = setTimeout(() => { this.timer = null; void this.flush() }, ANALYTICS_FLUSH_MS)
  }

  /** Posts one batch; a failed post keeps the events for the next try. */
  async flush(): Promise<void> {
    if (this.sending || !canSend(this.enabled(), this.endpoint) || !this.endpoint) return
    const at = new Date().toISOString()
    for (const e of featureEvents(this.counts, at)) this.queue = enqueue(this.queue, e)
    this.counts = {}
    if (this.queue.length === 0) return
    const { batch, rest } = takeBatch(this.queue)
    this.sending = true
    try {
      const response = await net.fetch(this.endpoint, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload(this.installId(), { version: app.getVersion(), platform: process.platform, arch: process.arch }, batch)) })
      if (response.ok) this.queue = rest
    } catch {
      /* offline: the batch stays queued */
    } finally {
      this.sending = false
      if (this.queue.length > 0) this.schedule()
    }
  }
}

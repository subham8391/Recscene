/**
 * Spec 256: anonymous usage events, opt-in. Pure rules for what may be
 * recorded and how it is batched; the main process queues and sends.
 * Never project content, file names, text or anything typed.
 */

export type AnalyticsEventName = 'app_opened' | 'recording_started' | 'recording_stopped' | 'export_finished' | 'feature_used'

export type AnalyticsValue = string | number | boolean

export interface AnalyticsEvent {
  name: AnalyticsEventName
  /** Only the keys the event allows, each a short token or a number. */
  props: Record<string, AnalyticsValue>
  /** ISO time. */
  at: string
}

/** The keys each event may carry; anything else is dropped. */
export const ALLOWED_PROPS: Record<AnalyticsEventName, readonly string[]> = {
  app_opened: ['version', 'arch'],
  recording_started: ['source', 'mic', 'camera', 'systemAudio'],
  recording_stopped: ['source', 'duration', 'camera'],
  export_finished: ['format', 'height', 'fps', 'quality', 'duration', 'target'],
  feature_used: ['feature', 'count']
}

export const ANALYTICS_MAX_QUEUE = 200
export const ANALYTICS_BATCH = 50
export const ANALYTICS_FLUSH_MS = 60_000

/** Durations are bucketed so an event never identifies a recording. */
export function durationBucket(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return 'unknown'
  if (ms < 10_000) return '<10s'
  if (ms < 60_000) return '10s-1m'
  if (ms < 5 * 60_000) return '1-5m'
  if (ms < 20 * 60_000) return '5-20m'
  return '>20m'
}

const TOKEN = /^[A-Za-z0-9_.:-]{1,64}$/

/**
 * Keeps only the allowed keys with short token values: no paths, no free
 * text, no long strings. Returns null when the event name is unknown.
 */
export function sanitise(name: string, props: Record<string, unknown>, at: string): AnalyticsEvent | null {
  const allowed = (ALLOWED_PROPS as Record<string, readonly string[] | undefined>)[name]
  if (!allowed) return null
  const out: Record<string, AnalyticsValue> = {}
  for (const key of allowed) {
    const v = props[key]
    if (typeof v === 'boolean') out[key] = v
    else if (typeof v === 'number' && Number.isFinite(v)) out[key] = Math.round(v * 1000) / 1000
    else if (typeof v === 'string' && TOKEN.test(v) && !v.includes('/')) out[key] = v
  }
  return { name: name as AnalyticsEventName, props: out, at }
}

/** Adds to the queue, dropping the oldest once it is full. */
export function enqueue(queue: readonly AnalyticsEvent[], event: AnalyticsEvent): AnalyticsEvent[] {
  const next = [...queue, event]
  return next.length > ANALYTICS_MAX_QUEUE ? next.slice(next.length - ANALYTICS_MAX_QUEUE) : next
}

/** Feature use is counted, not logged per press: one event per feature per flush. */
export function featureEvents(counts: Readonly<Record<string, number>>, at: string): AnalyticsEvent[] {
  return Object.entries(counts)
    .filter(([feature, count]) => count > 0 && TOKEN.test(feature))
    .map(([feature, count]) => ({ name: 'feature_used' as const, props: { feature, count }, at }))
}

/** Whether anything may leave the Mac: the user opted in and the build has an endpoint. */
export function canSend(analyticsEnabled: boolean, endpoint: string | null | undefined): boolean {
  return analyticsEnabled && typeof endpoint === 'string' && /^https:\/\//.test(endpoint)
}

/** The next batch and what stays queued. */
export function takeBatch(queue: readonly AnalyticsEvent[], size = ANALYTICS_BATCH): { batch: AnalyticsEvent[]; rest: AnalyticsEvent[] } {
  return { batch: queue.slice(0, size), rest: queue.slice(size) }
}

/** The request body: an install id that is a random uuid, never a hardware id or account. */
export function payload(installId: string, app: { version: string; platform: string; arch: string }, events: readonly AnalyticsEvent[]): { installId: string; app: { version: string; platform: string; arch: string }; events: AnalyticsEvent[] } {
  return { installId, app, events: [...events] }
}

/** The host shown in Settings, so the user knows where events go. */
export function endpointHost(endpoint: string | null | undefined): string | null {
  if (!endpoint) return null
  try {
    return new URL(endpoint).host
  } catch {
    return null
  }
}

export const ANALYTICS_SUB_OFF = 'Anonymous usage events: how often recording, export and features are used. Never the content of recordings, file names or text.'
export const analyticsSub = (host: string | null): string => (host ? `${ANALYTICS_SUB_OFF} Sent to ${host} only while this is on.` : `${ANALYTICS_SUB_OFF} This build has no endpoint, so nothing is sent either way.`)

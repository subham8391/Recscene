import { describe, expect, it } from 'vitest'
import { ANALYTICS_MAX_QUEUE, analyticsSub, canSend, durationBucket, endpointHost, enqueue, featureEvents, payload, sanitise, takeBatch } from './analytics'

describe('analytics (spec 256)', () => {
  const at = '2026-11-29T10:00:00.000Z'
  it('keeps only allowed, short, path-free values', () => {
    expect(sanitise('recording_started', { source: 'display', mic: true, camera: false, systemAudio: true, projectName: 'Secret', path: '/Users/x' }, at)).toEqual({ name: 'recording_started', props: { source: 'display', mic: true, camera: false, systemAudio: true }, at })
    expect(sanitise('export_finished', { format: 'mp4', height: 1080, fps: 60, quality: 'high', duration: '1-5m', target: '/Users/me/Movies' }, at)?.props).toEqual({ format: 'mp4', height: 1080, fps: 60, quality: 'high', duration: '1-5m' })
    expect(sanitise('feature_used', { feature: 'x'.repeat(65), count: 2 }, at)?.props).toEqual({ count: 2 })
    expect(sanitise('typed_text', { text: 'hello' }, at)).toBeNull()
  })
  it('buckets durations', () => {
    expect(durationBucket(3000)).toBe('<10s')
    expect(durationBucket(45_000)).toBe('10s-1m')
    expect(durationBucket(200_000)).toBe('1-5m')
    expect(durationBucket(900_000)).toBe('5-20m')
    expect(durationBucket(3_600_000)).toBe('>20m')
    expect(durationBucket(NaN)).toBe('unknown')
  })
  it('counts feature use, caps the queue and batches', () => {
    expect(featureEvents({ export: 3, 'zoom add': 1, nothing: 0 }, at)).toEqual([{ name: 'feature_used', props: { feature: 'export', count: 3 }, at }])
    let q = [] as ReturnType<typeof enqueue>
    for (let i = 0; i < ANALYTICS_MAX_QUEUE + 5; i++) q = enqueue(q, { name: 'app_opened', props: { version: String(i) }, at })
    expect(q).toHaveLength(ANALYTICS_MAX_QUEUE)
    expect(q[0]!.props['version']).toBe('5')
    const { batch, rest } = takeBatch(q, 50)
    expect(batch).toHaveLength(50)
    expect(rest).toHaveLength(ANALYTICS_MAX_QUEUE - 50)
  })
  it('sends only when opted in and the build has an https endpoint', () => {
    expect(canSend(true, 'https://events.example.com/v1')).toBe(true)
    expect(canSend(false, 'https://events.example.com/v1')).toBe(false)
    expect(canSend(true, 'http://events.example.com/v1')).toBe(false)
    expect(canSend(true, undefined)).toBe(false)
    expect(endpointHost('https://events.example.com/v1')).toBe('events.example.com')
    expect(endpointHost('nope')).toBeNull()
    expect(analyticsSub(null)).toMatch(/nothing is sent/)
    expect(analyticsSub('events.example.com')).toMatch(/Sent to events.example.com/)
    expect(payload('uuid', { version: '1.0', platform: 'darwin', arch: 'arm64' }, []).events).toEqual([])
  })
})

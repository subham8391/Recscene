import { describe, expect, it } from 'vitest'
import { DEFAULT_SUPPORT_EMAIL, feedbackMailto } from './feedback'

describe('send feedback (spec 258)', () => {
  it('builds a mailto link with the subject and the versions in the body', () => {
    const url = feedbackMailto({ to: DEFAULT_SUPPORT_EMAIL, appVersion: '0.1.0', macOS: '26.1', model: 'Mac16,1', arch: 'arm64' })
    expect(url.startsWith('mailto:support@recscene.app?subject=Recscene%20feedback&body=')).toBe(true)
    const body = decodeURIComponent(url.split('&body=')[1]!)
    expect(body).toBe('\n\n—\nRecscene 0.1.0 · macOS 26.1 · Mac16,1 (arm64)')
  })
})

/** Spec 258: feedback goes to the team as an email the user writes in their own mail app. */
export const DEFAULT_SUPPORT_EMAIL = 'support@recscene.app'

export interface FeedbackInfo {
  to: string
  appVersion: string
  macOS: string
  model: string
  arch: string
}

/** The mailto: link: subject set, body prefilled with a blank line to write in and the versions underneath. */
export function feedbackMailto(info: FeedbackInfo): string {
  const body = `\n\n—\nRecscene ${info.appVersion} · macOS ${info.macOS} · ${info.model} (${info.arch})`
  return `mailto:${info.to}?subject=${encodeURIComponent('Recscene feedback')}&body=${encodeURIComponent(body)}`
}

/** Specs 265–266: the log file, its level filter and rotation. */
export const LOG_FILE = 'recscene.log'
export const LOG_MAX_BYTES = 5 * 1024 * 1024
export const LOG_BACKUPS = 2

/** 0 errors, 1 warnings, 2 info, 3 debug — the Settings › Advanced "Log level". */
export type LogLevel = 0 | 1 | 2 | 3
export const LEVEL_NAMES: Record<LogLevel, string> = { 0: 'error', 1: 'warn', 2: 'info', 3: 'debug' }

export function levelAllows(setting: LogLevel, level: LogLevel): boolean {
  return level <= setting
}

/** One line: ISO time, level, scope, message; newlines in the message are kept on one line. */
export function formatLine(now: Date, level: LogLevel, scope: string, message: string): string {
  return `${now.toISOString()} ${LEVEL_NAMES[level].padEnd(5)} [${scope}] ${message.replace(/\r?\n/g, ' ⏎ ')}\n`
}

export interface Rotation {
  /** Files to delete, then renames to apply in order (oldest backup first). */
  remove: string[]
  rename: { from: string; to: string }[]
}

/** When the file has reached the limit: drop the oldest backup, shift the others, then the live file becomes backup 1. */
export function rotationFor(sizeBytes: number, maxBytes = LOG_MAX_BYTES, backups = LOG_BACKUPS, file = LOG_FILE): Rotation | null {
  if (sizeBytes < maxBytes) return null
  const name = (n: number): string => (n === 0 ? file : `${file}.${n}`)
  const rename: Rotation['rename'] = []
  for (let n = backups - 1; n >= 0; n -= 1) rename.push({ from: name(n), to: name(n + 1) })
  return { remove: [name(backups)], rename }
}

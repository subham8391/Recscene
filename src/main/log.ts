import { appendFileSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { WebContents } from 'electron'
import { formatLine, levelAllows, LOG_FILE, rotationFor, type LogLevel } from '@core/logRotation'

/**
 * Specs 265–266: every console line from the main process and the renderers
 * goes to ~/Library/Logs/Recscene/recscene.log, filtered by the Settings ›
 * Advanced log level and rotated at 5 MB with two backups.
 */
export class FileLog {
  private readonly path: string
  constructor(private readonly dir: string, private readonly level: () => LogLevel) {
    mkdirSync(dir, { recursive: true })
    this.path = join(dir, LOG_FILE)
  }

  write(level: LogLevel, scope: string, message: string): void {
    if (!levelAllows(this.level(), level)) return
    try {
      const size = statSync(this.path, { throwIfNoEntry: false })?.size ?? 0
      const rotation = rotationFor(size)
      if (rotation) {
        for (const f of rotation.remove) rmSync(join(this.dir, f), { force: true })
        for (const r of rotation.rename) { try { renameSync(join(this.dir, r.from), join(this.dir, r.to)) } catch { /* a backup that does not exist yet */ } }
      }
      appendFileSync(this.path, formatLine(new Date(), level, scope, message))
    } catch {
      // Logging never takes the app down.
    }
  }

  /** Mirrors the main process's console into the file. */
  captureConsole(): void {
    const wrap = (name: 'error' | 'warn' | 'info' | 'log' | 'debug', level: LogLevel): void => {
      const original = console[name].bind(console)
      console[name] = (...args: unknown[]) => {
        original(...args)
        this.write(level, 'main', args.map((a) => (a instanceof Error ? a.stack ?? a.message : typeof a === 'string' ? a : JSON.stringify(a))).join(' '))
      }
    }
    wrap('error', 0); wrap('warn', 1); wrap('info', 2); wrap('log', 2); wrap('debug', 3)
  }

  /** Mirrors a renderer's console into the file. */
  attach(contents: WebContents, scope: string): void {
    contents.on('console-message', (details) => {
      const level: LogLevel = details.level === 'error' ? 0 : details.level === 'warning' ? 1 : details.level === 'info' ? 2 : 3
      this.write(level, scope, details.message)
    })
  }
}

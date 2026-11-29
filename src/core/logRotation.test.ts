import { describe, expect, it } from 'vitest'
import { formatLine, levelAllows, rotationFor } from './logRotation'

describe('log files (specs 265–266)', () => {
  it('filters by the log level setting', () => {
    expect(levelAllows(0, 0)).toBe(true)
    expect(levelAllows(0, 1)).toBe(false)
    expect(levelAllows(2, 1)).toBe(true)
    expect(levelAllows(2, 3)).toBe(false)
    expect(levelAllows(3, 3)).toBe(true)
  })

  it('writes one line per message with the time, level and scope', () => {
    expect(formatLine(new Date('2026-11-29T10:00:00Z'), 1, 'main', 'helper exited\nwith 137')).toBe('2026-11-29T10:00:00.000Z warn  [main] helper exited ⏎ with 137\n')
  })

  it('rotates at the limit keeping two backups', () => {
    expect(rotationFor(1000)).toBeNull()
    expect(rotationFor(5 * 1024 * 1024)).toEqual({ remove: ['recscene.log.2'], rename: [{ from: 'recscene.log.1', to: 'recscene.log.2' }, { from: 'recscene.log', to: 'recscene.log.1' }] })
    expect(rotationFor(10, 10, 1, 'a.log')).toEqual({ remove: ['a.log.1'], rename: [{ from: 'a.log', to: 'a.log.1' }] })
  })
})

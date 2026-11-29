import { mkdtemp, mkdir, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { removeIfEmpty } from './emptyFolder'

describe('removeIfEmpty', () => {
  it('removes an empty folder and keeps one with files', async () => {
    const root = await mkdtemp(join(tmpdir(), 'recscene-'))
    const empty = join(root, 'Recording 2026-11-19 at 14.54.recscene')
    const full = join(root, 'Recording 2026-11-19 at 15.00.recscene')
    await mkdir(empty)
    await mkdir(full)
    await writeFile(join(full, 'screen.mov'), 'x')
    expect(await removeIfEmpty(empty)).toBe(true)
    expect(await removeIfEmpty(full)).toBe(false)
    expect(await removeIfEmpty(join(root, 'missing'))).toBe(false)
    await expect(stat(empty)).rejects.toThrow()
    expect((await stat(full)).isDirectory()).toBe(true)
  })
})

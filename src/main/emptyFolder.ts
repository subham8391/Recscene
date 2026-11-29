import { readdir, rm } from 'node:fs/promises'

/** Removes a folder that holds nothing, so a recording that never started leaves no empty bundle behind. */
export async function removeIfEmpty(dir: string): Promise<boolean> {
  const entries = await readdir(dir).catch(() => null)
  if (entries === null || entries.length > 0) return false
  await rm(dir, { recursive: true, force: true })
  return true
}

import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { safeStorage } from 'electron'

/**
 * Small secrets the user pastes into Settings (an API key), in one file in
 * the app data folder, encrypted with the keychain-backed safeStorage when it
 * is available. Mirrors the auth session store; never logged, never sent
 * anywhere but the service the key is for.
 */
export class SecretStore {
  private data: Record<string, string> = {}

  constructor(private readonly file: string) {
    try {
      const raw = readFileSync(file)
      const text = raw.subarray(0, 3).toString() === 'v10' && safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(raw) : raw.toString('utf8')
      const parsed: unknown = JSON.parse(text)
      if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) this.data = parsed as Record<string, string>
    } catch {
      this.data = {}
    }
  }

  get(key: string): string | null {
    return this.data[key] ?? null
  }

  set(key: string, value: string | null): void {
    if (value === null || value === '') delete this.data[key]
    else this.data[key] = value
    this.flush()
  }

  private flush(): void {
    mkdirSync(dirname(this.file), { recursive: true })
    if (Object.keys(this.data).length === 0) {
      try {
        unlinkSync(this.file)
      } catch {
        /* nothing stored */
      }
      return
    }
    const text = JSON.stringify(this.data)
    writeFileSync(this.file, safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(text) : text)
  }
}

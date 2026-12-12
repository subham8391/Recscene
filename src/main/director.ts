import { join } from 'node:path'
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { app, ipcMain, net, shell } from 'electron'
import { directorMessages, directorModel, directorSettingsFrom, NO_LOCAL_MODEL, NO_OPENAI_KEY, parsePlan, recipeFileName, recipeFromJson, type DirectorReply, type DirectorSettings, type ProjectBrief, type Recipe } from '@core/editor/director'
import type { Preferences } from './preferences'
import { SecretStore } from './secrets'

const OPENAI_CHAT_URL = 'https://api.openai.com/v1/chat/completions'

/**
 * The Director's provider adapter (DECISIONS 2026-12-10): the request and
 * the project brief go to a local Ollama server (nothing leaves the Mac) or
 * to OpenAI with the user's own key; the answer is parsed into a plan in
 * `src/core` and applied by the editor as one undo step. The main process
 * never sees frames, audio or file names: the brief has none.
 */
export class DirectorService {
  private readonly secrets = new SecretStore(join(app.getPath('userData'), 'secrets.json'))

  constructor(private readonly prefs: Preferences) {
    ipcMain.handle('director:plan', (_e, request: string, brief: ProjectBrief) => this.plan(request, brief))
    ipcMain.handle('director:check', () => this.check())
    // Spec S6: recipes, plans kept to run on the next recording, as JSON files the person can see.
    ipcMain.handle('director:recipes', () => this.recipes())
    ipcMain.handle('director:saveRecipe', (_e, recipe: Recipe) => this.saveRecipe(recipe))
    ipcMain.handle('director:openRecipes', () => this.openRecipes())
  }

  private recipesDir(): string {
    return join(app.getPath('userData'), 'recipes')
  }

  async recipes(): Promise<Recipe[]> {
    const dir = this.recipesDir()
    const names = await readdir(dir).catch(() => [] as string[])
    const out: Recipe[] = []
    for (const n of names.filter((f) => f.endsWith('.json')).sort()) {
      try {
        const r = recipeFromJson(JSON.parse(await readFile(join(dir, n), 'utf8')))
        if (r) out.push(r)
      } catch {
        /* not a recipe */
      }
    }
    return out
  }

  async saveRecipe(recipe: Recipe): Promise<string> {
    const dir = this.recipesDir()
    await mkdir(dir, { recursive: true })
    const path = join(dir, recipeFileName(recipe.name))
    await writeFile(path, JSON.stringify(recipe, null, 2))
    return path
  }

  async openRecipes(): Promise<void> {
    await mkdir(this.recipesDir(), { recursive: true })
    await shell.openPath(this.recipesDir())
  }

  private settings(): DirectorSettings {
    return directorSettingsFrom(this.prefs.all())
  }

  async plan(request: string, brief: ProjectBrief): Promise<DirectorReply> {
    const s = this.settings()
    const { system, user } = directorMessages(brief, request)
    const text = s.provider === 'local' ? await this.askLocal(s, system, user) : await this.askOpenAi(s, system, user)
    return parsePlan(text)
  }

  /** "Ready: llama3.1 at http://…" or what is missing, for the Settings row. */
  async check(): Promise<{ ok: boolean; detail: string }> {
    const s = this.settings()
    if (s.provider === 'openai') {
      const key = new SecretStore(join(app.getPath('userData'), 'secrets.json')).get('openai')
      return key ? { ok: true, detail: `Ready: ${directorModel(s)} through OpenAI with the saved key.` } : { ok: false, detail: NO_OPENAI_KEY }
    }
    try {
      const r = await net.fetch(`${s.localUrl}/api/tags`, { signal: AbortSignal.timeout(4000) })
      if (!r.ok) return { ok: false, detail: `The local server answered ${r.status}.` }
      const json = (await r.json()) as { models?: { name?: string }[] }
      const names = (json.models ?? []).map((m) => m.name ?? '').filter(Boolean)
      const wanted = directorModel(s)
      const has = names.some((n) => n === wanted || n.startsWith(`${wanted}:`))
      if (!names.length) return { ok: false, detail: `Ollama is running at ${s.localUrl} but has no models. Pull one: ollama pull ${wanted}` }
      return has ? { ok: true, detail: `Ready: ${wanted} at ${s.localUrl}.` } : { ok: false, detail: `${wanted} is not pulled. Installed: ${names.slice(0, 5).join(', ')}. Run: ollama pull ${wanted}` }
    } catch {
      return { ok: false, detail: NO_LOCAL_MODEL }
    }
  }

  private async askLocal(s: DirectorSettings, system: string, user: string): Promise<string> {
    let r: Response
    try {
      r = await net.fetch(`${s.localUrl}/api/chat`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model: directorModel(s), stream: false, format: 'json', options: { temperature: 0.2 }, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }),
        signal: AbortSignal.timeout(120_000)
      })
    } catch {
      throw new Error(NO_LOCAL_MODEL)
    }
    if (r.status === 404) throw new Error(`${directorModel(s)} is not pulled. Run: ollama pull ${directorModel(s)}`)
    if (!r.ok) throw new Error(`The local model answered ${r.status}. ${await r.text().then((t) => t.slice(0, 200)).catch(() => '')}`.trim())
    const json = (await r.json()) as { message?: { content?: string } }
    return json.message?.content ?? ''
  }

  private async askOpenAi(s: DirectorSettings, system: string, user: string): Promise<string> {
    const key = this.secrets.get('openai') ?? new SecretStore(join(app.getPath('userData'), 'secrets.json')).get('openai')
    if (!key) throw new Error(NO_OPENAI_KEY)
    const r = await net.fetch(OPENAI_CHAT_URL, {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({ model: directorModel(s), temperature: 0.2, response_format: { type: 'json_object' }, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }),
      signal: AbortSignal.timeout(60_000)
    })
    if (r.status === 401) throw new Error('The OpenAI key was refused. Check it in Settings › Advanced.')
    if (!r.ok) throw new Error(`OpenAI answered ${r.status}. ${await r.text().then((t) => t.slice(0, 200)).catch(() => '')}`.trim())
    const json = (await r.json()) as { choices?: { message?: { content?: string } }[] }
    return json.choices?.[0]?.message?.content ?? ''
  }
}

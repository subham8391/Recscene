import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { ipcMain } from 'electron'
import type { FaceSample } from '@core/editor/faceTrack'
import type { CaptureClient } from './capture'
import type { ProjectService } from './project'

export const FACES_FILE = 'camera-faces.json'

/** Face tracking (Camera board): the helper's face pass over camera.mov, cached in the bundle. */
export class FacesService {
  constructor(
    private readonly helper: () => CaptureClient,
    private readonly projects: ProjectService
  ) {
    ipcMain.handle('project:faces', () => this.faces())
  }

  private async faces(): Promise<FaceSample[]> {
    const current = this.projects.opened
    if (!current?.project.recording.camera) return []
    const cached = join(current.projectDir, FACES_FILE)
    try {
      const parsed = JSON.parse(await readFile(cached, 'utf8')) as { version: number; samples: FaceSample[] }
      if (Array.isArray(parsed.samples)) return parsed.samples
    } catch {
      // not computed yet
    }
    const result = await this.helper().faces(join(current.projectDir, current.project.recording.camera.file))
    await writeFile(cached, JSON.stringify({ version: 1, samples: result.samples }))
    return result.samples
  }
}

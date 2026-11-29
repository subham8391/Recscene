import { readFile, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { ipcMain } from 'electron'
import type { FaceSample } from '@core/editor/faceTrack'
import { CUTOUT_NEEDS_ARM } from '@core/editor/cameraLayout'
import type { CaptureClient } from './capture'
import type { ProjectService } from './project'

export const FACES_FILE = 'camera-faces.json'
export const MATTE_FILE = 'camera-matte.mov'

/** Face tracking (Camera board): the helper's face pass over camera.mov, cached in the bundle. */
export class FacesService {
  constructor(
    private readonly helper: () => CaptureClient,
    private readonly projects: ProjectService
  ) {
    ipcMain.handle('project:faces', () => this.faces())
    ipcMain.handle('project:matte', () => this.matte())
  }

  /** Spec 285: the person matte for camera.mov, computed once with Vision (Apple silicon) and kept in the bundle. */
  private async matte(): Promise<string> {
    const current = this.projects.opened
    if (!current?.project.recording.camera) throw new Error('No camera was recorded')
    if (process.arch !== 'arm64') throw new Error(CUTOUT_NEEDS_ARM)
    const out = join(current.projectDir, MATTE_FILE)
    if (await stat(out).then((s) => s.size > 0).catch(() => false)) return MATTE_FILE
    await this.helper().matte(join(current.projectDir, current.project.recording.camera.file), out)
    return MATTE_FILE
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

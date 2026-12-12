import { BrowserWindow, ipcMain, screen } from 'electron'
import type { RecordingService, SessionSnapshot } from './recording'
import { createOverlayWindow } from './windows'

const WIDTH = 480
const HEIGHT = 64
const MARGIN = 24

/**
 * The floating recording widget (specs 22–26, 32): clock, pause/resume,
 * marker, flag, restart, cancel and stop. Excluded from the capture by process id.
 */
export class Widget {
  private window: BrowserWindow | null = null

  constructor(
    private readonly recording: RecordingService,
    private readonly onStop: () => Promise<void>
  ) {
    ipcMain.handle('widget:state', () => recording.snapshot())
    ipcMain.handle('widget:stop', () => this.onStop())
    ipcMain.handle('widget:pause', () => recording.pause())
    ipcMain.handle('widget:resume', () => recording.resume())
    ipcMain.handle('widget:marker', () => recording.addMarker())
    ipcMain.handle('widget:flag', () => recording.addFlag())
    // The widget asks first, inline (dogfood 2026-12-12: an app-modal dialog could not be seen from another Space and the call waited on it).
    ipcMain.handle('widget:restart', () => recording.restart().then(() => true))
    ipcMain.handle('widget:cancel', () => recording.cancel().then(() => true))
    recording.on('session', (snapshot: SessionSnapshot | null) => this.window?.webContents.send('widget:update', snapshot))
  }

  show(displayId: number): void {
    this.hide()
    const display = screen.getAllDisplays().find((d) => d.id === displayId) ?? screen.getPrimaryDisplay()
    const { x, y, height } = display.workArea
    const window = createOverlayWindow({ x: x + MARGIN, y: y + height - HEIGHT - MARGIN, width: WIDTH, height: HEIGHT }, 'widget')
    window.once('overlay-loaded' as 'show', () => window.showInactive())
    window.on('closed', () => {
      if (this.window === window) this.window = null
    })
    this.window = window
  }

  hide(): void {
    this.window?.close()
    this.window = null
  }

}

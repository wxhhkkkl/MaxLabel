import { closeWindowsPrint, configureWindowsPrint } from './printing/windowsPrintWorker'
import { app, shell, BrowserWindow, ipcMain, dialog, clipboard, nativeImage, ClipboardItem } from 'electron'
import { join } from 'path'
import { existsSync as exportTargetExists } from 'node:fs'
import { writeBarcodeExport, type ExportCollision } from './barcodeExport'
import { closeCloudWindow } from './cloudService'
import { registerServiceIpc } from './ipc/registerServiceIpc'
import { registerMallIpc } from './ipc/registerMallIpc'
import { registerEntitlementIpc } from './ipc/registerEntitlementIpc'
import { registerUpdateIpc } from './ipc/registerUpdateIpc'
import { initEntitlementService, setDongleState, stopEntitlementService, clearEntitlementMember } from './entitlementService'
import { setMallKickedHandler } from './mallAuth'
import { createConfiguredReader, createDongleWatcher } from './dongle/dongleReader'
import { createVirboxVendorReader } from './dongle/vendorDongleReader'
import { configureVirboxRuntime } from './dongle/virboxRuntime'
import { createDongleReportController } from './dongle/dongleReport'
import { registerFileIpc } from './ipc/registerFileIpc'
import { registerLogIpc } from './ipc/registerLogIpc'
import { registerTemplateIpc } from './ipc/registerTemplateIpc'
import { registerPrintIpc } from './ipc/registerPrintIpc'
import { registerScaleIpc } from './ipc/registerScaleIpc'
import { cancelActiveScaleRead } from './scale/serialScale'
import { validateBarcodeExportPayload, validateDataUrl } from './ipc/validation'
import { assertPathAccess } from './ipc/pathAccess'
import { openPreviewWindow } from './previewWindow'
import { normalizeLanguage, translate } from '../shared/i18n/translate'
import { assertKnownIpcChannel, secureIpcHandler } from './ipc/senderGuard'
import { IPC_CHANNELS } from '../shared/ipcContract'

let mainWindow: BrowserWindow | null = null
let allowMainWindowClose = false
let mallKickedPending = false

function flushMallKickedNotice(): void {
  if (!mallKickedPending || !mainWindow || mainWindow.isDestroyed()) return
  if (mainWindow.webContents.isLoading()) {
    mainWindow.webContents.once('did-finish-load', flushMallKickedNotice)
    return
  }
  mallKickedPending = false
  mainWindow.webContents.send(IPC_CHANNELS.mallKicked)
}

/** 账号在另一台电脑登录后：撤销本机授权并通知界面弹出提示。 */
function notifyMallKicked(): void {
  void clearEntitlementMember()
  mallKickedPending = true
  flushMallKickedNotice()
}

const secureHandle = (channel: string, handler: Parameters<typeof ipcMain.handle>[1]) => { assertKnownIpcChannel(channel); return ipcMain.handle(channel, secureIpcHandler(() => mainWindow, handler as never) as never) }

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1000,
    minHeight: 640,
    show: false,
    autoHideMenuBar: true,
    title: 'MaxLabel',
    backgroundColor: '#F4F3EE',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })

  // 启动即最大化：编辑区高度直接决定可用性，默认 1360×860 在小屏上会把
  // 工具栏/属性栏挤掉。`maximize()` 而不是 `fullscreen: true`——后者会连
  // 任务栏一起盖住，切窗口反而更麻烦。
  win.on('ready-to-show', () => {
    win.maximize()
    win.show()
  })
  win.on('close', (event) => {
    if (allowMainWindowClose) return
    event.preventDefault()
    win.webContents.send(IPC_CHANNELS.closeRequested)
  })
  win.on('closed', () => {
    cancelActiveScaleRead()
    mainWindow = null
    allowMainWindowClose = false
  })

  win.webContents.on('did-finish-load', flushMallKickedNotice)
  win.webContents.setWindowOpenHandler((details) => {
    try {
      const url = new URL(details.url)
      if (url.protocol === 'https:' || url.protocol === 'http:') void shell.openExternal(url.toString()).catch(() => {})
    } catch { /* 忽略非法外部链接。 */ }
    return { action: 'deny' }
  })

  if (process.env['ELECTRON_RENDERER_URL']) {
    void win.loadURL(process.env['ELECTRON_RENDERER_URL']).catch((error) => console.error('渲染页面加载失败', error))
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html')).catch((error) => console.error('渲染页面加载失败', error))
  }
  return win
}

// ---------- IPC：打印预览（独立窗口） ----------
secureHandle('preview:open', async (_event, rawPayload: unknown) => {
  try { return await openPreviewWindow(rawPayload, mainWindow) }
  catch (error) { return { ok: false, message: String((error as { message?: string }).message ?? error) } }
})

registerFileIpc(() => mainWindow)
registerLogIpc(() => mainWindow)
registerServiceIpc(() => mainWindow)
registerMallIpc(() => mainWindow)
registerEntitlementIpc(() => mainWindow)
registerUpdateIpc(() => mainWindow, (allow) => { allowMainWindowClose = allow })

registerTemplateIpc(() => mainWindow)
registerPrintIpc(() => mainWindow)
registerScaleIpc(() => mainWindow)

secureHandle('app:close-window', () => {
  allowMainWindowClose = true
  mainWindow?.close()
})
// ---------- IPC：复制条码图片到剪贴板 ----------
secureHandle('barcode:copy', async (_event, dataUrl: string) => {
  try {
    const img = nativeImage.createFromDataURL(validateDataUrl(dataUrl, '条码图片'))
    if (img.isEmpty()) return { ok: false, message: '图片数据无效', messageKey: 'error.image' }
    await clipboard.write([
      new ClipboardItem({ 'image/png': new Blob([new Uint8Array(img.toPNG())], { type: 'image/png' }) })
    ])
    return { ok: true }
  } catch (e) {
    return { ok: false, message: String((e as { message?: string }).message ?? e) }
  }
})

// ---------- IPC：批量导出条码图片 ----------
secureHandle(
  'export:barcodes',
  async (_event, payload: { items: Array<{ name: string; dataUrl: string }>; dir?: string; language?: unknown }) => {
    try {
      const lang = normalizeLanguage(payload?.language)
      const items = validateBarcodeExportPayload(payload)
      let dir = typeof payload?.dir === 'string' ? payload.dir.trim() : ''
      if (dir) dir = await assertPathAccess(dir, 'write')
      else {
        const opts = {
          title: translate(lang, 'dialog.exportBarcodeDir.title'),
          properties: ['openDirectory'] as Array<'openDirectory'>
        }
        const res = mainWindow ? await dialog.showOpenDialog(mainWindow, opts) : await dialog.showOpenDialog(opts)
        if (res.canceled || !res.filePaths.length) return { canceled: true }
        dir = res.filePaths[0]
      }
      let collision: ExportCollision = 'rename'
      const conflicts = items.filter(item => exportTargetExists(join(dir, item.name))).length
      if (conflicts) {
        const prompt: Electron.MessageBoxOptions = {
          type: 'warning', defaultId: 0, cancelId: 3,
          message: translate(lang, 'export.conflicts', { count: conflicts }),
          buttons: ['rename', 'skip', 'overwrite', 'cancel'].map(action => translate(lang, 'export.conflict.' + action))
        }
        const choice = mainWindow ? await dialog.showMessageBox(mainWindow, prompt) : await dialog.showMessageBox(prompt)
        if (choice.response === 3) return { canceled: true }
        collision = choice.response === 2 ? 'overwrite' : choice.response === 1 ? 'skip' : 'rename'
      }
      const result = await writeBarcodeExport(dir, items, collision)
      return { canceled: false, ok: true, dir, count: result.count, ...(result.warnings.length ? { message: translate(lang, 'dialog.exportBarcodes.warning', { count: result.warnings.length }) } : {}) }
    } catch (error) {
      return { ok: false, message: String((error as { message?: string }).message ?? error), messageKey: 'error.export' }
    }
  }
)

// ---------- 应用生命周期 ----------
app.whenReady().then(async () => {
  configureVirboxRuntime({
    packaged: app.isPackaged,
    appPath: app.getAppPath(),
    userDataPath: app.getPath('userData')
  })
  if (process.platform === 'win32') {
    const root = app.isPackaged ? process.resourcesPath : join(__dirname, '../../native/bin', 'x64')
    configureWindowsPrint(root, app.getPath('userData'))
  }
  // 云服务部署在用户服务器上，客户端不本地拉起后端；
  // 打开云服务窗口/在线激活时按配置的服务器地址直连。
  mainWindow = createWindow()
  setMallKickedHandler(notifyMallKicked)
  const reportController = createDongleReportController({ appVersion: app.getVersion() })
  let latestDongleState: Parameters<typeof setDongleState>[0] | null = null
  const applyAndBroadcastDongle = (state: Parameters<typeof setDongleState>[0]): void => {
    latestDongleState = reportController.applyState(state)
    setDongleState(latestDongleState)
  }
  const dongleWatcher = createDongleWatcher(createConfiguredReader({
    packaged: app.isPackaged,
    env: process.env,
    vendorRead: createVirboxVendorReader()
  }), {
    onChange: (state) => {
      applyAndBroadcastDongle(state)
      void reportController.reportNow().then(() => {
        if (latestDongleState) applyAndBroadcastDongle(latestDongleState)
      })
    }
  })
  void initEntitlementService((state) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC_CHANNELS.entitlementChanged, state)
    }
  }).then(() => {
    dongleWatcher.start()
    reportController.start()
  })
  app.on('before-quit', () => {
    dongleWatcher.stop()
    reportController.stop()
    stopEntitlementService()
  })
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      mainWindow = createWindow()
    }
  })
}).catch((error) => {
  console.error('应用启动失败', error)
  app.quit()
})

app.on('will-quit', closeWindowsPrint)

app.on('window-all-closed', () => {
  closeCloudWindow()
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

app.on('before-quit', () => {
  closeCloudWindow()
})

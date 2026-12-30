import { currentWindowsQueue, printableArea } from '../printing/windowsPrintWorker'
import { app, BrowserWindow, dialog, ipcMain as electronIpcMain, type WebContents } from 'electron'
import { spawn } from 'node:child_process'
import { randomUUID } from 'crypto'
import { mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from 'fs/promises'
import { join } from 'path'
import { pathToFileURL } from 'url'
import { tmpdir } from 'os'
import iconv from 'iconv-lite'
import { IPC_CHANNELS, type CommandPayload, type NativeTextRasterResult } from '../../shared/ipcContract'
import { validateNativeTextRequest } from '../../shared/print/nativeText'
import { rasterizeNativeText } from '../printing/gdiText'
import { listWindowsComPorts, listWindowsPrinterDevices, listWindowsPrinterFacts, listWindowsUsbPrinterPorts, queryCommand, sendCommand, type WindowsPrinterFacts } from '../printing/commandTransport'
import { ensureWindowsPrinterQueue, isManagedQueueName } from '../printing/printerQueue'
import { validateCommandFilePayload, validateCommandPayload, validatePrintJobId, validatePrintPayload } from './validation'
import { assertPathAccess } from './pathAccess'
import { readBoundedFile } from './validation'
import { MAX_COMMAND_FILE_BYTES } from '../../shared/print/limits'
import { buildDriverPrintHtml } from '../printing/driverPrintHtml'
import { printGdiJob } from '../printing/gdiPrint'
import { runDriverPrint, type DriverPrintAttempt } from '../printing/driverPrintFlow'
import { printReceipts, processExists, validateBatchReceipt } from '../printing/printReceipts'
import type { PrintTransportResult } from '../../shared/ipcContract'
import { assertKnownIpcChannel, secureIpcHandler } from './senderGuard'
import { normalizeLanguage, translate } from '../../shared/i18n/translate'

function commandBuffer(payload: CommandPayload): Buffer {
  const encode = (value: string) => payload.encoding === 'gbk' ? iconv.encode(value, 'gb18030') : Buffer.from(value, 'utf8')
  return payload.segments
    ? Buffer.concat(payload.segments.map((segment) => segment.type === 'text' ? encode(segment.str) : Buffer.from(segment.data)))
    : encode(payload.text ?? '')
}

const activePrintJobs = new Map<string, { controller: AbortController; cancel: () => void }>()

function jobIdOrCreate(raw: unknown): string {
  return raw === undefined ? randomUUID() : validatePrintJobId(raw)
}

function canceledResult(message = '已取消打印'): PrintTransportResult {
  return { ok: false, canceled: true, status: 'canceled', message }
}

async function atomicWriteBuffer(filePath: string, data: Uint8Array): Promise<void> {
  const temporary = `${filePath}.${randomUUID()}.tmp`
  try {
    await writeFile(temporary, data)
    await rename(temporary, filePath)
  } finally {
    await rm(temporary, { force: true }).catch(() => {})
  }
}

export function registerPrintIpc(getWindow: () => BrowserWindow | null): void {
  const secureHandle = (channel: string, handler: Parameters<typeof electronIpcMain.handle>[1]) => { assertKnownIpcChannel(channel); return electronIpcMain.handle(channel, secureIpcHandler(getWindow, handler as never) as never) }
  interface PrintSession {
    jobs: Set<string>
    pending: Set<Promise<unknown>>
  }
  const sessions = new WeakMap<WebContents, PrintSession>()
  const observed = new WeakSet<WebContents>()
  const owners = new Map<string, PrintSession>()
  const endingSessions = new Set<Promise<void>>()
  const receipts = () => printReceipts(join(app.getPath('userData'), 'print-recovery'), process.pid,
    (pid, id) => pid === process.pid ? owners.has(id) : processExists(pid))

  function sessionFor(sender: WebContents): PrintSession {
    let session = sessions.get(sender)
    if (!session) {
      session = { jobs: new Set(), pending: new Set() }
      sessions.set(sender, session)
    }
    if (!observed.has(sender)) {
      observed.add(sender)
      const endSession = () => {
        const ended = sessions.get(sender)
        if (!ended) return
        sessions.delete(sender)
        for (const id of ended.jobs) {
          const active = activePrintJobs.get(id)
          active?.controller.abort()
          active?.cancel()
        }
        const cleanup = (async () => {
          await Promise.allSettled(ended.pending)
          const journal = receipts()
          await Promise.allSettled([...ended.jobs].map(async (id) => {
            try {
              await journal.finish(id, false)
            } finally {
              owners.delete(id)
              await stageCommand(id)
            }
          }))
        })()
        endingSessions.add(cleanup)
        void cleanup.finally(() => endingSessions.delete(cleanup)).catch(() => {})
      }
      sender.on('did-start-navigation', (details) => {
        if (details.isMainFrame && !details.isSameDocument) endSession()
      })
      sender.on('render-process-gone', endSession)
      sender.once('destroyed', endSession)
    }
    return session
  }

  const ipcMain = {
    handle(channel: string, handler: Parameters<typeof electronIpcMain.handle>[1]) {
      const stagedChannel = channel === IPC_CHANNELS.printStage
      const submits = channel === IPC_CHANNELS.printLabel || channel === IPC_CHANNELS.printCommand || channel === IPC_CHANNELS.printGdi
      if (!stagedChannel && !submits) return secureHandle(channel, handler)
      return secureHandle(channel, async (event, ...args) => {
        const rawId: unknown = args[stagedChannel ? 0 : 1]
        const batch: unknown = args[stagedChannel ? 1 : 2]
        if (batch === undefined && !stagedChannel) return handler(event, ...args)
        let id: string
        try { id = validatePrintJobId(rawId) }
        catch { return handler(event, ...args) }
        const session = sessionFor(event.sender)
        const existing = owners.get(id)
        if (existing && existing !== session) throw new Error('打印任务属于另一个窗口会话')
        if (batch !== undefined) {
          owners.set(id, session)
          session.jobs.add(id)
        }
        const pending = Promise.resolve(handler(event, ...args))
        session.pending.add(pending)
        try { return await pending }
        finally { session.pending.delete(pending) }
      })
    }
  }
  const staged = new Map<string, { dir: string; bytes: number; ready: boolean; ports: CommandPayload['port'][] }>()
  const staging = new Set<string>()
  let spoolRoot: Promise<string> | undefined
  const getSpoolRoot = () => spoolRoot ??= (async () => {
    const root = join(app.getPath('userData'), 'print-spool')
    await mkdir(root, { recursive: true })
    for (const name of await readdir(root)) {
      const match = /^(\d+)-[a-zA-Z0-9]+$/.exec(name)
      if (!match) continue
      try { process.kill(Number(match[1]), 0) }
      catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ESRCH') {
          await rm(join(root, name), { recursive: true, force: true }).catch(() => {})
        }
      }
    }
    return root
  })().catch((error) => {
    spoolRoot = undefined
    throw error
  })
  async function stageCommand(id: string, batch?: { index: number; final: boolean; payload: unknown }) {
    let spool = staged.get(id)
    if (!batch) {
      if (spool) {
        await rm(spool.dir, { recursive: true, force: true })
        staged.delete(id)
      }
      return
    }
    if (typeof batch.final !== 'boolean' || spool?.ready || batch.index !== (spool?.ports.length ?? 0) + 1) throw new Error('打印批次顺序无效')
    const payload = validateCommandPayload(batch.payload)
    const data = commandBuffer(payload)
    if (data.length > 64 * 1024 * 1024 || (spool?.bytes ?? 0) + data.length > 512 * 1024 * 1024) {
      throw new Error('待发送打印指令超过大小限制，请减少单次打印数量')
    }
    if (!spool) {
      const root = await getSpoolRoot()
      spool = { dir: await mkdtemp(join(root, process.pid + '-')), bytes: 0, ready: false, ports: [] }
      staged.set(id, spool)
    }
    await writeFile(join(spool.dir, String(batch.index)), data, { mode: 0o600, flag: 'wx' })
    spool.bytes += data.length
    spool.ports.push(payload.port)
    spool.ready = batch.final
  }
  ipcMain.handle(IPC_CHANNELS.printStage, async (_event, rawId: unknown, batch?: { index: number; final: boolean; payload: unknown }) => {
    const id = validatePrintJobId(rawId)
    if (activePrintJobs.has(id) || staging.has(id)) throw new Error('打印任务正在处理')
    staging.add(id)
    try { await stageCommand(id, batch) }
    finally { staging.delete(id) }
  })
  ipcMain.handle(IPC_CHANNELS.printRecovery, async (event, rawIds?: unknown) => {
    await Promise.allSettled(endingSessions)
    const journal = receipts()
    if (rawIds !== undefined) {
      if (Array.isArray(rawIds)) {
        const ids = rawIds.map(validatePrintJobId)
        if (ids.some((id) => activePrintJobs.has(id))) throw new Error('打印任务仍在提交')
        for (const id of ids) await journal.acknowledge(id)
      } else {
        const action = rawIds as { jobId?: unknown; discard?: unknown } | null
        if (!action || typeof action.discard !== 'boolean') throw new Error('待核对任务操作无效')
        const id = validatePrintJobId(action.jobId)
        if (activePrintJobs.has(id)) throw new Error('打印任务仍在提交')
        const session = sessions.get(event.sender)
        if (session && owners.get(id) === session) {
          const finishing = journal.finish(id, action.discard)
          session.pending.add(finishing)
          try { await finishing }
          finally {
            session.pending.delete(finishing)
            owners.delete(id)
            session.jobs.delete(id)
          }
        }
      }
      return { jobs: [], unreadableCount: 0 }
    }
    await getSpoolRoot().catch(() => {})
    const result = await journal.pending()
    return { ...result, jobs: result.jobs.filter((entry) => !activePrintJobs.has(entry.jobId)) }
  })
  ipcMain.handle('printers:ensure-queue', async (_e, portName: unknown, queueHint: unknown) => {
    try {
      // E2E/自动化不创建真实系统队列，避免弹 UAC 和污染测试机打印机列表。
      if (!app.isPackaged && process.env.MAXLABEL_TEST_SKIP_PRINTER_QUEUE === '1') {
        return { ok: true, queueName: 'MaxLabel test queue', created: false }
      }
      return await ensureWindowsPrinterQueue(portName, typeof queueHint === 'string' ? queueHint : '')
    } catch (error) {
      return {
        ok: false,
        message: String((error as { message?: string }).message ?? error),
        messageKey: 'error.printerList'
      }
    }
  })
  /**
   * 打印用 GDI 文本光栅化：小字号中文交给 Windows GDI（1bpp，字体内嵌点阵/ hinting），
   * 渲染层把返回的单色位图贴进打印页，避免浏览器轮廓渲染在 203dpi 下断笔。
   * 仅 Windows；非 Windows/非法载荷返回 ok:false，渲染层回退 Skia。
   */
  ipcMain.handle(IPC_CHANNELS.nativeTextRasterize, async (_e, rawPayload: unknown): Promise<NativeTextRasterResult> => {
    try {
      const request = validateNativeTextRequest(rawPayload)
      const bitmap = rasterizeNativeText(request)
      return {
        ok: true,
        width: bitmap.width,
        height: bitmap.height,
        bytesPerRow: bitmap.bytesPerRow,
        lines: bitmap.lines,
        layout: bitmap.layout,
        bytes: Buffer.from(bitmap.bytes).toString('base64')
      }
    } catch (error) {
      return { ok: false, message: String((error as { message?: string }).message ?? error) }
    }
  })
  ipcMain.handle('ports:list', async () => {
    try {
      // 串口（COM）与 USB 打印机端口（真机属性对话框的「端口(O)」下拉）一次取回。
      const [comPorts, usbPrinterPorts] = await Promise.all([listWindowsComPorts(), listWindowsUsbPrinterPorts()])
      return { ok: true, comPorts, usbPrinterPorts }
    }
    catch (error) { return { ok: false, comPorts: [], usbPrinterPorts: [], message: String((error as { message?: string }).message ?? error), messageKey: 'error.printerList' } }
  })
  /**
   * 打印机属性 →「工具」页：「发送打印机命令 / 发送文件到打印机」。
   * 真机（`parity/reference/labelshop/PROBE-round106.md` §6）的操作下拉只有这两项：
   * 前者把输入的命令直接发给打印机；后者弹「打开」对话框选一个文件后把内容发给打印机。
   */
  ipcMain.handle('command:send-file', async (_event, rawPayload: unknown, rawJobId?: unknown) => {
    let payload: ReturnType<typeof validateCommandFilePayload>
    try { payload = validateCommandFilePayload(rawPayload) }
    catch (error) { return { ok: false, status: 'failed', message: String((error as { message?: string }).message ?? error) } }
    let jobId: string
    try { jobId = jobIdOrCreate(rawJobId) }
    catch (error) { return { ok: false, status: 'failed', message: String((error as { message?: string }).message ?? error) } }
    if (activePrintJobs.has(jobId)) return { ok: false, status: 'failed', message: '打印任务 ID 重复，已拒绝重复提交' }
    let data: Buffer
    try {
      const filePath = await assertPathAccess(payload.filePath, 'read')
      data = await readBoundedFile(filePath, MAX_COMMAND_FILE_BYTES)
    } catch (error) {
      return { ok: false, status: 'failed', message: '读取要发送的文件失败：' + String((error as { message?: string }).message ?? error), messageKey: 'error.fileAccess' }
    }
    const controller = new AbortController()
    const active = { controller, cancel: () => controller.abort() }
    activePrintJobs.set(jobId, active)
    try { return await sendCommand(data, payload.port, controller.signal) }
    finally { if (activePrintJobs.get(jobId) === active) activePrintJobs.delete(jobId) }
  })
  ipcMain.handle(IPC_CHANNELS.printableArea, (_event, name, width, height) => printableArea(name, width, height))
  ipcMain.handle('printers:list', async (event, mode?: unknown) => {
    // Match the default shown in the list to the queue used for submission. Never
    // substitute an arbitrary queue when Windows cannot identify a default.
    const nativeDefault = currentWindowsQueue().catch(() => undefined)
    if (mode === 'default') {
      const name = (await nativeDefault) || (await listWindowsPrinterFacts()).defaultName
      const printers = name
        ? [{ name, displayName: name, status: 0, isDefault: true, hasQueue: true, internal: isManagedQueueName(name) }] : []
      return { ok: true, printers }
    }
    // 「没有队列的 USB 设备」最终会被渲染层过滤掉，正常路径不再为它多起一个 PowerShell
    // （Get-PnpDevice 单次约 1s，还会和其它 PowerShell 抢 CPU）；只有系统队列枚举失败时
    // 才回退到设备枚举，保证下拉至少能列出设备。
    const messages: string[] = []
    const [systemResult, factsResult] = await Promise.allSettled([
      (event.sender as WebContents).getPrintersAsync(),
      listWindowsPrinterFacts()
    ])
    let systemPrinters: Array<{ name: string; displayName: string; status: number }> = []
    if (systemResult.status === 'fulfilled') {
      systemPrinters = systemResult.value.map((printer) => ({ name: printer.name, displayName: printer.displayName ?? printer.name, status: 0, hasQueue: true }))
    } else {
      messages.push('系统打印队列枚举失败：' + String((systemResult.reason as { message?: string })?.message ?? systemResult.reason))
    }
    let devicePrinters: Array<{ name: string; displayName: string; status: number; hasQueue: boolean }> = []
    if (systemResult.status !== 'fulfilled') {
      try {
        devicePrinters = (await listWindowsPrinterDevices()).map((printer) => ({ ...printer, hasQueue: false }))
      } catch (error) {
        messages.push('打印设备枚举失败：' + String((error as { message?: string })?.message ?? error))
      }
    }
    const facts: WindowsPrinterFacts = factsResult.status === 'fulfilled'
      ? factsResult.value
      : { ports: {}, defaultName: '' }
    const defaultName = (await nativeDefault) || facts.defaultName
    // A newly installed or shared default can be missing from Electron's list.
    if (defaultName) systemPrinters.push({ name: defaultName, displayName: defaultName, status: 0 })
    const seen = new Set<string>()
    const merged = [...systemPrinters, ...devicePrinters].filter((printer) => {
      const key = printer.name.trim().toLowerCase()
      if (!key || seen.has(key)) return false
      seen.add(key)
      return true
    })
    // 「位置」列的数据来源：Windows 打印队列的端口名（真机 `PORTPROMPT:` 那种）。
    // 取不到就留空，让调用方决定回退文案，不要在这里编一个假端口。
    const withFacts = merged.map((printer) => {
      const key = printer.name.trim().toLowerCase()
      const port = facts.ports[key]
      const isDefault = defaultName !== '' && key === defaultName.toLowerCase()
      return {
        ...printer,
        ...(port ? { port } : {}),
        ...(isDefault ? { isDefault: true } : {}),
        // 应用自己建的 USB 直连队列：渲染层不进「Windows 打印机」列表。
        ...(isManagedQueueName(printer.name) ? { internal: true } : {})
      }
    })
    return { ok: true, printers: withFacts, ...(messages.length ? { message: messages.join('；') } : {}) }
  })
  ipcMain.handle('print-label', async (_event, rawPayload: unknown, rawJobId?: unknown, rawReceipt?: unknown) => {
    const lang = normalizeLanguage((rawPayload as { language?: unknown } | undefined)?.language)
    let payload: ReturnType<typeof validatePrintPayload>
    try { payload = validatePrintPayload(rawPayload) }
    catch (error) { return { ok: false, status: 'failed', message: String((error as { message?: string }).message ?? error) } }
    let jobId: string
    try { jobId = jobIdOrCreate(rawJobId) }
    catch (error) { return { ok: false, status: 'failed', message: String((error as { message?: string }).message ?? error) } }
    if (activePrintJobs.has(jobId)) return { ok: false, status: 'failed', message: '打印任务 ID 重复，已拒绝重复提交' }
    const controller = new AbortController()
    let resolvePrint: ((result: DriverPrintAttempt) => void) | undefined
    let canceled = false
    let driverStarted = false
    let saveResult: ((result: PrintTransportResult) => Promise<PrintTransportResult>) | undefined
    let window: BrowserWindow
    try {
      window = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } })
    } catch (error) {
      return { ok: false, status: 'failed', message: String((error as { message?: string }).message ?? error) }
    }
    const active = {
      controller,
      cancel: () => {
        canceled = true
        resolvePrint?.('canceled')
        if (!window.isDestroyed()) window.destroy()
      }
    }
    activePrintJobs.set(jobId, active)
    let tempDir: string | undefined
    let cleanupPromise: Promise<void> | undefined
    const cleanup = (): Promise<void> => {
      if (!tempDir) return Promise.resolve()
      if (!cleanupPromise) cleanupPromise = rm(tempDir, { recursive: true, force: true }).catch(() => {})
      return cleanupPromise
    }
    window.on('closed', cleanup)
    try {
      tempDir = join(tmpdir(), `maxlabel-print-${randomUUID()}`)
      await mkdir(tempDir, { recursive: true })
      const htmlPages: Array<{ svg?: string; dataUrl?: string; copies: number }> = []
      for (const [index, page] of payload.pages.entries()) {
        if (controller.signal.aborted) return canceledResult()
        if ('svg' in page) {
          htmlPages.push({ svg: page.svg, copies: page.copies ?? 1 })
          continue
        }
        const comma = page.dataUrl.indexOf(',')
        if (comma < 0) throw new Error(`第 ${index + 1} 页打印图片无效`)
        const filePath = join(tempDir, `p${index}.png`)
        await writeFile(filePath, Buffer.from(page.dataUrl.slice(comma + 1), 'base64'))
        htmlPages.push({ dataUrl: pathToFileURL(filePath).toString(), copies: page.copies ?? 1 })
      }
      if (controller.signal.aborted) return canceledResult()
      const document = buildDriverPrintHtml(htmlPages, payload.widthMm, payload.heightMm)
      const htmlPath = join(tempDir, 'index.html')
      await writeFile(htmlPath, document.html, 'utf8')
      await window.loadFile(htmlPath)
      if (controller.signal.aborted) return canceledResult()
      const receipt = validateBatchReceipt(rawReceipt)
      if (receipt) saveResult = await receipts().begin(jobId, receipt)
      if (controller.signal.aborted) return await (saveResult?.(canceledResult()) ?? canceledResult())
      const print = (silent: boolean) => new Promise<DriverPrintAttempt>((resolve) => {
        driverStarted = true
        resolvePrint = resolve
        window.webContents.print({
          silent,
          ...(payload.printerName ? { deviceName: payload.printerName } : {}),
          pageSize: { width: Math.round(payload.widthMm * 1000), height: Math.round(payload.heightMm * 1000) },
          margins: { marginType: 'none' }, printBackground: true, copies: document.copies
        }, (ok, reason) => resolve(ok ? 'accepted' : reason === 'Print job canceled' ? 'canceled' : 'failed'))
      })
      // 先静默（对齐原版 GDI 的效果）；静默被拒才弹对话框。
      // The system print dialog is attached to this window. On Windows a hidden
      // parent leaves the dialog invisible, so show the window without stealing
      // focus while the dialog is open.
      const outcome = await runDriverPrint(payload.printerName, print, {
        onDialog: () => window.showInactive(),
        isCanceled: () => controller.signal.aborted || canceled
      })
      const result: PrintTransportResult = outcome.ok
        ? outcome.usedDialog
          ? { ok: false, status: 'unknown', messageKey: 'print.status.driverDialogUnverified' }
          : { ok: true, status: 'accepted', message: translate(lang, 'status.printSubmitted') }
        : canceled && driverStarted ? { ok: false, status: 'unknown', message: '已请求取消，系统打印队列接收结果未知' }
          : outcome.canceled ? canceledResult() : { ok: false, status: 'failed', message: '系统打印任务未提交' }
      return await (saveResult?.(result) ?? result)
    } catch (error) {
      await cleanup()
      const result: PrintTransportResult = driverStarted
        ? { ok: false, status: 'unknown', message: String((error as Error).message ?? error) }
        : canceled ? canceledResult() : { ok: false, status: 'failed', message: String((error as Error).message ?? error) }
      return await (saveResult?.(result) ?? result)
    } finally {
      if (activePrintJobs.get(jobId) === active) activePrintJobs.delete(jobId)
      setTimeout(() => { if (!window.isDestroyed()) window.destroy() }, 800)
    }
  })
  ipcMain.handle('print:command', async (_event, rawPayload: unknown, rawJobId?: unknown, rawReceipt?: unknown) => {
    const lang = normalizeLanguage((rawPayload as { language?: unknown } | undefined)?.language)
    let receipt: ReturnType<typeof validateBatchReceipt>
    let jobId: string
    try {
      receipt = validateBatchReceipt(rawReceipt)
      jobId = jobIdOrCreate(rawJobId)
    } catch (error) {
      return { ok: false, status: 'failed', message: String((error as { message?: string }).message ?? error) }
    }
    if (activePrintJobs.has(jobId) || staging.has(jobId)) return { ok: false, status: 'failed', message: '打印任务正在处理，已拒绝重复提交' }
    const controller = new AbortController()
    const active = { controller, cancel: () => controller.abort() }
    activePrintJobs.set(jobId, active)
    try {
      const spool = receipt?.staged ? staged.get(jobId) : undefined
      const port = spool?.ready && receipt ? spool.ports[receipt.index - 1] : undefined
      if (receipt?.staged && !port) throw new Error('待发送打印批次不存在')
      const payload = port ? undefined : validateCommandPayload(rawPayload)
      const data = spool && receipt ? await readFile(join(spool.dir, String(receipt.index))) : commandBuffer(payload!)
      if (data.length > 64 * 1024 * 1024) throw new Error('打印指令超过 64 MB 限制')
      const destination = port ?? payload!.port
      if (destination.type !== 'file') {
        const record = receipt ? await receipts().begin(jobId, receipt) : undefined
        let result: PrintTransportResult
        try { result = await sendCommand(data, destination, controller.signal) }
        catch (error) { result = { ok: false, status: 'unknown', message: String((error as Error).message ?? error) } }
        return await (record?.(result) ?? result)
      }
      if (controller.signal.aborted) return canceledResult()
      const owner = getWindow()
      const options = { title: translate(lang, 'dialog.saveCommandFile.title'), defaultPath: 'label.prn', filters: [{ name: translate(lang, 'dialog.filter.commandFiles'), extensions: ['prn', 'txt', 'bin'] }, { name: translate(lang, 'dialog.filter.allFiles'), extensions: ['*'] }] }
      const result = owner ? await dialog.showSaveDialog(owner, options) : await dialog.showSaveDialog(options)
      if (result.canceled || !result.filePath) return canceledResult(translate(lang, 'status.exportCanceled'))
      if (controller.signal.aborted) return canceledResult()
      await atomicWriteBuffer(result.filePath, data)
      return { ok: true, status: 'accepted', bytesWritten: data.byteLength, message: translate(lang, 'status.commandFileWritten', { path: result.filePath }) }
    } catch (error) {
      if (controller.signal.aborted) return canceledResult()
      return { ok: false, status: 'failed', message: String((error as { message?: string }).message ?? error) }
    } finally { if (activePrintJobs.get(jobId) === active) activePrintJobs.delete(jobId) }
  })
  ipcMain.handle(IPC_CHANNELS.printGdi, async (_event, rawPayload: unknown, rawJobId?: unknown, rawReceipt?: unknown) => {
    const jobId = jobIdOrCreate(rawJobId)
    const receipt = validateBatchReceipt(rawReceipt)
    if (activePrintJobs.has(jobId) || staging.has(jobId)) {
      return { ok: false, status: 'failed', message: '打印任务正在处理，已拒绝重复提交' }
    }
    const controller = new AbortController()
    const active = { controller, cancel: () => controller.abort() }
    activePrintJobs.set(jobId, active)
    try {
      const record = receipt ? await receipts().begin(jobId, receipt) : undefined
      const result = await printGdiJob(rawPayload as import('../../shared/print/gdiPrint').GdiPrintJob, controller.signal)
      return await (record?.(result) ?? result)
    } catch (error) {
      return { ok: false, status: 'unknown', message: String(error) }
    } finally {
      if (activePrintJobs.get(jobId) === active) activePrintJobs.delete(jobId)
    }
  })
  ipcMain.handle('printer:query', async (_event, rawPayload: unknown) => {
    let payload: ReturnType<typeof validateCommandPayload>
    try { payload = validateCommandPayload(rawPayload) }
    catch (error) { return { ok: false, message: String((error as { message?: string }).message ?? error) } }
    if (payload.port.type === 'driver' || payload.port.type === 'file') {
      return { ok: false, message: '当前端口类型不支持读取打印机计数器（请使用 TCP / COM / USB 原生直连）' }
    }
    let data: Buffer
    try { data = commandBuffer(payload) }
    catch (error) { return { ok: false, message: String((error as { message?: string }).message ?? error) } }
    const rawTimeout = (rawPayload as { timeoutMs?: unknown } | null)?.timeoutMs
    const timeoutMs = typeof rawTimeout === 'number' && Number.isFinite(rawTimeout)
      ? Math.max(300, Math.min(8000, Math.round(rawTimeout)))
      : 2500
    try {
      return await queryCommand(data, payload.port, { timeoutMs })
    } catch (error) {
      return { ok: false, message: String((error as { message?: string }).message ?? error) }
    }
  })
  ipcMain.handle('printer:driver-settings', async (_event, rawPayload: unknown) => {
    try {
      if (process.platform !== 'win32') return { ok: false, message: '当前平台不支持打开 Windows 驱动打印设置' }
      const value = (rawPayload ?? {}) as { printerName?: unknown; mode?: unknown }
      const name = typeof value.printerName === 'string' ? value.printerName.trim() : ''
      if (!name || name.length > 255) return { ok: false, message: '打印机名称无效' }
      // 不再用 WMI 名单预先拦截：Electron 与 Win32_Printer 的队列名偶尔不完全一致，
      // 误判会直接挡住入口。名称是否有效交给 printui 自己提示。
      // /e = 打印首选项（纸张、质量等，驱动打印实际使用的设置）；/p = 打印机属性。
      const mode = value.mode === 'properties' ? '/p' : '/e'
      const rundll32 = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'rundll32.exe')
      await new Promise<void>((resolve, reject) => {
        const child = spawn(rundll32, ['printui.dll,PrintUIEntry', mode, '/n', name], { detached: true, stdio: 'ignore' })
        child.once('error', reject)
        child.once('spawn', () => { child.unref(); resolve() })
      })
      return { ok: true }
    } catch (error) {
      return { ok: false, message: String((error as { message?: string }).message ?? error) }
    }
  })
  ipcMain.handle('print:cancel', async (_event, rawJobId: unknown) => {
    try {
      const jobId = validatePrintJobId(rawJobId)
      const active = activePrintJobs.get(jobId)
      if (!active) return { ok: true, canceled: false, message: '打印任务已结束' }
      active.controller.abort()
      active.cancel()
      return { ok: true, canceled: true }
    } catch (error) {
      return { ok: false, canceled: false, message: String((error as { message?: string }).message ?? error) }
    }
  })
}

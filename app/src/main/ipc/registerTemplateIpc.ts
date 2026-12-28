import { app, dialog, ipcMain as electronIpcMain, type BrowserWindow } from 'electron'
import { existsSync } from 'fs'
import { mkdir, readdir, rename, rm, stat, writeFile } from 'fs/promises'
import { createHash, randomUUID } from 'crypto'
import { basename, dirname, isAbsolute, join, resolve } from 'path'
import { MAX_TEMPLATE_BYTES, readBoundedFile, redactTemplateJson, validateTemplatePath } from './validation'
import { decodeTemplateContent } from './lsdxEncoding'
import { ensureDirectory } from '../fsUtils'
import { assertPathAccess, grantPath, grantTemplateDirectory, inside } from './pathAccess'
import { assertKnownIpcChannel, secureIpcHandler } from './senderGuard'
import { normalizeLanguage, translate } from '../../shared/i18n/translate'
import { assertEditable } from './editableGuard'

function errorMessageKey(error: unknown, fallback: string): string {
  const key = (error as { messageKey?: unknown })?.messageKey
  return typeof key === 'string' && key ? key : fallback
}

const MAX_LOCAL_TEMPLATES = 1000
const MAX_LOCAL_TEMPLATE_BYTES = 256 * 1024 * 1024

function templatesDir(): string {
  return join(app.getPath('userData'), 'templates')
}

function diskVersion(content: string | Buffer): string {
  return createHash('sha256').update(content).digest('hex')
}

async function atomicWriteText(path: string, content: string, expectedVersion?: string): Promise<void> {
  const temporary = `${path}.${randomUUID()}.tmp`
  try {
    await writeFile(temporary, content, 'utf-8')
    if (expectedVersion !== undefined) {
      const current = await readBoundedFile(path, MAX_TEMPLATE_BYTES)
      if (diskVersion(current) !== expectedVersion) {
        throw Object.assign(new Error('模板文件已在外部修改'), { messageKey: 'error.templateConflict' })
      }
    }
    await rename(temporary, path)
  } finally {
    await rm(temporary, { force: true }).catch(() => {})
  }
}

export function registerTemplateIpc(getWindow: () => BrowserWindow | null, args = process.argv.slice(1)): void {
  const secureHandle = (channel: string, handler: Parameters<typeof electronIpcMain.handle>[1]) => { assertKnownIpcChannel(channel); return electronIpcMain.handle(channel, secureIpcHandler(getWindow, handler as never) as never) }
  const ipcMain = { handle: secureHandle }
  // Explorer supplies an absolute filename. Never grant a renderer-supplied path here.
  let startupFile = args.find(arg => isAbsolute(arg) && /\.(?:msdx|lsdx)$/i.test(arg))
  ipcMain.handle('template:takeStartupPath', async () => {
    const path = startupFile
    startupFile = undefined
    if (!path) return null
    const file = validateTemplatePath(path)
    if (!(await stat(file)).isFile()) return null
    await grantPath(file, /\.lsdx$/i.test(file) ? ['read'] : ['read', 'write'])
    await grantTemplateDirectory(file)
    return file
  })

  ipcMain.handle('template:save', async (_event, json: string, suggestedName: string, selectOnly?: boolean, language?: unknown) => {
    const lang = normalizeLanguage(language)
    try {
      const base = basename(suggestedName || '未命名').replace(/\.(msdx|json|lsdx)$/i, '')
      const options = {
        defaultPath: base + '.msdx',
        filters: [
          { name: translate(lang, 'dialog.filter.maxlabelTemplates'), extensions: ['msdx'] },
          { name: translate(lang, 'dialog.filter.compatJson'), extensions: ['json'] }
        ]
      }
      const win = getWindow()
      const result = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options)
      if (result.canceled || !result.filePath) return { canceled: true }
      await grantPath(result.filePath, ['read', 'write'])
      await grantTemplateDirectory(result.filePath)
      if (selectOnly === true) return { canceled: false, filePath: await assertPathAccess(result.filePath, 'read') }
      assertEditable()
      const path = await assertPathAccess(result.filePath, 'write')
      await atomicWriteText(path, redactTemplateJson(json))
      return { canceled: false, filePath: path }
    } catch (error) {
      return { canceled: false, message: String((error as { message?: string }).message ?? error), messageKey: errorMessageKey(error, 'error.template') }
    }
  })

  ipcMain.handle('template:open', async (_event, language?: unknown) => {
    const lang = normalizeLanguage(language)
    try {
      const options = {
        title: translate(lang, 'dialog.openTemplate.title'),
        filters: [
          { name: translate(lang, 'dialog.filter.labelFiles'), extensions: ['msdx', 'lsdx', 'json'] },
          { name: translate(lang, 'dialog.filter.maxlabelTemplates'), extensions: ['msdx', 'json'] },
          { name: translate(lang, 'dialog.filter.legacyLabelFiles'), extensions: ['lsdx'] }
        ],
        properties: ['openFile'] as Array<'openFile'>
      }
      const win = getWindow()
      // 原生文件对话框位于 CDP / 自动化上下文之外，无法被回归脚本驱动；
      // 与 updater 的 MAXLABEL_UPDATE_URL 同一模式，允许用 MAXLABEL_OPEN_PATH
      // 指定一个文件直接返回（部署与回归用）。未设置时仍走真实对话框。
      const override = String(process.env['MAXLABEL_OPEN_PATH'] ?? '').trim()
      const result = override
        ? { canceled: false, filePaths: [resolve(override)] }
        : win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
      if (result.canceled || !result.filePaths.length) return { canceled: true }
      // 用户选中的模板支持 Ctrl+S；父目录仍只供资源读取。
      await grantPath(result.filePaths[0], ['read', 'write'])
      await grantTemplateDirectory(result.filePaths[0])
      const filePath = await assertPathAccess(result.filePaths[0], 'read')
      const content = decodeTemplateContent(await readBoundedFile(filePath, MAX_TEMPLATE_BYTES), filePath)
      return { canceled: false, filePath, content, diskVersion: diskVersion(content) }
    } catch (error) {
      return { canceled: false, message: String((error as { message?: string }).message ?? error), messageKey: 'error.template' }
    }
  })

  ipcMain.handle('template:openPath', async (_event, filePath: string) => {
    try {
      const path = await assertPathAccess(resolve(validateTemplatePath(filePath)), 'read')
      const content = decodeTemplateContent(await readBoundedFile(path, MAX_TEMPLATE_BYTES), path)
      return { ok: true, filePath: path, content, diskVersion: diskVersion(content) }
    } catch (error) {
      return { ok: false, message: String((error as { message?: string }).message ?? error), messageKey: 'error.template' }
    }
  })

  ipcMain.handle('template:saveTo', async (_event, filePath: string, json: string, expectedVersion?: string) => {
    try {
      assertEditable()
      const path = await assertPathAccess(resolve(validateTemplatePath(filePath)), 'write')
      await ensureDirectory(dirname(path))
      const content = redactTemplateJson(json)
      await atomicWriteText(path, content, expectedVersion)
      return { ok: true, filePath: path, diskVersion: diskVersion(content) }
    } catch (error) {
      return { ok: false, message: String((error as { message?: string }).message ?? error), messageKey: errorMessageKey(error, 'error.template') }
    }
  })

  ipcMain.handle('template:list', async () => {
    const dir = templatesDir()
    try {
      await mkdir(dir, { recursive: true })
      const files = (await readdir(dir)).filter((file) => file.toLowerCase().endsWith('.json'))
      const truncated = files.length > MAX_LOCAL_TEMPLATES
      const items: Array<{ name: string; path: string; mtime: number; size: number; widthMm?: number; heightMm?: number; remark?: string; thumb?: string; customFormat?: boolean; formatKind?: string; objectCount?: number }> = []
      for (const file of files.slice(0, MAX_LOCAL_TEMPLATES)) {
        const path = join(dir, file)
        try {
          const info = await stat(path)
          const item: (typeof items)[number] = { name: file.replace(/\.json$/i, ''), path, mtime: info.mtimeMs, size: info.size }
          try {
            const parsed = JSON.parse((await readBoundedFile(path, MAX_TEMPLATE_BYTES)).toString('utf-8')) as Record<string, unknown>
            // 模板库文件既有裸文档，也有 { format, version, app, doc } 信封；统一取文档层。
            const doc = parsed.format === 'maxlabel-msdx' && parsed.doc && typeof parsed.doc === 'object'
              ? parsed.doc as Record<string, unknown>
              : parsed
            if (typeof doc.widthMm === 'number') item.widthMm = doc.widthMm
            if (typeof doc.heightMm === 'number') item.heightMm = doc.heightMm
            if (typeof doc.remark === 'string') item.remark = doc.remark
            if (typeof doc.thumb === 'string' && doc.thumb.length < 400000) item.thumb = doc.thumb
            if (doc.customFormat === true) item.customFormat = true
            if (typeof doc.formatKind === 'string') item.formatKind = doc.formatKind
            if (Array.isArray(doc.objects)) item.objectCount = doc.objects.length
          } catch { /* 损坏模板仍列出，允许用户删除。 */ }
          items.push(item)
        } catch { /* 单个文件错误不影响模板库。 */ }
      }
      items.sort((a, b) => b.mtime - a.mtime)
      return { ok: true, dir, items, ...(truncated ? { truncated: true } : {}) }
    } catch (error) {
      return { ok: false, message: String((error as { message?: string }).message ?? error), messageKey: 'error.template' }
    }
  })

  ipcMain.handle('template:saveToLib', async (_event, name: string, json: string) => {
    try {
      assertEditable()
      const dir = templatesDir()
      await mkdir(dir, { recursive: true })
      await grantPath(dir, ['read', 'write'], true)
      const cleanJson = redactTemplateJson(json)
      const incomingBytes = Buffer.byteLength(cleanJson, 'utf8')
      const existingFiles = (await readdir(dir)).filter((file) => file.toLowerCase().endsWith('.json'))
      if (existingFiles.length >= MAX_LOCAL_TEMPLATES) return { ok: false, error: `本机模板库最多 ${MAX_LOCAL_TEMPLATES} 个模板`, messageKey: 'error.templateLibrary' }
      let existingBytes = 0
      for (const file of existingFiles) {
        try { existingBytes += (await stat(join(dir, file))).size } catch { /* 文件刚被删除，按当前可见集合继续。 */ }
      }
      if (existingBytes + incomingBytes > MAX_LOCAL_TEMPLATE_BYTES) return { ok: false, error: '本机模板库总容量超过 256 MB', messageKey: 'error.templateLibrary' }
      const safe = (String(name ?? '未命名').replace(/[\\/:*?"<>|]/g, '_').trim() || '未命名').slice(0, 180)
      let path = join(dir, safe + '.json')
      let suffix = 1
      while (existsSync(path)) path = join(dir, `${safe} (${suffix++}).json`)
      await atomicWriteText(path, cleanJson)
      return { ok: true, path }
    } catch (error) {
      return { ok: false, message: String((error as { message?: string }).message ?? error), messageKey: errorMessageKey(error, 'error.template') }
    }
  })

  ipcMain.handle('template:delete', async (_event, filePath: string) => {
    try {
      assertEditable()
      const dir = templatesDir()
      const path = resolve(String(filePath ?? ''))
      if (!inside(dir, path) || !path.toLowerCase().endsWith('.json')) {
        return { ok: false, message: '仅支持删除模板库中的 JSON 模板', messageKey: 'error.template' }
      }
      await rm(path, { force: true })
      return { ok: true }
    } catch (error) {
      return { ok: false, message: String((error as { message?: string }).message ?? error), messageKey: errorMessageKey(error, 'error.template') }
    }
  })
}

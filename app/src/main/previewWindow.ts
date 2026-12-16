import { BrowserWindow, ipcMain, type IpcMainEvent } from 'electron'
import { randomUUID } from 'crypto'
import { mkdir, rm, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { pathToFileURL } from 'url'
import { IPC_CHANNELS } from '../shared/ipcContract'
import { MAX_PREVIEW_DATA_BYTES } from '../shared/print/limits'
import { validateDataUrl, validatePreviewPayload } from './ipc/validation'

const PRINT_FROM_PREVIEW = 'https://maxlabel.invalid/print-preview/submit'
const PAGE_REQUEST_TIMEOUT_MS = 60_000

interface PendingPage {
  resolve: (value: string) => void
  reject: (error: Error) => void
  timer: NodeJS.Timeout
}

/** The preview displays raster samples; its owner runs any actual print job. */
export async function openPreviewWindow(rawPayload: unknown, parent: BrowserWindow | null): Promise<{ ok: true; printRequested: boolean }> {
  const { dataUrl, pages, pageCount, widthMm, heightMm, truncated, language } = validatePreviewPayload(rawPayload)
  const english = language === 'en-US'
  const text = {
    title: english ? 'Print Preview' : '打印预览',
    truncated: english ? ' · showing the first 200 pages only' : ' · 仅显示前 200 页',
    fit: english ? 'Fit' : '适应',
    print: english ? 'Print' : '打印',
    close: english ? 'Close' : '关闭',
    loading: english ? 'Loading…' : '正在加载…',
    loadFailed: english ? 'Failed to load preview page' : '预览页加载失败'
  }
  const imgs = (pages && pages.length ? pages : [dataUrl ?? '']).filter(Boolean)
  const totalPages = pageCount ?? imgs.length
  if (totalPages < imgs.length || totalPages <= 0) throw new Error('预览页数无效')
  const dir = join(tmpdir(), `maxlabel-prev-${randomUUID()}`)
  let prepared = false
  const pageUrls: Array<string | undefined> = new Array(totalPages).fill(undefined)
  const pending = new Map<string, PendingPage>()
  const inflight = new Map<number, Promise<string>>()
  let listenerAttached = false
  const onPageResponse = (event: IpcMainEvent, raw: unknown) => {
    if (!parent || event.sender !== parent.webContents) return
    if (!raw || typeof raw !== 'object') return
    const data = raw as { id?: unknown; ok?: unknown; value?: unknown }
    if (typeof data.id !== 'string' || typeof data.ok !== 'boolean' || typeof data.value !== 'string') return
    const item = pending.get(data.id)
    if (!item) return
    pending.delete(data.id)
    clearTimeout(item.timer)
    if (data.ok) item.resolve(data.value)
    else item.reject(new Error(data.value.slice(0, 500) || text.loadFailed))
  }
  const rejectPending = (reason: string) => {
    for (const [id, item] of pending) {
      clearTimeout(item.timer)
      pending.delete(id)
      item.reject(new Error(reason))
    }
  }
  const requestPageFromRenderer = (index: number): Promise<string> => new Promise((resolve, reject) => {
    if (!parent || parent.isDestroyed() || parent.webContents.isDestroyed()) {
      reject(new Error(english ? 'Preview source window is closed' : '预览所属窗口已关闭'))
      return
    }
    const id = randomUUID()
    const timer = setTimeout(() => {
      pending.delete(id)
      reject(new Error(english ? 'Preview page timed out' : '预览页面加载超时'))
    }, PAGE_REQUEST_TIMEOUT_MS)
    pending.set(id, { resolve, reject, timer })
    parent.webContents.send(IPC_CHANNELS.previewPageRequest, { id, index })
  })
  const ensurePageUrl = (index: number): Promise<string> => {
    const existing = pageUrls[index]
    if (existing) return Promise.resolve(existing)
    const loading = inflight.get(index)
    if (loading) return loading
    const task = (async () => {
      const rendered = validateDataUrl(await requestPageFromRenderer(index), '预览图片')
      const base64 = rendered.split(',')[1] ?? ''
      if (!base64 || Buffer.byteLength(rendered) > MAX_PREVIEW_DATA_BYTES) throw new Error('预览页数据超过限制')
      const path = join(dir, `p${index}.png`)
      await writeFile(path, Buffer.from(base64, 'base64'))
      const url = pathToFileURL(path).toString()
      pageUrls[index] = url
      return url
    })()
    inflight.set(index, task)
    void task.finally(() => { inflight.delete(index) }).catch(() => {})
    return task
  }
  let win: BrowserWindow | undefined
  const servePage = async (index: number) => {
    if (!win || win.isDestroyed() || index < 0 || index >= totalPages) return
    try {
      const url = await ensurePageUrl(index)
      if (win && !win.isDestroyed()) await win.webContents.executeJavaScript(`window.__previewPageReady(${index}, ${JSON.stringify(url)})`)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      if (win && !win.isDestroyed()) {
        await win.webContents.executeJavaScript(`window.__previewPageError(${index}, ${JSON.stringify(message)})`).catch(() => {})
      }
    }
  }
  try {
    await mkdir(dir, { recursive: true })
    for (let i = 0; i < imgs.length; i++) {
      const base64 = String(imgs[i]).split(',')[1] ?? ''
      if (!base64) throw new Error('preview:open: 图片数据无效')
      const path = join(dir, `p${i}.png`)
      await writeFile(path, Buffer.from(base64, 'base64'))
      pageUrls[i] = pathToFileURL(path).toString()
    }
    // Keep file URLs in the lightweight page shell and fetch later pages from
    // the owner window only when the user navigates to them.
    const pageMarkup = Array.from({ length: totalPages }, (_, index) =>
      `<div class="page${index === 0 ? ' active' : ''}"><img${pageUrls[index] ? ` data-src=${JSON.stringify(pageUrls[index])}` : ''} alt=""></div>`).join('')
    const html = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src file:; style-src 'unsafe-inline'; script-src 'unsafe-inline'"><title>${text.title}</title><style>
html,body{margin:0;padding:0;height:100%;background:#3A3F47;font-family:'Segoe UI','Microsoft YaHei',sans-serif}body{display:flex;flex-direction:column;align-items:center;overflow:auto}.bar{display:flex;align-items:center;width:100%;box-sizing:border-box;padding:8px 14px;background:#2C3138;color:#E8EAED;position:sticky;top:0;z-index:5}.bar .t{font-size:13px;font-weight:600}.bar .s{font-size:11px;color:#9AA3AD;margin-left:10px}.zc{display:flex;align-items:center;gap:6px;margin-left:auto}.zc button{background:#3A4049;border:1px solid #4A515B;color:#E8EAED;font-size:13px;line-height:1;padding:5px 10px;border-radius:5px;cursor:pointer}.zc span{font-size:11px;color:#9AA3AD;min-width:44px;text-align:center}.zc input{width:90px;accent-color:#4A90C2;cursor:pointer}.wrap{flex:1;display:flex;align-items:flex-start;justify-content:center;padding:20px;width:100%;box-sizing:border-box}.page{display:none}.page.active{display:block}img{display:block;background:#fff;box-shadow:0 6px 24px rgba(0,0,0,.4);border-radius:4px;border:1px solid #9AA3AD}
@media print{body{display:none}}
 </style></head><body><div class="bar"><span class="t">${text.title}</span><span class="s">${String(widthMm)} × ${String(heightMm)} mm${truncated ? text.truncated : ''}</span><span id="pstatus" class="s"></span><div class="zc"><button id="pprev">‹</button><span id="ppage">1/${totalPages}</span><button id="pnext">›</button><button id="zout">−</button><input id="zrange" type="range" min="25" max="400" step="5" value="100"><span id="zpct">100%</span><button id="zin">＋</button><button id="zfit">${text.fit}</button><button id="z1">1:1</button><button id="pprint" style="margin-left:10px;background:#4A90C2;border:none;color:#fff">${text.print}</button><button id="pclose">${text.close}</button></div></div><div class="wrap">${pageMarkup}</div><script>
(() => {
  const pages = [...document.querySelectorAll('.page')]
  const images = pages.map((page) => page.querySelector('img'))
  const byId = (id) => document.getElementById(id)
  const range = byId('zrange')
  const percent = byId('zpct')
  const previous = byId('pprev')
  const next = byId('pnext')
  const status = byId('pstatus')
  const loadingText = ${JSON.stringify(text.loading)}
  const failedText = ${JSON.stringify(text.loadFailed)}
  let current = 0
  let requestSequence = 0
  const requested = new Set()

  function load(index) {
    const image = images[index]
    if (!image || image.getAttribute('src')) return
    if (image.dataset.src) { image.src = image.dataset.src; return }
    if (requested.has(index)) return
    requested.add(index)
    if (index === current) status.textContent = loadingText
    location.hash = '#page:' + index + ':' + (++requestSequence)
  }

  window.__previewPageReady = (index, url) => {
    const image = images[index]
    if (!image) return
    requested.delete(index)
    image.src = url
  }

  window.__previewPageError = (index, message) => {
    requested.delete(index)
    if (index === current) status.textContent = message || failedText
  }

  function zoom(value) {
    const percentValue = Math.max(25, Math.min(400, value))
    range.value = percentValue
    percent.textContent = percentValue + '%'
    const image = images[current]
    image.style.width = image.naturalWidth * percentValue / 100 + 'px'
    image.style.height = 'auto'
  }

  function fit() {
    const image = images[current]
    if (!image.naturalWidth) return
    const wrap = document.querySelector('.wrap')
    const widthRatio = (wrap.clientWidth - 40) / image.naturalWidth
    const heightRatio = (wrap.clientHeight - 40) / image.naturalHeight
    zoom(Math.min(100, Math.round(Math.min(widthRatio, heightRatio) * 100)))
  }

  function show(index) {
    current = Math.max(0, Math.min(pages.length - 1, index))
    pages.forEach((page, pageIndex) => page.classList.toggle('active', pageIndex === current))
    status.textContent = ''
    load(current)
    byId('ppage').textContent = (current + 1) + '/' + pages.length
    previous.disabled = current === 0
    next.disabled = current === pages.length - 1
    fit()
  }

  images.forEach((image, index) => {
    image.onload = () => {
      requested.delete(index)
      if (index === current) { status.textContent = ''; fit() }
    }
    image.onerror = () => {
      requested.delete(index)
      if (index === current) status.textContent = failedText
    }
  })
  previous.onclick = () => show(current - 1)
  next.onclick = () => show(current + 1)
  range.oninput = () => zoom(Number(range.value))
  byId('zout').onclick = () => zoom(Number(range.value) - 10)
  byId('zin').onclick = () => zoom(Number(range.value) + 10)
  byId('zfit').onclick = fit
  byId('z1').onclick = () => zoom(100)
  byId('pprint').onclick = () => { location.href = ${JSON.stringify(PRINT_FROM_PREVIEW)} }
  byId('pclose').onclick = () => window.close()
  window.onresize = fit
  show(0)
})()
    </script></body></html>`
    const htmlPath = join(dir, 'index.html')
    await writeFile(htmlPath, html, 'utf8')
    const ratio = heightMm > 0 ? widthMm / heightMm : 1
    win = new BrowserWindow({
      ...(parent && !parent.isDestroyed() ? { parent } : {}),
      width: ratio < 0.6 ? 460 : 680,
      height: ratio > 2 ? 360 : 480,
      title: text.title,
      autoHideMenuBar: true,
      backgroundColor: '#3A3F47',
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false }
    })
    prepared = true
    win.setMenuBarVisibility(false)
    let cleaned = false
    const cleanup = () => {
      if (cleaned) return
      cleaned = true
      if (listenerAttached) {
        ipcMain.removeListener(IPC_CHANNELS.previewPageResponse, onPageResponse)
        listenerAttached = false
      }
      rejectPending(english ? 'Preview window is closed' : '预览窗口已关闭')
      inflight.clear()
      void rm(dir, { recursive: true, force: true }).catch(() => {})
    }
    win.on('closed', cleanup)
    let printRequested = false
    const closed = new Promise<{ ok: true; printRequested: boolean }>((resolve) => {
      win!.once('closed', () => resolve({ ok: true, printRequested }))
    })
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    win.webContents.on('will-navigate', (event, url) => {
      event.preventDefault()
      if (url === PRINT_FROM_PREVIEW) {
        printRequested = true
        win?.close()
      }
    })
    win.webContents.on('did-navigate-in-page', (_event, url) => {
      const hashAt = url.indexOf('#page:')
      if (hashAt < 0) return
      const match = /^#page:(\d+):/.exec(url.slice(hashAt))
      if (match) void servePage(Number(match[1]))
    })
    ipcMain.on(IPC_CHANNELS.previewPageResponse, onPageResponse)
    listenerAttached = true
    try {
      await win.loadFile(htmlPath)
      return await closed
    } catch (error) {
      if (win && !win.isDestroyed()) win.destroy()
      cleanup()
      throw error
    }
  } catch (error) {
    if (listenerAttached) {
      ipcMain.removeListener(IPC_CHANNELS.previewPageResponse, onPageResponse)
      listenerAttached = false
    }
    rejectPending(english ? 'Preview window is closed' : '预览窗口已关闭')
    inflight.clear()
    if (!prepared) await rm(dir, { recursive: true, force: true }).catch(() => {})
    throw error
  }
}

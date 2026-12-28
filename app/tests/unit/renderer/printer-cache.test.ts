// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'

type CacheModule = typeof import('@/features/shell/printerCache')

async function freshCache(): Promise<CacheModule> {
  vi.resetModules()
  return import('@/features/shell/printerCache')
}

function mockListPrinters(result: unknown): ReturnType<typeof vi.fn> {
  const fn = vi.fn(async () => result)
  ;(window as unknown as { maxlabel: { listPrinters: typeof fn } }).maxlabel = { listPrinters: fn }
  return fn
}

describe('打印机列表缓存', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('首次加载后缓存；后续打开直接用缓存，不再枚举', async () => {
    const cache = await freshCache()
    const list = mockListPrinters({ ok: true, printers: [{ name: 'TSC TX600', displayName: 'TSC TX600' }] })

    await expect(cache.loadPrinterList()).resolves.toMatchObject({ printers: [{ name: 'TSC TX600' }] })
    expect(cache.peekPrinterList()?.printers).toHaveLength(1)
    await cache.loadPrinterList()
    expect(list).toHaveBeenCalledTimes(1)
  })

  it('force 刷新会重新枚举并更新缓存', async () => {
    const cache = await freshCache()
    const list = mockListPrinters({ ok: true, printers: [{ name: 'A', displayName: 'A' }] })
    await cache.loadPrinterList()
    list.mockResolvedValue({ ok: true, printers: [{ name: 'B', displayName: 'B' }] })
    await cache.loadPrinterList(true)
    expect(list).toHaveBeenCalledTimes(2)
    expect(cache.peekPrinterList()?.printers.map((item) => item.name)).toEqual(['B'])
  })

  it('并发调用共享同一个请求', async () => {
    const cache = await freshCache()
    const list = mockListPrinters({ ok: true, printers: [] })
    await Promise.all([cache.loadPrinterList(), cache.loadPrinterList(), cache.loadPrinterList()])
    expect(list).toHaveBeenCalledTimes(1)
  })

  it('枚举失败且没有旧缓存时返回空表且不缓存失败结果', async () => {
    const cache = await freshCache()
    const list = mockListPrinters({ ok: false, message: 'PowerShell failed' })
    list.mockRejectedValue(new Error('PowerShell failed'))
    await expect(cache.loadPrinterList()).resolves.toMatchObject({ printers: [] })
    expect(cache.peekPrinterList()).toBeNull()
  })

  it('隐藏「只有设备、没有打印队列」的条目，并在提示里说明去 USB 端口里选', async () => {
    const cache = await freshCache()
    mockListPrinters({
      ok: true,
      printers: [
        { name: 'HPRT T310', displayName: 'HPRT T310', hasQueue: false },
        { name: 'MaxLabel HPRT TSPL-N (203 dpi) (USB002)', displayName: 'MaxLabel HPRT TSPL-N (203 dpi) (USB002)', hasQueue: true },
        { name: 'Microsoft Print to PDF', displayName: 'Microsoft Print to PDF' }
      ]
    })
    const snapshot = await cache.loadPrinterList()
    expect(snapshot.printers.map((item) => item.name)).toEqual([
      'MaxLabel HPRT TSPL-N (203 dpi) (USB002)',
      'Microsoft Print to PDF'
    ])
    expect(snapshot.message ?? '').toMatch(/USB/)
  })

  it('隐藏应用自己创建的 USB 直连队列，避免和「直连打印机」项重复', async () => {
    const cache = await freshCache()
    mockListPrinters({
      ok: true,
      printers: [
        { name: 'MaxLabel HPRT TSPL-N (203 dpi) (USB002)', displayName: 'MaxLabel HPRT TSPL-N (203 dpi) (USB002)', hasQueue: true, internal: true },
        { name: 'Zenpert 4T530', displayName: 'Zenpert 4T530', hasQueue: true }
      ]
    })
    const snapshot = await cache.loadPrinterList()
    expect(snapshot.printers.map((item) => item.name)).toEqual(['Zenpert 4T530'])
  })

  it('keeps the default queue name even when that queue is an internal managed USB queue', async () => {
    const cache = await freshCache()
    mockListPrinters({
      ok: true,
      printers: [
        { name: 'MaxLabel XPrinter (203 dpi) (USB006)', displayName: 'MaxLabel XPrinter (203 dpi) (USB006)', hasQueue: true, internal: true, isDefault: true },
        { name: 'OneNote (Desktop)', displayName: 'OneNote (Desktop)', hasQueue: true }
      ]
    })
    const snapshot = await cache.loadPrinterList()
    expect(snapshot.printers.map((item) => item.name)).toEqual(['OneNote (Desktop)'])
    expect(snapshot.defaultPrinterName).toBe('MaxLabel XPrinter (203 dpi) (USB006)')
    const live = await cache.loadPrinterList('default')
    expect(live.defaultPrinterName).toBe(snapshot.defaultPrinterName)
    expect(live.printers).toEqual([])
    expect(cache.peekPrinterList()?.printers.map(p => p.name)).toEqual(['OneNote (Desktop)'])
  })

  it('keeps queue metadata when a live default changes, including during an older refresh', async () => {
    const cache = await freshCache()
    const queues = { ok: true, printers: [
      { name: 'A', displayName: 'A', isDefault: true },
      { name: 'B', displayName: 'Driver B', port: 'USB001' }
    ] }
    const list = mockListPrinters(queues)
    await cache.loadPrinterList()
    const notified = vi.fn()
    const unsubscribe = cache.onPrinterListChanged(notified)
    let finish!: (value: unknown) => void
    list.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    const refresh = cache.loadPrinterList(true)
    list.mockResolvedValueOnce({ ok: true, printers: [{ name: 'B', displayName: 'B', isDefault: true }] })
    await cache.loadPrinterList('default')
    finish(queues)
    await refresh
    expect(cache.peekPrinterList()?.printers.filter(item => item.isDefault)).toEqual([
      { name: 'B', displayName: 'Driver B', port: 'USB001', isDefault: true }
    ])
    expect(notified).toHaveBeenCalled()
    unsubscribe()
  })

  it('刷新失败时保留上一次成功的列表', async () => {
    const cache = await freshCache()
    const list = mockListPrinters({ ok: true, printers: [{ name: 'A', displayName: 'A' }] })
    await cache.loadPrinterList()
    list.mockRejectedValue(new Error('PowerShell failed'))
    await expect(cache.loadPrinterList(true)).resolves.toMatchObject({ printers: [{ name: 'A' }] })
    expect(cache.peekPrinterList()?.printers[0].name).toBe('A')
  })
})

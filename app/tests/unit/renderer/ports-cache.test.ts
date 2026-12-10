import { beforeEach, describe, expect, it, vi } from 'vitest'

describe('端口列表缓存', () => {
  beforeEach(() => {
    vi.resetModules()
  })

  it('只枚举一次，刷新时 force 重新枚举', async () => {
    const listPorts = vi.fn(async () => ({ comPorts: ['COM1'], usbPrinterPorts: ['USB001'] }))
    ;(globalThis as { window?: unknown }).window = { maxlabel: { listPorts } }
    const { loadPorts, peekPorts } = await import('@/features/shell/portsCache')
    expect(peekPorts()).toBeNull()
    const [first, second] = await Promise.all([loadPorts(), loadPorts()])
    expect(listPorts).toHaveBeenCalledTimes(1)
    expect(first.usbPrinterPorts).toEqual(['USB001'])
    expect(second).toBe(first)
    expect(peekPorts()?.comPorts).toEqual(['COM1'])

    const refreshed = await loadPorts(true)
    expect(listPorts).toHaveBeenCalledTimes(2)
    expect(refreshed.loadedAt).toBeGreaterThanOrEqual(first.loadedAt)
  })
})

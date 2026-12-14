// @vitest-environment jsdom
import { act } from 'react-dom/test-utils'
import { createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import PrinterSettings from '@/dialogs/PrinterSettings'
import { defaultPrinterConfig } from '@shared/domain/printer'

let root: Root | null = null
let container: HTMLDivElement | null = null

afterEach(() => {
  act(() => root?.unmount())
  container?.remove()
  root = null
  container = null
  vi.unstubAllGlobals()
})

it('USB 端口为空时按打印机名匹配，不盲选第一个枚举端口', async () => {
  const listPorts = vi.fn(async () => ({
    ok: true,
    comPorts: [],
    usbPrinterPorts: [
      'USB001 (Zenpert 4T530)',
      'USB004 (MaxLabel XPrinter TSPL-N (203 dpi) (USB004))'
    ]
  }))
  ;(window as unknown as { maxlabel: unknown }).maxlabel = {
    listPorts,
    listPrinters: vi.fn(async () => ({ ok: true, printers: [] })),
    ensurePrinterQueue: vi.fn(async () => ({ ok: true, queueName: 'MaxLabel XPrinter TSPL-N (203 dpi) (USB004)', created: false }))
  }

  const base = defaultPrinterConfig()
  const printer = {
    ...base,
    printerName: 'XPrinter TSPL-N (203 dpi)',
    port: { ...base.port, type: 'usb' as const }
  }

  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => {
    root!.render(createElement(PrinterSettings, { printer, onClose: () => undefined, onSave: () => undefined }))
  })

  await act(async () => {
    await vi.waitFor(() => {
      const select = document.querySelector('[data-testid="printer-port-usb"]') as HTMLSelectElement | null
      expect(select?.value).toBe('USB004 (MaxLabel XPrinter TSPL-N (203 dpi) (USB004))')
    }, { timeout: 3000 })
  })
})

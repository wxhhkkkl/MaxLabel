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

function setSelect(testId: string, value: string) {
  const el = document.querySelector(`[data-testid="${testId}"]`) as HTMLSelectElement
  const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!
  setter.call(el, value)
  el.dispatchEvent(new Event('change', { bubbles: true }))
}

it('选中没有队列的 USB 端口时自动创建 Windows 打印队列', async () => {
  const ensurePrinterQueue = vi.fn(async () => ({
    ok: true,
    queueName: 'MaxLabel XPrinter TSPL-N (203 dpi) (USB004)',
    created: true
  }))
  const listPorts = vi.fn(async () => ({
    ok: true,
    comPorts: [],
    usbPrinterPorts: [
      'USB002 (MaxLabel HPRT TSPL-N (203 dpi) (USB002))',
      'USB004 (Xprinter XP-424B)'
    ]
  }))
  ;(window as unknown as { maxlabel: unknown }).maxlabel = {
    listPorts,
    listPrinters: vi.fn(async () => ({ ok: true, printers: [] })),
    ensurePrinterQueue
  }

  const base = defaultPrinterConfig()
  const printer = {
    ...base,
    printerName: 'XPrinter TSPL-N (203 dpi)',
    port: { ...base.port, type: 'usb' as const, usbPort: 'USB002 (MaxLabel HPRT TSPL-N (203 dpi) (USB002))' }
  }

  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => {
    root!.render(createElement(PrinterSettings, { printer, onClose: () => undefined, onSave: () => undefined }))
  })

  await act(async () => {
    setSelect('printer-port-usb', 'USB004 (Xprinter XP-424B)')
  })

  expect(ensurePrinterQueue).toHaveBeenCalledWith('USB004 (Xprinter XP-424B)', 'XPrinter TSPL-N (203 dpi)')
  expect(document.querySelector('[data-testid="printer-port-usb-queue-status"]')?.textContent).toContain('MaxLabel XPrinter TSPL-N (203 dpi) (USB004)')
})

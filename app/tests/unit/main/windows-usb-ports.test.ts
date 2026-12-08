import { describe, expect, it } from 'vitest'
import { buildUsbPrinterPortList } from '@main/printing/transports/usbPorts'

describe('Windows USB printer port candidates', () => {
  it('lists queue-backed ports with the queue name', () => {
    expect(buildUsbPrinterPortList([
      { port: 'USB002', device: 'MaxLabel HPRT TSPL-N (203 dpi) (USB002)' },
      { port: 'BYUSBC_BTP-L630_1', device: 'BTP-L630(U)1' }
    ], [])).toEqual([
      'USB002 (MaxLabel HPRT TSPL-N (203 dpi) (USB002))',
      'BYUSBC_BTP-L630_1 (BTP-L630(U)1)'
    ])
  })

  it('adds PnP USB printer devices that have no print queue yet', () => {
    expect(buildUsbPrinterPortList(
      [{ port: 'USB002', device: 'MaxLabel HPRT TSPL-N (203 dpi) (USB002)' }],
      [{ port: 'USBPRINT\\XPRINTERXP-424B\\6&76D172F&0&USB004', device: 'Xprinter XP-424B' }]
    )).toEqual([
      'USB002 (MaxLabel HPRT TSPL-N (203 dpi) (USB002))',
      'USB004 (Xprinter XP-424B)'
    ])
  })

  it('prefers the queue name when the same port also appears as a PnP device', () => {
    expect(buildUsbPrinterPortList(
      [{ port: 'USB001', device: 'Zenpert 4T530' }],
      [{ port: 'USBPRINT\\ZENPERT\\7&1&0&USB001', device: 'Zenpert 4T530' }]
    )).toEqual(['USB001 (Zenpert 4T530)'])
  })

  it('ignores PnP entries without a usable USB port name', () => {
    expect(buildUsbPrinterPortList([], [
      { port: 'USBPRINT\\SOMEPRINTER\\7&1&0&LPT1', device: 'Not USB' },
      { port: '', device: 'Empty' }
    ])).toEqual([])
  })
})

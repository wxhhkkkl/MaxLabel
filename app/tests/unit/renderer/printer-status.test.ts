import { afterEach, describe, expect, it, vi } from 'vitest'
import { bplaControl, readBplaStatus } from '@/features/printers/printerStatus'
import { printerConfig } from '../../helpers/factories'

const tcpPrinter = printerConfig({
  driver: 'bpla',
  dpi: 203,
  port: { type: 'tcp', tcpHost: '192.168.1.50', tcpPort: 9100, encoding: 'utf8' }
})

function stubMaxlabel(query: (payload: { text: string }) => Promise<{ ok: boolean; text?: string; message?: string }>, send = vi.fn(async () => ({ ok: true }))) {
  vi.stubGlobal('window', {
    maxlabel: {
      queryPrinter: vi.fn(query),
      printCommand: send
    }
  })
  return send
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('BPLA status reading', () => {
  it('returns unsupported without querying file/driver ports', async () => {
    const query = vi.fn()
    stubMaxlabel(query)
    const reading = await readBplaStatus(printerConfig({ driver: 'bpla', port: { type: 'file', encoding: 'utf8' } }))
    expect(reading).toMatchObject({ ok: false, reason: 'unsupported' })
    expect(query).not.toHaveBeenCalled()
  })

  it('parses SOH G and batch count', async () => {
    stubMaxlabel(async (payload) => {
      if (payload.text === '\x01G') return { ok: true, text: 'NNYNNNNNNNNNNNNN\r' }
      if (payload.text === '\x01E') return { ok: true, text: '0050\r' }
      return { ok: false, message: 'unexpected' }
    })
    const reading = await readBplaStatus(tcpPrinter)
    expect(reading.ok).toBe(true)
    expect(reading.status?.ribbonOut).toBe(true)
    expect(reading.status?.source).toBe('soh-g')
    expect(reading.batchCount).toBe(50)
  })

  it('falls back to SOH A when the extended status is invalid', async () => {
    stubMaxlabel(async (payload) => {
      if (payload.text === '\x01G') return { ok: true, text: 'bad' }
      if (payload.text === '\x01A') return { ok: true, text: 'NNNNNNNN\r' }
      return { ok: false, message: 'unexpected' }
    })
    const reading = await readBplaStatus(tcpPrinter)
    expect(reading.ok).toBe(true)
    expect(reading.status?.source).toBe('soh-a')
  })

  it('classifies port-unsupported, timeout and other failures', async () => {
    stubMaxlabel(async () => ({ ok: false, message: '当前端口类型不支持读取打印机计数器（请使用 TCP / COM / USB 原生直连）' }))
    expect((await readBplaStatus(tcpPrinter)).reason).toBe('unsupported')

    stubMaxlabel(async () => ({ ok: false, message: '查询超时' }))
    expect((await readBplaStatus(tcpPrinter)).reason).toBe('timeout')

    stubMaxlabel(async () => ({ ok: false, message: '打印机返回了无法识别的数据' }))
    expect((await readBplaStatus(tcpPrinter)).reason).toBe('error')
  })

  it('returns invalid when both status formats cannot be parsed', async () => {
    stubMaxlabel(async () => ({ ok: true, text: '???' }))
    const reading = await readBplaStatus(tcpPrinter)
    expect(reading).toMatchObject({ ok: false, reason: 'invalid' })
  })
})

describe('BPLA real-time control', () => {
  it('sends pause/resume/stop/reset commands over direct ports', async () => {
    const send = stubMaxlabel(async () => ({ ok: true }))
    await bplaControl(tcpPrinter, 'pause')
    await bplaControl(tcpPrinter, 'resume')
    await bplaControl(tcpPrinter, 'stop')
    await bplaControl(tcpPrinter, 'reset')
    expect((send.mock.calls as unknown[][]).map((call) => (call[0] as { text: string }).text)).toEqual([
      '\x01B', '\x01B', '\x01C', '\x01#'
    ])
  })

  it('refuses control on non-direct ports', async () => {
    const send = stubMaxlabel(async () => ({ ok: true }))
    const result = await bplaControl(printerConfig({ driver: 'bpla', port: { type: 'driver', encoding: 'utf8' } }), 'pause')
    expect(result).toMatchObject({ ok: false, reason: 'unsupported' })
    expect(send).not.toHaveBeenCalled()
  })
})

import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { spawn } from 'node:child_process'
import { closeWindowsPrint, configureWindowsPrint, runWindowsPrint } from '@main/printing/windowsPrintWorker'

vi.mock('node:child_process', () => ({ spawn: vi.fn() }))

vi.mock('node:fs/promises', () => ({ stat: async () => null, appendFile: vi.fn() }))

function helper() {
  configureWindowsPrint('mock', 'mock')
  const child = Object.assign(new EventEmitter(), {
    stdout: new PassThrough(), stderr: new PassThrough(), stdin: new PassThrough(),
    exitCode: null, kill: vi.fn()
  })
  const sent: Buffer[] = []
  child.stdin.on('data', chunk => sent.push(chunk))
  vi.mocked(spawn).mockReturnValueOnce(child as never)
  return { child, sent, reply: (line: string) => child.stdout.write(line + '\r\n') }
}

describe('native print submission boundary', () => {
  afterEach(() => {
    closeWindowsPrint()
    vi.useRealTimers()
    vi.clearAllMocks()
  })

  it('requires permission before a successful submission', async () => {
    const { reply, sent } = helper()
    const job = runWindowsPrint('gdi', Buffer.from('job'), 2)
    reply('STEP CreateDC')
    expect(sent).toHaveLength(1)
    reply('READY')
    expect(sent[1]).toEqual(Buffer.from([1]))
    reply('STEP EndDoc')
    reply('OK 2')
    await expect(job).resolves.toMatchObject({ ok: true, status: 'accepted' })
  })

  it.each([false, true])('distinguishes timeouts before and after authorization (%s)', async authorized => {
    vi.useFakeTimers()
    const { child, reply, sent } = helper()
    const job = runWindowsPrint('gdi', Buffer.from('job'), 1)
    if (authorized) reply('READY')
    reply(authorized ? 'STEP StartDoc' : 'STEP ApplyPaper')
    await vi.advanceTimersByTimeAsync(authorized ? 30001 : 8001)
    await expect(job).resolves.toMatchObject({
      ok: false, status: authorized ? 'unknown' : 'failed',
      message: expect.stringContaining(authorized ? 'StartDoc' : 'ApplyPaper')
    })
    reply('READY')
    expect(sent).toHaveLength(authorized ? 2 : 1)
    expect(child.kill).toHaveBeenCalledOnce()
    expect(spawn).toHaveBeenCalledOnce()
  })

  it('does not accept incomplete RAW writes or replay a crashed print', async () => {
    const a = helper()
    const partial = runWindowsPrint('raw', Buffer.from('test'), 4)
    a.reply('READY')
    a.reply('OK 3')
    await expect(partial).resolves.toMatchObject({ ok: false, status: 'unknown' })
    const b = helper()
    const crashed = runWindowsPrint('gdi', Buffer.from('job'), 1)
    b.reply('READY')
    b.child.emit('close', 1)
    await expect(crashed).resolves.toMatchObject({ status: 'unknown' })
    expect(spawn).toHaveBeenCalledTimes(2)
  })

  it.each([false, true])('cancels without reprinting (%s)', async authorized => {
    const { reply } = helper()
    const controller = new AbortController()
    const job = runWindowsPrint('raw', Buffer.from('data'), 4, controller.signal)
    if (authorized) reply('READY')
    controller.abort()
    await expect(job).resolves.toMatchObject({ status: authorized ? 'unknown' : 'canceled' })
  })
})

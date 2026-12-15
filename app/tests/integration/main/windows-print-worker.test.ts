import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { spawn } from 'node:child_process'
import { runWindowsPrint } from '@main/printing/windowsPrintWorker'

vi.mock('node:child_process', () => ({ spawn: vi.fn() }))

function fakeWorker() {
  const child = Object.assign(new EventEmitter(), {
    stdout: new PassThrough(), stderr: new PassThrough(), stdin: new PassThrough(),
    exitCode: null, kill: vi.fn()
  })
  const requests: Array<{ path: string }> = []
  child.stdin.on('data', chunk => requests.push(JSON.parse(Buffer.from(chunk.toString(), 'base64').toString())))
  vi.mocked(spawn).mockReturnValueOnce(child as never)
  return {
    child, requests,
    reply(value: string) { child.stdout.write(Buffer.from('OK:' + value).toString('base64') + '\r\n') }
  }
}

describe('Windows printing process', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.clearAllMocks()
  })

  it('serializes jobs, preserves Unicode and skips a canceled queued request', async () => {
    const first = fakeWorker()
    const cancel = new AbortController()
    const a = runWindowsPrint('gdi', '标签.json')
    const b = runWindowsPrint('raw', 'cancel.bin', 'USB001', cancel.signal)
    const c = runWindowsPrint('raw', 'next.bin', 'USB001')
    cancel.abort()
    await Promise.resolve()
    expect(first.requests.map(r => r.path)).toEqual(['标签.json'])
    first.reply('OK:1')
    await expect(a).resolves.toBe('OK:1')
    await expect(b).rejects.toMatchObject({ stdout: 'BEFORE_WRITE:' })
    await vi.waitFor(() => expect(first.requests).toHaveLength(2))
    expect(first.requests[1].path).toBe('next.bin')
    first.reply('OK:打印机:4')
    await expect(c).resolves.toBe('OK:打印机:4')
    expect(spawn).toHaveBeenCalledTimes(1)
    first.child.emit('close')
  })

  it('does not replay an interrupted write and starts a new process for the next job', async () => {
    const first = fakeWorker()
    const second = fakeWorker()
    const signal = new AbortController()
    const a = runWindowsPrint('raw', 'a', 'USB001', signal.signal)
    const b = runWindowsPrint('gdi', 'b')
    await Promise.resolve()
    signal.abort()
    await expect(a).rejects.toThrow('中断')
    expect(first.child.kill).toHaveBeenCalledOnce()
    await vi.waitFor(() => expect(second.requests.map(r => r.path)).toEqual(['b']))
    first.child.emit('close')
    second.reply('OK:1')
    await expect(b).resolves.toBe('OK:1')
    second.child.emit('close')
  })

  it('terminates stalled requests without retrying', async () => {
    vi.useFakeTimers()
    const first = fakeWorker()
    const pending = expect(runWindowsPrint('raw', 'stalled')).rejects.toThrow('超时')
    await vi.advanceTimersByTimeAsync(30001)
    await pending
    expect(first.requests).toHaveLength(1)
    expect(spawn).toHaveBeenCalledOnce()
    expect(first.child.kill).toHaveBeenCalledOnce()
  })
})

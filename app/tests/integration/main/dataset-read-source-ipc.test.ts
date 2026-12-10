import { mkdtempSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('electron', async () => {
  const fs = await import('node:fs')
  const os = await import('node:os')
  const path = await import('node:path')
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'maxlabel-datasetread-'))
  const { createElectronMock } = await import('../../helpers/electronMock')
  const mock = createElectronMock({ userDataDir })
  ;(globalThis as { __datasetReadMock?: unknown }).__datasetReadMock = mock
  return mock
})

import { registerFileIpc } from '@main/ipc/registerFileIpc'
import { IPC_CHANNELS } from '@shared/ipcContract'

const mock = (globalThis as { __datasetReadMock?: ReturnType<typeof import('../../helpers/electronMock')['createElectronMock']> }).__datasetReadMock!
const handlers = new Map<string, (...args: never[]) => unknown>()
const webContents = {}
const window = { webContents }
const event = { sender: webContents }
const dir = realpathSync.native(mkdtempSync(join(tmpdir(), 'maxlabel-datasetread-dir-')))
const csvPath = join(dir, 'items.csv')

beforeAll(() => {
  mock.ipcMain.handle.mockImplementation((channel: string, handler: (...args: never[]) => unknown) => {
    handlers.set(channel, handler)
  })
  registerFileIpc(() => window as never)
})

function handle<T>(channel: string, ...args: unknown[]): Promise<T> {
  const fn = handlers.get(channel)
  if (!fn) throw new Error(`missing handler ${channel}`)
  return fn(event as never, ...(args as never[])) as Promise<T>
}

describe('dataset source read IPC', () => {
  it('returns CSV bytes as base64 for a dataset source path', async () => {
    writeFileSync(csvPath, '名称,数量\n苹果,12\n', 'utf8')
    const result = await handle<{ ok: boolean; base64?: string; fileName?: string }>(IPC_CHANNELS.datasetReadSource, csvPath)
    expect(result.ok).toBe(true)
    expect(result.fileName).toBe('items.csv')
    expect(Buffer.from(result.base64 ?? '', 'base64').toString('utf8')).toBe('名称,数量\n苹果,12\n')
  })

  it('rejects unsupported extensions, relative paths and missing files', async () => {
    const exe = join(dir, 'evil.exe')
    writeFileSync(exe, 'MZ', 'utf8')
    expect((await handle<{ ok: boolean }>(IPC_CHANNELS.datasetReadSource, exe)).ok).toBe(false)
    expect((await handle<{ ok: boolean }>(IPC_CHANNELS.datasetReadSource, 'relative.csv')).ok).toBe(false)
    expect((await handle<{ ok: boolean }>(IPC_CHANNELS.datasetReadSource, join(dir, 'missing.csv'))).ok).toBe(false)
  })
})

import { mkdtempSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', async () => {
  const fs = await import('node:fs')
  const os = await import('node:os')
  const path = await import('node:path')
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'maxlabel-pickfiles-'))
  const { createElectronMock } = await import('../../helpers/electronMock')
  const mock = createElectronMock({ userDataDir })
  ;(globalThis as { __pickFilesElectronMock?: unknown }).__pickFilesElectronMock = mock
  return mock
})

import { registerFileIpc } from '@main/ipc/registerFileIpc'

const mock = (globalThis as { __pickFilesElectronMock?: ReturnType<typeof import('../../helpers/electronMock')['createElectronMock']> }).__pickFilesElectronMock!
const handlers = new Map<string, (...args: never[]) => unknown>()
const webContents = {}
const window = { webContents }
const event = { sender: webContents }

const dir = realpathSync.native(mkdtempSync(join(tmpdir(), 'maxlabel-pickfiles-dir-')))
const first = join(dir, 'one.msdx')
const second = join(dir, 'old.lsdx')

beforeAll(() => {
  mock.ipcMain.handle.mockImplementation((channel: string, handler: (...args: never[]) => unknown) => {
    handlers.set(channel, handler)
  })
  registerFileIpc(() => window as never)
})

beforeEach(() => {
  vi.clearAllMocks()
  delete process.env.MAXLABEL_PICK_PATHS
  writeFileSync(first, '{}', 'utf8')
  writeFileSync(second, '<labelshop/>', 'utf8')
})

function handle<T>(channel: string, ...args: unknown[]): Promise<T> {
  const fn = handlers.get(channel)
  if (!fn) throw new Error(`missing handler ${channel}`)
  return fn(event as never, ...(args as never[])) as Promise<T>
}

interface PickFilesResult {
  ok: boolean
  paths?: string[]
  failures?: Array<{ path: string; message: string }>
}

describe('template multi-file picker IPC', () => {
  it('returns every selected path and grants read access', async () => {
    mock.dialog.showOpenDialog.mockResolvedValueOnce({ canceled: false, filePaths: [first, second] })
    const result = await handle<PickFilesResult>('dialog:pickFiles', {
      filters: [{ name: '模板', extensions: ['msdx', 'lsdx'] }]
    })
    expect(result.ok).toBe(true)
    expect(result.paths).toHaveLength(2)
    expect(result.failures).toEqual([])
    expect(mock.dialog.showOpenDialog).toHaveBeenCalledWith(expect.objectContaining({
      properties: ['openFile', 'multiSelections']
    }))
  })

  it('returns an empty result on cancel without an error', async () => {
    mock.dialog.showOpenDialog.mockResolvedValueOnce({ canceled: true, filePaths: [] })
    const result = await handle<PickFilesResult>('dialog:pickFiles')
    expect(result).toEqual({ ok: false, paths: [], failures: [] })
  })

  it('supports the MAXLABEL_PICK_PATHS E2E override', async () => {
    process.env.MAXLABEL_PICK_PATHS = [first, second].join(process.platform === 'win32' ? ';' : ':')
    const result = await handle<PickFilesResult>('dialog:pickFiles')
    expect(result.ok).toBe(true)
    expect(result.paths).toEqual([first, second])
    expect(mock.dialog.showOpenDialog).not.toHaveBeenCalled()
  })
})

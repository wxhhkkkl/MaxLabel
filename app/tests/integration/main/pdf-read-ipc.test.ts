import { mkdtempSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', async () => {
  const fs = await import('node:fs')
  const os = await import('node:os')
  const path = await import('node:path')
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'maxlabel-pdfread-'))
  const { createElectronMock } = await import('../../helpers/electronMock')
  const mock = createElectronMock({ userDataDir })
  ;(globalThis as { __pdfReadElectronMock?: unknown }).__pdfReadElectronMock = mock
  return mock
})

import { registerFileIpc } from '@main/ipc/registerFileIpc'
import { IPC_CHANNELS } from '@shared/ipcContract'

const mock = (globalThis as { __pdfReadElectronMock?: ReturnType<typeof import('../../helpers/electronMock')['createElectronMock']> }).__pdfReadElectronMock!
const handlers = new Map<string, (...args: never[]) => unknown>()
const webContents = {}
const window = { webContents }
const event = { sender: webContents }

const dir = realpathSync.native(mkdtempSync(join(tmpdir(), 'maxlabel-pdfread-dir-')))
const pdfPath = join(dir, 'label.pdf')
const textPath = join(dir, 'not-pdf.pdf')

beforeAll(() => {
  mock.ipcMain.handle.mockImplementation((channel: string, handler: (...args: never[]) => unknown) => {
    handlers.set(channel, handler)
  })
  registerFileIpc(() => window as never)
})

beforeEach(() => {
  writeFileSync(pdfPath, Buffer.from('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n%%EOF\n', 'binary'))
  writeFileSync(textPath, 'plain text', 'utf8')
})

function handle<T>(channel: string, ...args: unknown[]): Promise<T> {
  const fn = handlers.get(channel)
  if (!fn) throw new Error(`missing handler ${channel}`)
  return fn(event as never, ...(args as never[])) as Promise<T>
}

async function grant(path: string): Promise<void> {
  process.env.MAXLABEL_PICK_PATH = path
  await handle('dialog:pickFile')
  delete process.env.MAXLABEL_PICK_PATH
}

describe('PDF read IPC', () => {
  it('returns the raw bytes as base64 for a granted .pdf path', async () => {
    await grant(pdfPath)
    const result = await handle<{ ok: boolean; base64?: string; fileName?: string }>(IPC_CHANNELS.pdfRead, pdfPath)
    expect(result.ok).toBe(true)
    expect(result.fileName).toBe('label.pdf')
    expect(Buffer.from(result.base64 ?? '', 'base64').subarray(0, 5).toString()).toBe('%PDF-')
  })

  it('rejects files without a %PDF- header', async () => {
    await grant(textPath)
    const result = await handle<{ ok: boolean; message?: string }>(IPC_CHANNELS.pdfRead, textPath)
    expect(result.ok).toBe(false)
    expect(result.message).toMatch(/PDF/)
  })

  it('rejects non-.pdf paths and ungranted paths', async () => {
    const wrongExt = join(dir, 'label.txt')
    writeFileSync(wrongExt, '%PDF-1.4\n', 'utf8')
    const wrong = await handle<{ ok: boolean; message?: string }>(IPC_CHANNELS.pdfRead, wrongExt)
    expect(wrong.ok).toBe(false)
    const ungranted = await handle<{ ok: boolean }>(IPC_CHANNELS.pdfRead, join(dir, 'other.pdf'))
    expect(ungranted.ok).toBe(false)
  })
})

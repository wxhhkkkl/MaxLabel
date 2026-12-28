import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

const simulate = vi.hoisted(() => ({ blockedDestination: '' }))
vi.mock('fs/promises', async (original) => {
  const fs = await original<typeof import('node:fs/promises')>()
  return {
    ...fs,
    rename: async (source: string, target: string) => {
      if (target === simulate.blockedDestination) throw Object.assign(new Error('simulated busy file'), { code: 'EBUSY' })
      await fs.rename(source, target)
    },
    writeFile: async (...args: Parameters<typeof fs.writeFile>) => {
      if (args[0] === simulate.blockedDestination) {
        await fs.writeFile(args[0], '{"partial":')
        throw Object.assign(new Error('simulated short write'), { code: 'ENOSPC' })
      }
      await fs.writeFile(...args)
    }
  }
})

vi.mock('@main/entitlementService', () => ({
  getEntitlementState: () => ({ editable: true })
}))

vi.mock('electron', async () => {
  const fs = await import('node:fs')
  const os = await import('node:os')
  const path = await import('node:path')
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'maxlabel-template-'))
  ;(globalThis as { __templateUserDataDir?: string }).__templateUserDataDir = userDataDir
  const { createElectronMock } = await import('../../helpers/electronMock')
  const mock = createElectronMock({ userDataDir })
  ;(globalThis as { __templateElectronMock?: unknown }).__templateElectronMock = mock
  return mock
})

import { registerTemplateIpc } from '@main/ipc/registerTemplateIpc'
import { inside } from '@main/ipc/pathAccess'

const mock = (globalThis as { __templateElectronMock?: ReturnType<typeof import('../../helpers/electronMock')['createElectronMock']> }).__templateElectronMock!
const rawUserDataDir = (globalThis as { __templateUserDataDir?: string }).__templateUserDataDir!
const userDataDir = realpathSync.native(rawUserDataDir)
const ungrantedDir = realpathSync.native(mkdtempSync(join(tmpdir(), 'maxlabel-ungranted-')))
const handlers = new Map<string, (...args: never[]) => unknown>()
const webContents = {}
const window = { webContents }
const event = { sender: webContents }

beforeAll(() => {
  mock.ipcMain.handle.mockImplementation((channel: string, handler: (...args: never[]) => unknown) => {
    handlers.set(channel, handler)
  })
  registerTemplateIpc(() => window as never, ['--verbose', join(userDataDir, 'ignore.json'), join(userDataDir, '双击 模板.MSDX')])
})

function handle<T>(channel: string, ...args: unknown[]): Promise<T> {
  const fn = handlers.get(channel)
  if (!fn) throw new Error(`missing handler ${channel}`)
  return fn(event as never, ...(args as never[])) as Promise<T>
}

describe('template IPC', () => {
  const templatesDir = join(userDataDir, 'templates')
  const savePath = join(userDataDir, 'saved.msdx')

  it('opens only the launch template once and grants access to the selected file', async () => {
    const path = join(userDataDir, '双击 模板.MSDX')
    writeFileSync(path, '{"demo":true}')
    expect(await handle('template:takeStartupPath')).toBe(path)
    expect(await handle('template:takeStartupPath')).toBeNull()
    expect(await handle('template:openPath', path)).toMatchObject({ ok: true, content: '{"demo":true}' })
  })

  it('opens an Explorer LSDX argument through the legacy decoder exactly once', async () => {
    const path = join(userDataDir, '中文 模板 (1).LsDx')
    writeFileSync(path, '<label/>')
    registerTemplateIpc(() => window as never, ['ignore.lsdx', path + '.bak', path])
    expect(await handle('template:takeStartupPath')).toBe(path)
    expect(await handle('template:takeStartupPath')).toBeNull()
    expect(await handle('template:openPath', path)).toMatchObject({ ok: true, content: '<label/>' })
  })

  it.skipIf(process.platform !== 'win32')('rejects directory membership across Windows drive letters', () => {
    expect(inside('C:/labels', 'D:/labels/sample.msdx')).toBe(false)
    expect(inside('C:/labels', 'C:/other/sample.msdx')).toBe(false)
    expect(inside('C:/labels', 'C:/labels/..draft/sample.msdx')).toBe(true)
  })

  it('rejects a serial write if another editor changed the file after the last read', async () => {
    const path = join(userDataDir, 'conflict.msdx')
    writeFileSync(path, '{"current":1}')
    mock.dialog.showOpenDialog.mockResolvedValueOnce({ canceled: false, filePaths: [path] })
    const opened = await handle<{ diskVersion: string }>('template:open')
    expect(opened.diskVersion).toBeTruthy()
    writeFileSync(path, '{"current":9}')
    expect(await handle('template:saveTo', path, '{"current":2}', opened.diskVersion))
      .toMatchObject({ ok: false, messageKey: 'error.templateConflict' })
    expect(readFileSync(path, 'utf8')).toBe('{"current":9}')
  })

  it('saves through the dialog and reads the template back', async () => {
    mock.dialog.showSaveDialog.mockResolvedValueOnce({ canceled: false, filePath: savePath })
    const saved = await handle<{ canceled: boolean; filePath?: string; message?: string }>(
      'template:save',
      JSON.stringify({ connections: { db: { id: 'db', name: '库', driver: 'sqlite', password: 'secret' } } }),
      'saved'
    )
    expect(saved.canceled).toBe(false)
    expect(saved.filePath).toBe(savePath)
    expect(existsSync(savePath)).toBe(true)
    expect(readFileSync(savePath, 'utf8')).not.toContain('secret')

    mock.dialog.showOpenDialog.mockResolvedValueOnce({ canceled: false, filePaths: [savePath] })
    const opened = await handle<{ canceled: boolean; filePath?: string; content?: string }>('template:open')
    expect(opened.canceled).toBe(false)
    expect(opened.content).not.toContain('secret')
  })

  it('overwrites an existing file chosen in the save dialog', async () => {
    writeFileSync(savePath, '{"old":true}', 'utf8')
    mock.dialog.showSaveDialog.mockResolvedValueOnce({ canceled: false, filePath: savePath })
    const saved = await handle<{ canceled: boolean; filePath?: string; message?: string }>(
      'template:save',
      JSON.stringify({ fresh: true }),
      'saved'
    )
    expect(saved.canceled).toBe(false)
    expect(saved.filePath).toBe(savePath)
    expect(readFileSync(savePath, 'utf8')).toContain('"fresh"')
    expect(readFileSync(savePath, 'utf8')).not.toContain('"old"')
  })

  it('leaves the original template intact when replacement fails', async () => {
    const path = join(userDataDir, 'busy-label.msdx')
    writeFileSync(path, '{"old":true}', 'utf8')
    mock.dialog.showSaveDialog.mockResolvedValueOnce({ canceled: false, filePath: path })
    simulate.blockedDestination = path
    try {
      const result = await handle<{ message?: string }>('template:save', '{"updated":true}', 'busy-label')
      expect(result.message).toBe('simulated busy file')
      expect(readFileSync(path, 'utf8')).toBe('{"old":true}')
    } finally {
      simulate.blockedDestination = ''
    }
  })

  it('saves to an already-granted path exactly once', async () => {
    const before = readFileSync(savePath, 'utf8')
    const result = await handle<{ ok: boolean; filePath?: string; message?: string }>('template:saveTo', savePath, before)
    expect(result.ok).toBe(true)
    expect(result.filePath).toBe(savePath)
    expect(readFileSync(savePath, 'utf8')).toBe(before)
  })

  it('rejects reading or writing a path that was never granted', async () => {
    const unknown = join(ungrantedDir, 'unknown.msdx')
    expect((await handle<{ ok: boolean; message?: string }>('template:openPath', unknown)).ok).toBe(false)
    const saved = await handle<{ ok: boolean; message?: string }>('template:saveTo', unknown, '{}')
    expect(saved.ok).toBe(false)
  })

  it('allows saving a template selected in the open dialog and keeps sibling files read-only', async () => {
    const selected = join(ungrantedDir, 'selected.msdx')
    const sibling = join(ungrantedDir, 'sibling.msdx')
    writeFileSync(selected, '{}', 'utf8')
    writeFileSync(sibling, '{}', 'utf8')
    mock.dialog.showOpenDialog.mockResolvedValueOnce({ canceled: false, filePaths: [selected] })
    expect((await handle<{ filePath?: string }>('template:open')).filePath).toBe(selected)
    expect((await handle<{ ok: boolean }>('template:saveTo', selected, '{"edited":true}')).ok).toBe(true)
    expect((await handle<{ ok: boolean }>('template:openPath', sibling)).ok).toBe(true)
    expect((await handle<{ ok: boolean }>('template:saveTo', sibling, '{"edited":true}')).ok).toBe(false)
    expect(readFileSync(sibling, 'utf8')).toBe('{}')
  })

  it('writes unique files into the local template library and lists them', async () => {
    mkdirSync(templatesDir, { recursive: true })
    const first = await handle<{ ok: boolean; path?: string }>('template:saveToLib', '我的模板', '{"a":1}')
    const second = await handle<{ ok: boolean; path?: string }>('template:saveToLib', '我的模板', '{"a":2}')
    expect(first.ok).toBe(true)
    expect(second.ok).toBe(true)
    expect(first.path).not.toBe(second.path)
    expect(existsSync(first.path!)).toBe(true)

    const listed = await handle<{ ok: boolean; items?: Array<{ name: string }> }>('template:list')
    expect(listed.ok).toBe(true)
    expect(listed.items?.some((item) => item.name === '我的模板')).toBe(true)
  })

  it('deletes only files inside the template library', async () => {
    const created = await handle<{ ok: boolean; path?: string }>('template:saveToLib', '待删除', '{}')
    expect((await handle<{ ok: boolean }>('template:delete', created.path!)).ok).toBe(true)
    expect(existsSync(created.path!)).toBe(false)
    expect((await handle<{ ok: boolean }>('template:delete', savePath)).ok).toBe(false)
  })
})

afterAll(() => {
  rmSync(userDataDir, { recursive: true, force: true })
  rmSync(ungrantedDir, { recursive: true, force: true })
})

import { test, expect } from '@playwright/test'
import type { ElectronApplication, Page } from 'playwright'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launchApp, openFixture } from './fixtures/electron-app'

const member = JSON.stringify({
  userId: 7,
  mobileMasked: '138****0000',
  edition: 'enterprise',
  subscriptionActive: true,
  subscriptionEndTime: '2099-01-01T00:00:00.000Z'
})

function templateContent(openObjectIds?: string[]): string {
  return JSON.stringify({
    format: 'maxlabel-msdx',
    version: 3,
    app: 'MaxLabel',
    doc: {
      version: 3,
      name: '企业开放模板',
      widthMm: 60,
      heightMm: 40,
      ...(openObjectIds ? { openObjectIds } : {}),
      objects: [
        {
          id: 'open', type: 'text', x: 4, y: 4, w: 30, h: 6, rotation: 0,
          fontFamily: 'Arial', fontSize: 5, bold: false, align: 'left', color: '#000000',
          source: { kind: 'constant', value: 'OPEN' }
        },
        {
          id: 'locked', type: 'text', x: 4, y: 14, w: 30, h: 6, rotation: 0,
          fontFamily: 'Arial', fontSize: 5, bold: false, align: 'left', color: '#000000',
          source: { kind: 'constant', value: 'LOCKED' }
        }
      ]
    }
  })
}

async function stubEnterpriseShare(app: ElectronApplication, content: string, canEdit: boolean): Promise<void> {
  await app.evaluate(({ ipcMain }, payload) => {
    const replace = (channel: string, handler: (...args: never[]) => unknown) => {
      ipcMain.removeHandler(channel)
      ipcMain.handle(channel, handler as never)
    }
    const calls: Array<{ channel: string; input?: Record<string, unknown> }> = []
    ;(globalThis as unknown as Record<string, unknown>).__elementShareCalls = calls
    replace('share:overview', async () => ({
      ok: true,
      overview: {
        personal: {
          edition: 'enterprise', quotaBytes: 100 * 1024 * 1024, usedBytes: 0,
          remainingBytes: 100 * 1024 * 1024, canUpload: true
        },
        enterprise: {
          orgId: 5, orgName: '测试企业', edition: 'enterprise', seatActive: true, licenseActive: true,
          isAdmin: false, quotaBytes: 100 * 1024 * 1024, usedBytes: 0, remainingBytes: 100 * 1024 * 1024,
          canUpload: true, readOnly: false
        }
      }
    }))
    replace('share:personal-folder-list', async () => ({ ok: true, items: [] }))
    replace('share:folder-list', async () => ({
      ok: true,
      items: [{ id: 20, name: '企业文件夹', memberCount: 1, canManage: false }]
    }))
    const item = {
      id: 21, scope: 2, folderId: 20, contentType: 1, name: '企业模板.msdx', sizeBytes: 1024,
      canDelete: false, canEdit: payload.canEdit
    }
    replace('share:content-page', async () => ({ ok: true, total: 1, items: [item] }))
    replace('share:content-get', async () => ({
      ok: true,
      item: { ...item, storageType: 1, content: payload.content }
    }))
    replace('share:content-update', async (_e: unknown, _c: unknown, input: Record<string, unknown>) => {
      calls.push({ channel: 'update', input })
      return { ok: true }
    })
  }, { content, canEdit })
}

async function openEnterpriseTemplate(w: Page): Promise<void> {
  await w.locator('[data-testid="start-nav-open"]').click()
  await w.locator('[data-testid="open-template-tab-enterprise"]').click()
  await expect(w.locator('[data-testid="open-template-enterprise-folder"]')).toBeVisible({ timeout: 15_000 })
  const item = w.locator('[data-testid="open-template-library-item"]', { hasText: '企业模板.msdx' })
  await expect(item).toBeVisible({ timeout: 15_000 })
  await item.getByRole('button', { name: '打开' }).click()
  await expect(w.locator('[data-testid="start-page"]')).toBeHidden({ timeout: 15_000 })
  await expect(w.locator('[data-testid="toolbar"]')).toBeVisible()
}

test('enterprise template editors can open elements and persist the allow-list with the cloud template', async () => {
  const launched = await launchApp({ MAXLABEL_TEST_MALL_MEMBER: member })
  const w = launched.window
  try {
    await stubEnterpriseShare(launched.app, templateContent(), true)
    await openEnterpriseTemplate(w)
    await expect(w.locator('[data-testid="element-restricted-notice"]')).toHaveCount(0)

    const openRow = w.locator('[data-testid="layer-object-row"][data-object-id="open"]')
    await expect(openRow).toBeVisible()
    await openRow.click()
    await w.keyboard.press('Alt+Enter')
    await expect(w.locator('[data-testid="object-props-dialog"]')).toBeVisible({ timeout: 10_000 })
    await w.locator('[data-testid="object-props-tab-general"]').click()
    const toggle = w.locator('[data-testid="obj-open-element"]')
    await expect(toggle).toBeVisible()
    await expect(toggle).not.toBeChecked()
    await toggle.check()
    await w.locator('[data-testid="object-props-ok"]').click()
    await expect(w.locator('[data-testid="object-props-dialog"]')).toHaveCount(0)

    await w.keyboard.press('Control+s')
    const dialog = w.locator('[data-testid="template-save-dialog"]')
    await expect(dialog).toBeVisible()
    await expect(w.getByTestId('template-save-source-cloud')).toBeVisible()
    await w.getByTestId('template-save-cloud').click()
    await expect(dialog).toHaveCount(0)

    const calls = await launched.app.evaluate(() =>
      ((globalThis as unknown as Record<string, unknown>).__elementShareCalls ?? []) as Array<{ channel: string; input?: Record<string, unknown> }>)
    expect(calls).toHaveLength(1)
    expect(calls[0].channel).toBe('update')
    expect(calls[0].input?.id).toBe(21)
    const saved = JSON.parse(String(calls[0].input?.content)) as { doc?: { openObjectIds?: string[] } }
    expect(saved.doc?.openObjectIds).toEqual(['open'])
  } finally {
    await launched.close()
  }
})

test('viewers may modify only open elements, cannot edit locked ones, and can only save locally', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-open-viewer-'))
  const localPath = join(dir, 'restricted-copy.msdx')
  const launched = await launchApp({ MAXLABEL_TEST_MALL_MEMBER: member })
  const w = launched.window
  try {
    await stubEnterpriseShare(launched.app, templateContent(['open']), false)
    await launched.app.evaluate(({ dialog }, filePath) => {
      dialog.showSaveDialog = (async () => ({ canceled: false, filePath })) as never
    }, localPath)
    await openEnterpriseTemplate(w)

    await expect(w.locator('[data-testid="element-restricted-notice"]')).toBeVisible()
    const openRow = w.locator('[data-testid="layer-object-row"][data-object-id="open"]')
    const lockedRow = w.locator('[data-testid="layer-object-row"][data-object-id="locked"]')
    await expect(openRow).toHaveAttribute('data-object-open', 'true')
    await expect(lockedRow.locator('[data-testid="layer-object-locked"]')).toBeVisible()

    // Locked elements reject selection with the same restriction message.
    await lockedRow.click()
    await expect(lockedRow).not.toHaveAttribute('data-selected', 'true')
    await expect(w.locator('[data-testid="status-message"]')).toContainText('仅已开放的元素可修改')

    // Open elements remain fully editable.
    await openRow.click()
    await expect(openRow).toHaveAttribute('data-selected', 'true')
    await w.keyboard.press('Alt+Enter')
    await expect(w.locator('[data-testid="object-props-dialog"]')).toBeVisible({ timeout: 10_000 })
    await w.locator('[data-testid="object-props-tab-datasource"]').click()
    const value = w.locator('[data-testid="constant-source-value"]')
    await value.fill('EDITED')
    await w.locator('[data-testid="object-props-ok"]').click()
    await expect(w.locator('[data-testid="object-props-dialog"]')).toHaveCount(0)

    // Structural edits stay disabled.
    await expect(w.locator('[data-testid="toolbar"] button[title^="删除"]')).toBeDisabled()
    await expect(w.locator('[data-testid="toolbar"] [data-tool="text"]')).toBeDisabled()

    await w.keyboard.press('Control+s')
    const dialog = w.locator('[data-testid="template-save-dialog"]')
    await expect(dialog).toBeVisible()
    await expect(w.locator('[data-testid="template-save-source-cloud"]')).toHaveCount(0)
    await w.getByTestId('template-save-local').click()
    await expect(dialog).toHaveCount(0)

    await expect.poll(async () => {
      try { return (await readFile(localPath, 'utf8')).length } catch { return 0 }
    }, { timeout: 10_000 }).toBeGreaterThan(0)
    const saved = JSON.parse(await readFile(localPath, 'utf8')) as {
      doc?: { openObjectIds?: string[]; objects?: Array<{ id: string; source?: { value?: string } }> }
    }
    expect(saved.doc?.openObjectIds).toEqual(['open'])
    expect(saved.doc?.objects?.find((object) => object.id === 'open')?.source?.value).toBe('EDITED')
    expect(saved.doc?.objects?.find((object) => object.id === 'locked')?.source?.value).toBe('LOCKED')
    const calls = await launched.app.evaluate(() =>
      ((globalThis as unknown as Record<string, unknown>).__elementShareCalls ?? []) as unknown[])
    expect(calls).toHaveLength(0)

    // Local save keeps the current tab restricted.
    await expect(w.locator('[data-testid="element-restricted-notice"]')).toBeVisible()
    await expect(w.locator('[data-testid="layer-object-row"][data-object-id="locked"] [data-testid="layer-object-locked"]')).toBeVisible()
  } finally {
    await launched.close()
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
})

test('a locally saved restricted template stays restricted when reopened', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-open-local-'))
  const file = join(dir, 'restricted.msdx')
  await writeFile(file, templateContent(['open']), 'utf8')
  const launched = await launchApp({ MAXLABEL_OPEN_PATH: file })
  const w = launched.window
  try {
    await openFixture(w)
    await expect(w.locator('[data-testid="element-restricted-notice"]')).toBeVisible()
    const openRow = w.locator('[data-testid="layer-object-row"][data-object-id="open"]')
    const lockedRow = w.locator('[data-testid="layer-object-row"][data-object-id="locked"]')
    await expect(openRow).toHaveAttribute('data-object-open', 'true')
    await expect(lockedRow.locator('[data-testid="layer-object-locked"]')).toBeVisible()

    await lockedRow.click()
    await expect(lockedRow).not.toHaveAttribute('data-selected', 'true')
    await openRow.click()
    await expect(openRow).toHaveAttribute('data-selected', 'true')

    await w.keyboard.press('Control+s')
    const dialog = w.locator('[data-testid="template-save-dialog"]')
    await expect(dialog).toBeVisible()
    await expect(w.locator('[data-testid="template-save-source-cloud"]')).toHaveCount(0)
  } finally {
    await launched.close()
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
})

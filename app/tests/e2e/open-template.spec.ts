import { test, expect } from '@playwright/test'
import { appRoot, launchApp, makeFixtureTemplate, openFixture, type LaunchedApp } from './fixtures/electron-app'
import { join } from 'node:path'
import { readFile } from 'node:fs/promises'

const member = JSON.stringify({
  userId: 7,
  mobileMasked: '138****0000',
  edition: 'standard',
  subscriptionActive: true,
  subscriptionEndTime: '2099-01-01T00:00:00.000Z'
})

const MSDX = JSON.stringify({
  format: 'maxlabel-msdx',
  version: 3,
  app: 'MaxLabel',
  doc: { version: 3, name: '云端模板', widthMm: 60, heightMm: 40, objects: [] }
})

async function stubShare(app: LaunchedApp['app']): Promise<void> {
  await app.evaluate(({ ipcMain }, content) => {
    const replace = (channel: string, handler: (...args: never[]) => unknown) => {
      ipcMain.removeHandler(channel)
      ipcMain.handle(channel, handler as never)
    }
    replace('share:overview', async () => ({
      ok: true,
      overview: {
        personal: { edition: 'standard', quotaBytes: 10 * 1024 * 1024, usedBytes: 1024, remainingBytes: 10 * 1024 * 1024 - 1024, canUpload: true },
        enterprise: null
      }
    }))
    replace('share:personal-folder-list', async () => ({ ok: true, items: [] }))
    replace('share:folder-list', async () => ({ ok: true, items: [] }))
    replace('share:content-page', async () => ({
      ok: true,
      total: 1,
      items: [{ id: 11, scope: 1, folderId: null, contentType: 1, name: '云端模板.msdx', sizeBytes: 1024, createTime: '2026-12-02T00:00:00.000Z' }]
    }))
    replace('share:content-get', async () => ({
      ok: true,
      item: { id: 11, scope: 1, folderId: null, contentType: 1, name: '云端模板.msdx', sizeBytes: 1024, storageType: 1, content }
    }))
    replace('share:content-create', async () => ({ ok: true, id: 12 }))
  }, MSDX)
}

async function stubEnterpriseShare(app: LaunchedApp['app']): Promise<void> {
  await app.evaluate(({ ipcMain }, content) => {
    const replace = (channel: string, handler: (...args: never[]) => unknown) => {
      ipcMain.removeHandler(channel)
      ipcMain.handle(channel, handler as never)
    }
    replace('share:overview', async () => ({
      ok: true,
      overview: {
        personal: { edition: 'standard', quotaBytes: 10 * 1024 * 1024, usedBytes: 0, remainingBytes: 10 * 1024 * 1024, canUpload: true },
        enterprise: {
          orgId: 5, orgName: '测试企业', edition: 'enterprise', seatActive: true, licenseActive: true,
          isAdmin: false, quotaBytes: 10 * 1024 * 1024, usedBytes: 0, remainingBytes: 10 * 1024 * 1024,
          canUpload: true, readOnly: false
        }
      }
    }))
    replace('share:personal-folder-list', async () => ({ ok: true, items: [] }))
    replace('share:folder-list', async () => ({ ok: true, items: [{ id: 20, name: '企业文件夹', memberCount: 1, canManage: true }] }))
    replace('share:content-page', async (_e, _context, input: { scope: number }) => ({
      ok: true,
      total: 1,
      items: input.scope === 2
        ? [{ id: 21, scope: 2, folderId: 20, contentType: 1, name: '企业模板.msdx', sizeBytes: 1024, createTime: '2026-12-02T00:00:00.000Z' }]
        : []
    }))
    replace('share:content-get', async () => ({
      ok: true,
      item: { id: 21, scope: 2, folderId: 20, contentType: 1, name: '企业模板.msdx', sizeBytes: 1024, storageType: 1, content }
    }))
  }, MSDX)
}

test('open template page exposes personal library and opens a template', async () => {
  const launched = await launchApp({ MAXLABEL_TEST_MALL_MEMBER: member })
  const w = launched.window
  try {
    await stubShare(launched.app)
    await w.locator('[data-testid="start-nav-open"]').click()
    await expect(w.locator('[data-testid="open-template-dialog"]')).toBeVisible()
    await expect(w.locator('[data-testid="open-template-tab-local"]')).toBeVisible()
    await expect(w.locator('[data-testid="open-template-tab-personal"]')).toBeVisible()
    await expect(w.locator('[data-testid="open-template-tab-enterprise"]')).toBeVisible()

    await w.locator('[data-testid="open-template-tab-personal"]').click()
    const item = w.locator('[data-testid="open-template-library-item"]', { hasText: '云端模板.msdx' })
    await expect(item).toBeVisible()
    await item.getByRole('button', { name: '打开' }).click()
    await expect(w.locator('[data-testid="start-page"]')).toBeHidden({ timeout: 15_000 })
    await expect(w.locator('[data-testid="toolbar"]')).toBeVisible()
  } finally {
    await launched.close()
  }
})

test('enterprise library lists folders and opens an enterprise template', async () => {
  const launched = await launchApp({ MAXLABEL_TEST_MALL_MEMBER: member })
  const w = launched.window
  try {
    await stubEnterpriseShare(launched.app)
    await w.locator('[data-testid="start-nav-open"]').click()
    await w.locator('[data-testid="open-template-tab-enterprise"]').click()
    await expect(w.locator('[data-testid="open-template-enterprise-folder"]')).toBeVisible()
    const item = w.locator('[data-testid="open-template-library-item"]', { hasText: '企业模板.msdx' })
    await expect(item).toBeVisible({ timeout: 15_000 })
    await item.getByRole('button', { name: '打开' }).click()
    await expect(w.locator('[data-testid="start-page"]')).toBeHidden({ timeout: 15_000 })
    await expect(w.locator('[data-testid="toolbar"]')).toBeVisible()
  } finally {
    await launched.close()
  }
})

test('enterprise tab shows loading instead of unavailable while the overview loads', async () => {
  const launched = await launchApp({ MAXLABEL_TEST_MALL_MEMBER: member })
  const w = launched.window
  try {
    await launched.app.evaluate(({ ipcMain }) => {
      const replace = (channel: string, handler: (...args: never[]) => unknown) => {
        ipcMain.removeHandler(channel)
        ipcMain.handle(channel, handler as never)
      }
      replace('share:overview', async () => {
        await new Promise((resolve) => setTimeout(resolve, 800))
        return {
          ok: true,
          overview: {
            personal: { edition: 'standard', quotaBytes: 10 * 1024 * 1024, usedBytes: 0, remainingBytes: 10 * 1024 * 1024, canUpload: true },
            enterprise: {
              orgId: 5, orgName: '测试企业', edition: 'enterprise', seatActive: true, licenseActive: true,
              isAdmin: false, quotaBytes: 10 * 1024 * 1024, usedBytes: 0, remainingBytes: 10 * 1024 * 1024,
              canUpload: true, readOnly: false
            }
          }
        }
      })
      replace('share:personal-folder-list', async () => ({ ok: true, items: [] }))
      replace('share:folder-list', async () => ({ ok: true, items: [{ id: 20, name: '企业文件夹', memberCount: 1, canManage: true }] }))
      replace('share:content-page', async () => ({ ok: true, items: [], total: 0 }))
    }, MSDX)
    await w.locator('[data-testid="start-nav-open"]').click()
    await w.locator('[data-testid="open-template-tab-enterprise"]').click()
    await expect(w.locator('[data-testid="open-template-library-loading"]')).toBeVisible()
    await expect(w.getByText('当前账户未加入企业或没有企业席位')).toHaveCount(0)
    await expect(w.locator('[data-testid="open-template-enterprise-folder"]')).toBeVisible({ timeout: 15_000 })
  } finally {
    await launched.close()
  }
})

test('folder list failure does not masquerade as no enterprise seat', async () => {
  const launched = await launchApp({ MAXLABEL_TEST_MALL_MEMBER: member })
  const w = launched.window
  try {
    await launched.app.evaluate(({ ipcMain }) => {
      const replace = (channel: string, handler: (...args: never[]) => unknown) => {
        ipcMain.removeHandler(channel)
        ipcMain.handle(channel, handler as never)
      }
      replace('share:overview', async () => ({
        ok: true,
        overview: {
          personal: { edition: 'standard', quotaBytes: 10 * 1024 * 1024, usedBytes: 0, remainingBytes: 10 * 1024 * 1024, canUpload: true },
          enterprise: {
            orgId: 5, orgName: '测试企业', edition: 'enterprise', seatActive: true, licenseActive: true,
            isAdmin: false, quotaBytes: 10 * 1024 * 1024, usedBytes: 0, remainingBytes: 10 * 1024 * 1024,
            canUpload: true, readOnly: false
          }
        }
      }))
      replace('share:personal-folder-list', async () => ({ ok: true, items: [] }))
      replace('share:folder-list', async () => ({ ok: false, error: 'folder list failed' }))
      replace('share:content-page', async () => ({ ok: true, items: [], total: 0 }))
    }, MSDX)
    await w.locator('[data-testid="start-nav-open"]').click()
    await w.locator('[data-testid="open-template-tab-enterprise"]').click()
    await expect(w.getByText('folder list failed')).toBeVisible({ timeout: 15_000 })
    await expect(w.getByText('当前账户未加入企业或没有企业席位')).toHaveCount(0)
  } finally {
    await launched.close()
  }
})

test('local save offers both destinations and returns from login', async () => {
  const fixture = await makeFixtureTemplate()
  const launched = await launchApp({ MAXLABEL_OPEN_PATH: fixture.path })
  const w = launched.window
  try {
    await openFixture(w)
    await w.keyboard.press('Control+s')
    const saveDialog = w.getByTestId('template-save-dialog')
    await expect(saveDialog).toBeVisible()
    await expect(saveDialog).toContainText(fixture.path)
    await w.getByTestId('template-save-source-cloud').click()
    await w.getByRole('button', { name: '登录', exact: true }).click()
    await expect(w.getByTestId('mall-login-dialog')).toBeVisible()
    await w.keyboard.press('Escape')
    await expect(saveDialog).toBeVisible()
    await expect(w.getByTestId('template-save-source-cloud')).toHaveAttribute('aria-pressed', 'true')
    await w.getByTestId('template-save-source-local').click()
    await w.getByTestId('template-save-local').click()
    await expect(saveDialog).toHaveCount(0)
    await expect(w.getByTestId('status-message')).toContainText('已保存')
  } finally {
    await launched.close()
  }
})

test('save as searches enterprise folders, retries failure and links future cloud saves to the new copy', async () => {
  const fixture = await makeFixtureTemplate()
  const launched = await launchApp({ MAXLABEL_TEST_MALL_MEMBER: member, MAXLABEL_OPEN_PATH: fixture.path })
  const w = launched.window
  try {
    await stubEnterpriseShare(launched.app)
    await launched.app.evaluate(({ ipcMain }) => {
      const state = globalThis as unknown as { attempts?: number; payload?: Record<string, unknown>; updateId?: number }
      ipcMain.removeHandler('share:content-create')
      ipcMain.handle('share:content-create', async (_e, _context, payload: Record<string, unknown>) => {
        state.attempts = (state.attempts ?? 0) + 1
        if (state.attempts === 1) return { ok: false, error: 'quota exceeded' }
        state.payload = payload
        return { ok: true, id: 99 }
      })
      ipcMain.removeHandler('share:content-update')
      ipcMain.handle('share:content-update', async (_e, _context, payload: { id: number }) => {
        state.updateId = payload.id
        return { ok: true }
      })
    })
    await openFixture(w)
    await w.keyboard.press('Control+Shift+s')
    await w.getByTestId('template-save-source-cloud').click()
    await w.getByTestId('template-save-scope-2').click()
    const search = w.getByRole('searchbox', { name: '搜索文件夹' })
    await search.fill('不存在')
    await expect(w.getByText('没有匹配的文件夹')).toBeVisible()
    const save = w.getByTestId('template-save-cloud')
    await expect(save).toBeDisabled()
    await search.fill('企业')
    await w.getByTestId('template-save-folder-20').click()
    await expect(w.getByTestId('template-save-dialog')).toContainText('企业模板库 / 企业文件夹')
    const filename = w.getByRole('textbox', { name: '文件名', exact: true })
    await filename.fill('企业模板')
    await save.click()
    await expect(w.getByRole('alert')).toContainText('已有同名模板')
    await filename.fill('新模板')
    await save.click()
    await expect(w.getByRole('alert')).toContainText('quota exceeded')
    await save.click()
    await expect(w.getByTestId('template-save-dialog')).toHaveCount(0)
    const payload = await launched.app.evaluate(() => (globalThis as unknown as { payload?: Record<string, unknown> }).payload)
    expect(payload).toMatchObject({ scope: 2, folderId: 20, name: '新模板.msdx' })
    await w.keyboard.press('Control+s')
    await expect(w.getByTestId('template-save-source-cloud')).toHaveAttribute('aria-pressed', 'true')
    await w.getByTestId('template-save-cloud').click()
    await expect(w.getByTestId('template-save-dialog')).toHaveCount(0)
    expect(await launched.app.evaluate(() => (globalThis as unknown as { updateId?: number }).updateId)).toBe(99)
  } finally {
    await launched.close()
  }
})

test('saving an imported lsdx confirms an acknowledged cloud save without creating a duplicate', async () => {
  const launched = await launchApp({
    MAXLABEL_TEST_MALL_MEMBER: member,
    MAXLABEL_OPEN_PATH: join(appRoot, 'fixtures', 'lsdx', 'minimal.lsdx')
  })
  const w = launched.window
  try {
    await stubShare(launched.app)
    await launched.app.evaluate(({ ipcMain }) => {
      let saved: Record<string, unknown> | undefined
      let readsAfterSave = 0
      const state = globalThis as unknown as { creates: number }
      state.creates = 0
      ipcMain.removeHandler('share:content-create')
      ipcMain.handle('share:content-create', (_e, _context, payload: Record<string, unknown>) => {
        state.creates++
        saved = { ...payload, id: 12, folderId: null }
        return { ok: true, id: 0 }
      })
      ipcMain.removeHandler('share:content-page')
      ipcMain.handle('share:content-page', () => {
        const items = saved && ++readsAfterSave > 1 ? [saved] : []
        return { ok: true, items, total: items.length }
      })
      ipcMain.removeHandler('share:content-get')
      ipcMain.handle('share:content-get', (_e, _context, id: number) => ({
        ok: id === 12 && !!saved, item: saved
      }))
    })
    await openFixture(w)
    const dismiss = w.getByRole('button', { name: '知道了' })
    if (await dismiss.isVisible().catch(() => false)) await dismiss.click()
    await w.keyboard.press('Control+s')
    await expect(w.locator('[data-testid="template-save-dialog"]')).toBeVisible({ timeout: 15_000 })
    await expect(w.locator('[data-testid="template-save-local"]')).toBeVisible()
    await w.getByTestId('template-save-source-cloud').click()
    await expect(w.getByTestId('template-save-folder-root')).toHaveAttribute('aria-pressed', 'true')
    await w.getByTestId('template-save-source-local').click()
    await expect(w.getByTestId('template-save-local')).toBeVisible()
    await w.locator('[data-testid="template-save-source-cloud"]').click()
    await w.locator('[data-testid="template-save-cloud"]').click()
    await expect(w.getByRole('alert')).toContainText('模板暂未确认')
    await w.locator('[data-testid="template-save-cloud"]').click()
    await expect(w.locator('[data-testid="template-save-dialog"]')).toHaveCount(0, { timeout: 15_000 })
    expect(await launched.app.evaluate(() => (globalThis as unknown as { creates: number }).creates)).toBe(1)
  } finally {
    await launched.close()
  }
})

test('saving an lsdx reopened from recent supports local save and returning from login', async () => {
  const launched = await launchApp({
    MAXLABEL_OPEN_PATH: join(appRoot, 'fixtures', 'lsdx', 'minimal.lsdx')
  })
  const w = launched.window
  try {
    await stubShare(launched.app)
    await openFixture(w)
    const dismissFirst = w.getByRole('button', { name: '知道了' })
    if (await dismissFirst.isVisible().catch(() => false)) await dismissFirst.click()
    await w.keyboard.press('Control+w')
    await expect(w.locator('[data-testid="start-page"]')).toBeVisible({ timeout: 15_000 })
    await w.locator('[data-testid="start-recent-item"]').first().click()
    await expect(w.locator('[data-testid="start-page"]')).toBeHidden({ timeout: 15_000 })
    await w.waitForTimeout(600)
    const dismissSecond = w.getByRole('button', { name: '知道了' })
    if (await dismissSecond.isVisible().catch(() => false)) await dismissSecond.click()
    await w.keyboard.press('Control+s')
    await expect(w.locator('[data-testid="template-save-dialog"]')).toBeVisible({ timeout: 15_000 })
    await w.locator('[data-testid="template-save-source-cloud"]').click()
    await w.getByRole('button', { name: '登录', exact: true }).click()
    await expect(w.getByTestId('mall-login-dialog')).toBeVisible()
    await w.keyboard.press('Escape')
    await expect(w.getByTestId('mall-login-dialog')).toHaveCount(0)
    await expect(w.getByTestId('template-save-dialog')).toBeVisible()
    await w.getByTestId('template-save-source-local').click()
    const path = join(launched.userDataDir, 'imported-local.msdx')
    await launched.app.evaluate(({ dialog }, filePath) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath })
    }, path)
    await w.getByTestId('template-save-local').click()
    await expect.poll(() => readFile(path, 'utf8').catch(() => '')).toContain('maxlabel-msdx')
  } finally {
    await launched.close()
  }
})

test('file menu no longer exposes share and keeps template library naming', async () => {
  const launched = await launchApp({ MAXLABEL_TEST_MALL_MEMBER: member })
  const w = launched.window
  try {
    await stubShare(launched.app)
    await w.locator('[data-menu-title="文件(F)"]').click()
    await expect(w.getByText('分享(T)...')).toHaveCount(0)
    await w.keyboard.press('Escape')
    await expect(w.locator('[data-testid="start-nav-personal"]')).toContainText('个人模板库')
    await expect(w.locator('[data-testid="start-nav-enterprise"]')).toContainText('企业模板库')
  } finally {
    await launched.close()
  }
})

import { test, expect } from '@playwright/test'
import { appRoot, launchApp, makeFixtureTemplate, openFixture, type LaunchedApp } from './fixtures/electron-app'
import { join } from 'node:path'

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

test('local save offers cloud upload and remembers disable choice', async () => {
  const fixture = await makeFixtureTemplate()
  const launched = await launchApp({
    MAXLABEL_TEST_MALL_MEMBER: member,
    MAXLABEL_OPEN_PATH: fixture.path
  })
  const w = launched.window
  try {
    await stubShare(launched.app)
    await openFixture(w)
    await w.keyboard.press('Control+s')
    await expect(w.locator('[data-testid="cloud-upload-prompt"]')).toBeVisible({ timeout: 15_000 })
    await w.locator('[data-testid="cloud-upload-not-now"]').click()
    await expect(w.locator('[data-testid="cloud-upload-prompt"]')).toHaveCount(0)

    await w.keyboard.press('Control+s')
    await expect(w.locator('[data-testid="cloud-upload-prompt"]')).toBeVisible({ timeout: 15_000 })
    await w.locator('[data-testid="cloud-upload-disable"]').click()
    await expect(w.locator('[data-testid="cloud-upload-prompt"]')).toHaveCount(0)

    await w.keyboard.press('Control+s')
    await expect(w.locator('[data-testid="cloud-upload-prompt"]')).toHaveCount(0)
  } finally {
    await launched.close()
  }
})

test('cloud upload succeeds after a retry and the prompt can be re-enabled', async () => {
  const fixture = await makeFixtureTemplate()
  const launched = await launchApp({
    MAXLABEL_TEST_MALL_MEMBER: member,
    MAXLABEL_OPEN_PATH: fixture.path
  })
  const w = launched.window
  try {
    await stubShare(launched.app)
    await launched.app.evaluate(({ ipcMain }) => {
      const state = globalThis as unknown as { __createAttempts?: number; __createdName?: string }
      state.__createAttempts = 0
      ipcMain.removeHandler('share:content-create')
      ipcMain.handle('share:content-create', async (_e, _context, payload: { name: string }) => {
        state.__createAttempts = (state.__createAttempts ?? 0) + 1
        if (state.__createAttempts === 1) return { ok: false, error: 'quota exceeded' }
        state.__createdName = payload.name
        return { ok: true, id: 99 }
      })
    })
    await openFixture(w)
    await w.keyboard.press('Control+s')
    await expect(w.locator('[data-testid="cloud-upload-prompt"]')).toBeVisible({ timeout: 15_000 })
    await w.waitForTimeout(300)
    await w.locator('[data-testid="cloud-upload-confirm"]').click()
    await expect(w.locator('[data-testid="cloud-upload-prompt"]')).toContainText('quota exceeded')
    await w.locator('[data-testid="cloud-upload-confirm"]').click()
    await expect(w.locator('[data-testid="cloud-upload-prompt"]')).toHaveCount(0)
    expect(await launched.app.evaluate(() => (globalThis as unknown as { __createAttempts?: number }).__createAttempts)).toBe(2)

    // Disable from a later save, then re-enable in system settings.
    await w.keyboard.press('Control+s')
    await expect(w.locator('[data-testid="cloud-upload-prompt"]')).toBeVisible({ timeout: 15_000 })
    await w.locator('[data-testid="cloud-upload-disable"]').click()
    await w.keyboard.press('Control+s')
    await expect(w.locator('[data-testid="cloud-upload-prompt"]')).toHaveCount(0)
    await w.locator('[data-menu-title="选项(O)"]').click()
    await w.getByText('系统选项(C)...').click()
    await expect(w.locator('[data-testid="options-dialog"]')).toBeVisible()
    const enabled = w.locator('[data-testid="cloud-upload-prompt-enabled"]')
    if (!(await enabled.isChecked())) await enabled.check()
    await w.locator('[data-testid="options-save"]').click()
    await w.keyboard.press('Control+s')
    await expect(w.locator('[data-testid="cloud-upload-prompt"]')).toBeVisible({ timeout: 15_000 })
  } finally {
    await launched.close()
  }
})

test('saving an imported lsdx asks for cloud or local destination', async () => {
  const launched = await launchApp({
    MAXLABEL_TEST_MALL_MEMBER: member,
    MAXLABEL_OPEN_PATH: join(appRoot, 'fixtures', 'lsdx', 'minimal.lsdx')
  })
  const w = launched.window
  try {
    await stubShare(launched.app)
    await openFixture(w)
    const dismiss = w.getByRole('button', { name: '知道了' })
    if (await dismiss.isVisible().catch(() => false)) await dismiss.click()
    await w.keyboard.press('Control+s')
    await expect(w.locator('[data-testid="imported-save-dialog"]')).toBeVisible({ timeout: 15_000 })
    await w.waitForTimeout(300)
    await w.locator('[data-testid="imported-save-cloud"]').click()
    await expect(w.locator('[data-testid="imported-save-dialog"]')).toHaveCount(0, { timeout: 15_000 })
  } finally {
    await launched.close()
  }
})

test('saving an lsdx reopened from recent also asks for cloud or local destination', async () => {
  const launched = await launchApp({
    MAXLABEL_TEST_MALL_MEMBER: member,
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
    await expect(w.locator('[data-testid="imported-save-dialog"]')).toBeVisible({ timeout: 15_000 })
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

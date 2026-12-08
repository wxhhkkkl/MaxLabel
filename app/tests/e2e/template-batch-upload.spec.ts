import { test, expect } from '@playwright/test'
import { delimiter, join } from 'node:path'
import { appRoot, launchApp, makeFixtureTemplate } from './fixtures/electron-app'

const member = JSON.stringify({
  userId: 7,
  mobileMasked: '138****0000',
  edition: 'standard',
  subscriptionActive: true,
  subscriptionEndTime: '2099-01-01T00:00:00.000Z'
})

test('batch uploads msdx and lsdx into the personal template library', async () => {
  const msdx = await makeFixtureTemplate()
  const lsdx = join(appRoot, 'fixtures', 'lsdx', 'minimal.lsdx')
  const launched = await launchApp({
    MAXLABEL_TEST_MALL_MEMBER: member,
    MAXLABEL_PICK_PATHS: [msdx.path, lsdx].join(delimiter)
  })
  const w = launched.window
  try {
    await launched.app.evaluate(({ ipcMain }) => {
      const replace = (channel: string, handler: (...args: never[]) => unknown) => {
        ipcMain.removeHandler(channel)
        ipcMain.handle(channel, handler as never)
      }
      ;(globalThis as unknown as { __batchCreates?: number }).__batchCreates = 0
      replace('share:overview', async () => ({
        ok: true,
        overview: {
          personal: { edition: 'standard', quotaBytes: 10 * 1024 * 1024, usedBytes: 0, remainingBytes: 10 * 1024 * 1024, canUpload: true },
          enterprise: null
        }
      }))
      replace('share:personal-folder-list', async () => ({ ok: true, items: [] }))
      replace('share:content-page', async () => ({ ok: true, items: [], total: 0 }))
      replace('share:content-create', async () => {
        const state = globalThis as unknown as { __batchCreates?: number }
        state.__batchCreates = (state.__batchCreates ?? 0) + 1
        return { ok: true, id: 100 + state.__batchCreates }
      })
    })

    await w.locator('[data-testid="start-nav-personal"]').click()
    await w.locator('[data-testid="start-space-upload"]').first().click()
    await expect(w.locator('[data-testid="template-upload-progress"]')).toBeVisible({ timeout: 15_000 })
    await expect(w.locator('[data-testid="template-upload-progress"]')).toContainText('成功 2', { timeout: 30_000 })
    const creates = await launched.app.evaluate(() =>
      (globalThis as unknown as { __batchCreates?: number }).__batchCreates ?? 0)
    expect(creates).toBe(2)
  } finally {
    await launched.close()
  }
})

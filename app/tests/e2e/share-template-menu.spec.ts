import { test, expect } from '@playwright/test'
import { launchApp } from './fixtures/electron-app'

test('文件菜单包含分享功能入口', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await w.locator('[data-testid="toolbar"] button[title="新建标签模版"]').click()
    await w.locator('[data-testid="new-label-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="new-label-select"]').click()
    await expect(w.locator('[data-testid="toolbar"]')).toBeVisible({ timeout: 10_000 })
    await w.locator('[data-menu-title="文件(F)"]').click()
    await expect(w.locator('[data-menu-item="分享(T)..."]')).toBeVisible()
  } finally {
    await launched.close()
  }
})

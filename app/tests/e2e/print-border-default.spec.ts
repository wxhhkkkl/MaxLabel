import { test, expect } from '@playwright/test'
import { launchApp } from './fixtures/electron-app'

/** 「打印标签边框」不记忆上次勾选：打开打印对话框时始终默认不勾选。 */
test('打印标签边框默认不勾选，其它高级打印选项仍恢复', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await w.evaluate(() => {
      localStorage.setItem('maxlabel.print-advanced.v1', JSON.stringify({ printBorder: true, updateSerial: true }))
    })
    await w.reload()
    await w.locator('[data-testid="start-page"]').waitFor({ timeout: 15_000 })
    await w.locator('[data-testid="toolbar"] button[title="新建标签模版"]').click()
    await w.locator('[data-testid="new-label-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="new-label-select"]').click()
    await expect(w.locator('[data-testid="toolbar"]')).toBeVisible({ timeout: 10_000 })

    await w.locator('[data-testid="toolbar"] button[title="打印"]').click()
    await w.locator('[data-testid="print-dialog"]').waitFor({ timeout: 10_000 })
    await expect(w.locator('[data-testid="print-option-border"]')).not.toBeChecked()
    // 只重置边框；其它高级选项仍按偏好恢复。
    await expect(w.locator('[data-testid="print-option-update-vars"]')).toBeChecked()
  } finally {
    await launched.close()
  }
})

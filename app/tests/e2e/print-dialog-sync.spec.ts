import { test, expect, type Page } from '@playwright/test'
import { launchApp } from './fixtures/electron-app'

async function createLabel(page: Page): Promise<void> {
  await page.locator('[data-testid="toolbar"] button[title="新建标签模版"]').click()
  await page.locator('[data-testid="new-label-dialog"]').waitFor({ timeout: 10_000 })
  await page.locator('[data-testid="new-label-select"]').click()
  await expect(page.locator('[data-testid="toolbar"]')).toBeVisible({ timeout: 10_000 })
  await page.locator('[data-testid="print-dock"]').waitFor({ timeout: 10_000 })
}

/** 打印窗口的「打印数量 / 单签拷贝」与右侧打印面板必须是同一份值。 */
test('打印窗口与右侧打印面板的数量/拷贝互相同步，且窗口不再铺满屏幕', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await createLabel(w)

    // 右侧面板先填值
    await w.locator('[data-testid="print-count"]').fill('5')
    await w.locator('[data-testid="print-copies"]').fill('2')

    await w.locator('[data-testid="toolbar"] [title="打印"]').click()
    const dialog = w.locator('[data-testid="print-dialog"]')
    await expect(dialog).toBeVisible({ timeout: 10_000 })
    const panel = w.locator('[data-testid="print-dialog-panel"]')

    // 窗口缩小：不再铺满整个视口
    const box = await panel.boundingBox()
    const viewport = await w.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }))
    expect(box).not.toBeNull()
    expect(box!.width).toBeLessThanOrEqual(900)
    expect(box!.height).toBeLessThanOrEqual(viewport.height * 0.92)

    // 打开时带出右侧面板的值
    await expect(w.locator('[data-testid="print-dialog-count"]')).toHaveValue('5')
    await expect(w.locator('[data-testid="print-dialog-copies"]')).toHaveValue('2')

    // 在打印窗口里改值，关闭后右侧面板同步
    await w.locator('[data-testid="print-dialog-count"]').fill('7')
    await w.locator('[data-testid="print-dialog-copies"]').fill('3')
    await w.locator('[data-testid="print-dialog"] button[aria-label="关闭打印对话框"]').click()
    await expect(dialog).toHaveCount(0)

    await expect(w.locator('[data-testid="print-count"]')).toHaveValue('7')
    await expect(w.locator('[data-testid="print-copies"]')).toHaveValue('3')
  } finally {
    await launched.close()
  }
})

import { test, expect, type Page } from '@playwright/test'
import { launchApp } from './fixtures/electron-app'

async function createLabel(page: Page): Promise<void> {
  await page.locator('[data-testid="toolbar"] button[title="新建标签模版"]').click()
  await page.locator('[data-testid="new-label-dialog"]').waitFor({ timeout: 10_000 })
  await page.locator('[data-testid="new-label-select"]').click()
  await expect(page.locator('[data-testid="toolbar"]')).toBeVisible({ timeout: 10_000 })
}

/** 「标签格式设置」窗口可拖动，且整体尺寸比原来的 760px 宽更紧凑。 */
test('标签格式设置窗口可以拖动且尺寸更小', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await createLabel(w)
    await w.locator('canvas').first().dblclick({ position: { x: 500, y: 300 }, force: true })
    const dialog = w.locator('[data-testid="new-label-dialog"]')
    await expect(dialog).toBeVisible({ timeout: 10_000 })
    await expect(dialog).toHaveAttribute('aria-label', '标签格式设置')

    const before = await dialog.boundingBox()
    expect(before).not.toBeNull()
    expect(before!.width).toBeLessThanOrEqual(740)

    const header = dialog.locator('[data-testid="new-label-dialog-titlebar"]')
    const box = await header.boundingBox()
    if (!box) throw new Error('标题栏不可见')
    await w.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await w.mouse.down()
    await w.mouse.move(box.x + box.width / 2 + 90, box.y + box.height / 2 + 60, { steps: 10 })
    await w.mouse.up()
    await w.waitForTimeout(300)

    const after = await dialog.boundingBox()
    expect(after).not.toBeNull()
    expect(after!.x - before!.x).toBeGreaterThan(60)
    expect(after!.y - before!.y).toBeGreaterThan(30)
    // 拖动只挪位置，不改变窗口尺寸。
    expect(after!.width).toBeCloseTo(before!.width, 0)
    expect(after!.height).toBeCloseTo(before!.height, 0)
  } finally {
    await launched.close()
  }
})

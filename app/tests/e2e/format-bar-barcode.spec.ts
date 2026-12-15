import { test, expect, type Page } from '@playwright/test'
import { launchApp } from './fixtures/electron-app'

async function createLabel(page: Page): Promise<void> {
  await page.locator('[data-testid="toolbar"] button[title="新建标签模版"]').click()
  await page.locator('[data-testid="new-label-dialog"]').waitFor({ timeout: 10_000 })
  await page.locator('[data-testid="new-label-select"]').click()
  await expect(page.locator('[data-testid="toolbar"]')).toBeVisible({ timeout: 10_000 })
}

async function addAndSelectBarcode(page: Page): Promise<void> {
  await page.locator('[data-tool="barcode"]').click()
  const canvas = page.locator('canvas').first()
  for (let attempt = 0; attempt < 3; attempt++) {
    await canvas.click({ position: { x: 220, y: 200 }, force: true })
    await page.waitForTimeout(600)
    if (await page.locator('[data-active-fabric-transform]').count()) return
  }
  throw new Error('条码没有被选中')
}

/** 格式栏的文本工具在选中条码后应作用于条码的人读文字样式。 */
test('选中条码后格式栏可改人读文字的字体样式与对齐', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await createLabel(w)
    await addAndSelectBarcode(w)

    const bold = w.locator('[data-testid="format-bar"] button[title="粗体"]')
    await expect(bold).toBeEnabled()
    await expect(w.locator('[data-testid="format-font-family"]')).toBeEnabled()
    await expect(w.locator('[data-testid="format-font-size"]')).toBeEnabled()

    await bold.click()
    await w.waitForTimeout(400)

    await w.keyboard.press('Alt+Enter')
    await expect(w.locator('[data-testid="object-props-dialog"]')).toBeVisible({ timeout: 10_000 })
    await w.locator('[data-testid="object-props-tab-font"]').click()
    await expect(w.locator('[data-testid="barcode-font-style"]')).toHaveValue('bold')
    await w.locator('[data-testid="object-props-ok"]').click()
    await w.waitForTimeout(300)

    // 属性框关闭后重新点选条码，确保格式栏仍作用于它。
    await w.locator('[data-tool="select"]').click()
    await w.locator('canvas').first().click({ position: { x: 220, y: 200 }, force: true })
    await w.waitForTimeout(300)
    await w.locator('[data-testid="format-bar"] button[title="居左"]').click()
    await w.waitForTimeout(400)

    await w.keyboard.press('Alt+Enter')
    await expect(w.locator('[data-testid="object-props-dialog"]')).toBeVisible({ timeout: 10_000 })
    await w.locator('[data-testid="object-props-tab-barcode"]').click()
    await expect(w.locator('[data-testid="barcode-human-align"]')).toHaveValue('left')
    // 对齐只改 humanAlign，条码原有的其它选项（位置）不能被覆盖。
    await expect(w.locator('[data-testid="barcode-human-position"]')).toHaveValue('below')
    await w.locator('[data-testid="object-props-ok"]').click()
    await w.waitForTimeout(300)

    // 人读文字也支持「撑满」。
    await w.locator('[data-tool="select"]').click()
    await w.locator('canvas').first().click({ position: { x: 220, y: 200 }, force: true })
    await w.waitForTimeout(300)
    await w.locator('[data-testid="format-bar"] button[title="撑满（两端对齐）"]').click()
    await w.waitForTimeout(400)
    await w.keyboard.press('Alt+Enter')
    await expect(w.locator('[data-testid="object-props-dialog"]')).toBeVisible({ timeout: 10_000 })
    await w.locator('[data-testid="object-props-tab-barcode"]').click()
    await expect(w.locator('[data-testid="barcode-human-align"]')).toHaveValue('justify')
    await w.locator('[data-testid="object-props-ok"]').click()
  } finally {
    await launched.close()
  }
})

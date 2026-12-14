import { test, expect, type Page } from '@playwright/test'
import { launchApp } from './fixtures/electron-app'

async function objectSize(page: Page): Promise<{ w: number; h: number }> {
  const row = page.locator('[data-testid="layer-object-row"]').first()
  return {
    w: Number(await row.getAttribute('data-object-w')),
    h: Number(await row.getAttribute('data-object-h'))
  }
}

async function openBarcodeProps(page: Page): Promise<void> {
  const row = page.locator('[data-testid="layer-object-row"]').first()
  if ((await row.getAttribute('data-selected')) !== 'true') await row.click()
  await page.keyboard.press('Alt+Enter')
  await expect(page.locator('[data-testid="object-props-dialog"]')).toBeVisible({ timeout: 10_000 })
  await page.locator('[data-testid="object-props-tab-barcode"]').click()
}

test('汉信码选择版本后，对象选择框按新模组数更新', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await w.locator('[data-testid="toolbar"] button[title="新建标签模版"]').click()
    await w.locator('[data-testid="new-label-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="new-label-select"]').click()
    await w.locator('[data-testid="toolbar"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-tool="barcode"]').click()
    const canvas = w.locator('canvas').first()
    for (let attempt = 0; attempt < 3; attempt++) {
      await canvas.click({ position: { x: 300, y: 240 }, force: true })
      await w.waitForTimeout(500)
      if (await w.locator('[data-active-fabric-transform]').count()) break
    }

    // 先切到汉信码并提交：默认「自动」= 23×23 模组，框应已收成实际码区。
    await openBarcodeProps(w)
    await w.locator('[data-testid="barcode-symbology"]').selectOption('hanxin')
    await w.locator('[data-testid="hanxin-version"]').waitFor({ state: 'visible', timeout: 10_000 })
    await w.locator('[data-testid="object-props-ok"]').click()
    await w.waitForTimeout(800)
    const auto = await objectSize(w)
    expect(auto.w).toBe(auto.h)
    expect(auto.w).toBeGreaterThan(0)

    // 版本 20 = 61×61 模组；X 不变时框宽应按 61/23 放大，而不是保持旧框。
    await openBarcodeProps(w)
    await w.locator('[data-testid="hanxin-version"]').selectOption('v20')
    await w.locator('[data-testid="object-props-ok"]').click()
    await w.waitForTimeout(800)
    const version20 = await objectSize(w)
    expect(version20.w).toBe(version20.h)
    expect(version20.w / auto.w).toBeCloseTo(61 / 23, 1)
    expect(version20.w).toBeGreaterThan(auto.w)
  } finally {
    await launched.close()
  }
})

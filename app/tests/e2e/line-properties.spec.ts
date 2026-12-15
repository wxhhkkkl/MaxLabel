import { test, expect, type Page } from '@playwright/test'
import { launchApp, setDocumentPortToDriver } from './fixtures/electron-app'

async function createLabel(page: Page): Promise<void> {
  await page.locator('[data-testid="toolbar"] button[title="新建标签模版"]').click()
  await page.locator('[data-testid="new-label-dialog"]').waitFor({ timeout: 10_000 })
  await page.locator('[data-testid="new-label-select"]').click()
  await expect(page.locator('[data-testid="toolbar"]')).toBeVisible({ timeout: 10_000 })
}

test('直线属性输入长度会更新画布，并可选择虚线线型', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await createLabel(w)
    await w.locator('[data-tool="line"]').click()
    await w.locator('canvas').first().click({ position: { x: 260, y: 260 }, force: true })
    await w.waitForTimeout(300)
    const row = w.locator('[data-testid="layer-object-row"]').first()
    await expect(row).toBeVisible({ timeout: 10_000 })
    expect(Number(await row.getAttribute('data-object-w'))).toBeCloseTo(30, 1)

    await w.keyboard.press('Alt+Enter')
    await w.locator('[data-testid="object-props-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="object-props-tab-shape"]').click()
    const length = w.locator('[data-testid="line-length"]')
    const dash = w.locator('[data-testid="line-dash"]')
    await expect(length).toHaveValue('30')
    await expect(dash).toHaveValue('solid')
    // 线型选择旁的示意图随选项更新。
    const preview = w.locator('[data-testid="line-dash-preview"] line')
    expect(await preview.getAttribute('stroke-dasharray')).toBeNull()
    await dash.selectOption('dash')
    expect(await preview.getAttribute('stroke-dasharray')).toBe('18 12')
    await dash.selectOption('dot')
    expect(await preview.getAttribute('stroke-dasharray')).toBe('3 9')
    await dash.selectOption('dash')
    await length.fill('60')
    await w.locator('[data-testid="object-props-ok"]').click()
    await w.waitForTimeout(600)

    // 模型宽度和画布选中框都跟随长度变化。
    expect(Number(await row.getAttribute('data-object-w'))).toBeCloseTo(60, 1)
    const raw = await w.locator('[data-active-fabric-transform]').first().getAttribute('data-active-fabric-transform')
    const transform = JSON.parse(raw ?? '{}') as { width?: number }
    expect(transform.width).toBeGreaterThan(500)

    // 重新打开属性页：长度与线型均已保留。
    await w.keyboard.press('Alt+Enter')
    await w.locator('[data-testid="object-props-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="object-props-tab-shape"]').click()
    await expect(w.locator('[data-testid="line-length"]')).toHaveValue('60')
    await expect(w.locator('[data-testid="line-dash"]')).toHaveValue('dash')
    await w.locator('[data-testid="object-props-ok"]').click()
  } finally {
    await launched.close()
  }
})

test('直线常规页去掉宽高/线宽/变色设置，对齐与颜色置灰', async () => {
  const launched = await launchApp({}, { seedInstalledPrinters: ['ls-001'] })
  const w = launched.window
  try {
    await createLabel(w)
    await setDocumentPortToDriver(w)
    await w.locator('[data-tool="line"]').click()
    await w.locator('canvas').first().click({ position: { x: 260, y: 260 }, force: true })
    await w.waitForTimeout(300)
    await w.keyboard.press('Alt+Enter')
    await w.locator('[data-testid="object-props-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="object-props-tab-general"]').click()

    await expect(w.locator('[data-testid="obj-general-extension"]')).toHaveCount(0)
    await expect(w.locator('[data-testid="object-props-dialog"]').getByText('线宽（mm）', { exact: true })).toHaveCount(0)
    await expect(w.locator('[data-testid="object-props-dialog"]').getByText('变色设置', { exact: true })).toHaveCount(0)
    await expect(w.locator('[data-testid="obj-align-h"]')).toBeDisabled()
    await expect(w.locator('[data-testid="obj-align-v"]')).toBeDisabled()
    await expect(w.locator('[data-testid="color-change-mode"]')).toBeDisabled()
    await expect(w.locator('[data-testid="obj-group-align"]')).toHaveCSS('opacity', '0.55')
    await expect(w.locator('[data-testid="obj-group-color"]')).toHaveCSS('opacity', '0.55')
  } finally {
    await launched.close()
  }
})

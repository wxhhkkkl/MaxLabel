import { test, expect, type Page } from '@playwright/test'
import { launchApp } from './fixtures/electron-app'

async function createLabel(page: Page): Promise<void> {
  await page.locator('[data-testid="toolbar"] button[title="新建标签模版"]').click()
  await page.locator('[data-testid="new-label-dialog"]').waitFor({ timeout: 10_000 })
  await page.locator('[data-testid="new-label-select"]').click()
  await expect(page.locator('[data-testid="toolbar"]')).toBeVisible({ timeout: 10_000 })
}

async function createText(page: Page): Promise<void> {
  await page.locator('[data-tool="text"]').click()
  await page.locator('canvas').first().click({ position: { x: 300, y: 300 }, force: true })
  await page.waitForTimeout(300)
}

async function openFontTab(page: Page): Promise<void> {
  await page.keyboard.press('Alt+Enter')
  await page.locator('[data-testid="object-props-dialog"]').waitFor({ timeout: 10_000 })
  await page.locator('[data-testid="object-props-tab-font"]').click()
}

async function commit(page: Page): Promise<void> {
  await page.locator('[data-testid="object-props-ok"]').click()
  await page.locator('[data-testid="object-props-dialog"]').waitFor({ state: 'hidden', timeout: 10_000 })
  await page.waitForTimeout(500)
}

async function canvasTextWidth(page: Page): Promise<number> {
  // 单行文本的画布框现在等于对象框宽度（对齐/字间距不再改变蓝框），
  // 文字实际宽度从调试快照的 textWidth（字形行宽 × 缩放）读取。
  const raw = await page.locator('[data-active-fabric-transform]').getAttribute('data-active-fabric-transform')
  const parsed = raw ? JSON.parse(raw) as { textWidth?: number } : {}
  if (parsed.textWidth !== undefined) return parsed.textWidth
  const selection = await page.locator('[data-active-fabric-selection]').getAttribute('data-active-fabric-selection')
  const boxes = selection ? JSON.parse(selection) as { boxes?: Array<{ width: number }> } : {}
  return boxes.boxes?.[0]?.width ?? 0
}

test('系统字体设置字间距后画布文字变宽', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await createLabel(w)
    await createText(w)
    const before = await canvasTextWidth(w)
    expect(before).toBeGreaterThan(0)

    await openFontTab(w)
    const spacing = w.locator('[data-testid="text-font-char-spacing"]')
    await expect(spacing).toBeEnabled()
    await spacing.fill('1')
    await commit(w)
    expect(await canvasTextWidth(w)).toBeGreaterThan(before + 20)
  } finally {
    await launched.close()
  }
})

test('打印机字体也可以设置字间距并作用到画布', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await createLabel(w)
    await createText(w)

    // 先切到打印机自建字体，字间距保持 0，记下宽度。
    await openFontTab(w)
    await w.locator('[data-testid="text-font-category"]').selectOption('printer')
    const family = w.locator('[data-testid="object-props-font-family"]')
    const options = await family.locator('option').evaluateAll((els) => els.map((e) => (e as HTMLOptionElement).value))
    const font = options.find((value) => /^Font[1-8]$/.test(value)) ?? options.find(Boolean)
    expect(font).toBeTruthy()
    await family.selectOption(font!)
    const spacing = w.locator('[data-testid="text-font-char-spacing"]')
    await expect(spacing).toBeEnabled()
    await spacing.fill('0')
    await commit(w)
    const before = await canvasTextWidth(w)
    expect(before).toBeGreaterThan(0)

    await openFontTab(w)
    await w.locator('[data-testid="text-font-char-spacing"]').fill('1')
    await commit(w)
    expect(await canvasTextWidth(w)).toBeGreaterThan(before + 20)
  } finally {
    await launched.close()
  }
})

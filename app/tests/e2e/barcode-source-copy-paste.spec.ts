import { test, expect, type Page } from '@playwright/test'
import { launchApp } from './fixtures/electron-app'

async function openBarcodeSourcePage(w: Page): Promise<void> {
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
  await w.keyboard.press('Alt+Enter')
  await w.locator('[data-testid="object-props-dialog"]').waitFor({ timeout: 10_000 })
  await w.locator('[data-testid="object-props-tab-datasource"]').click()
  await expect(w.locator('[data-testid="barcode-source-page"]')).toBeVisible()
  await expect(w.locator('[data-testid="source-entry-0"]')).toBeVisible()
}

test('条码数据源子串列表支持复制和粘贴', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await openBarcodeSourcePage(w)

    const copy = w.locator('[data-testid="source-substring-copy"]')
    const paste = w.locator('[data-testid="source-substring-paste"]')
    await expect(paste).toBeDisabled()

    // 复制主数据源并粘贴：新增第 1 个子串，内容一致且自动选中。
    await copy.click()
    await expect(paste).toBeEnabled()
    await paste.click()
    await expect(w.locator('[data-testid="source-entry-1"]')).toBeVisible()
    await expect(w.locator('[data-testid="source-entry-label-1"]')).toHaveText('1234567890')
    await expect(w.locator('[data-testid="source-entry-1"]')).toHaveAttribute('aria-selected', 'true')

    // 再复制刚粘贴的子串并粘贴：新增第 2 个子串。
    await copy.click()
    await paste.click()
    await expect(w.locator('[data-testid="source-entry-2"]')).toBeVisible()
    await expect(w.locator('[data-testid="source-entry-label-2"]')).toHaveText('1234567890')
    await expect(w.locator('[data-testid="source-entry-2"]')).toHaveAttribute('aria-selected', 'true')
  } finally {
    await launched.close()
  }
})

test('序列号数据源提供初始值输入', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await openBarcodeSourcePage(w)
    await w.locator('[data-testid="source-kind-select"]').selectOption('serial')
    const initialBox = w.locator('[data-testid="serial-initial-value"]')
    const initial = w.locator('[data-testid="serial-current"]')
    await expect(initialBox).toBeVisible()
    await expect(initial).toHaveValue('1')

    // 初始值单独放在「序列号设置」上方，而不是设置组内部。
    await expect(w.locator('[data-testid="serial-settings"] [data-testid="serial-current"]')).toHaveCount(0)
    const box = await initialBox.boundingBox()
    const settings = await w.locator('[data-testid="serial-settings"]').boundingBox()
    expect(box!.y).toBeLessThan(settings!.y)

    await initial.fill('1001')
    await expect(w.locator('[data-testid="source-entry-label-0"]')).toHaveText('1001')
    await expect(w.locator('[data-testid="source-example-serial"]')).toContainText('1001')

    // 前导 0 决定补零位数：001 的下一个是 002。
    await initial.fill('001')
    await expect(initial).toHaveValue('001')
    await expect(w.locator('[data-testid="source-entry-label-0"]')).toHaveText('001')
    await expect(w.locator('[data-testid="source-example-serial"]')).toContainText('001 → 002 → 003')
  } finally {
    await launched.close()
  }
})

test('条码数据源子串列表的第一个（主数据源）也可以下移', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await openBarcodeSourcePage(w)
    await w.locator('[data-testid="source-substring-add"]').click()
    await expect(w.locator('[data-testid="source-entry-1"]')).toBeVisible()

    await w.locator('[data-testid="source-entry-0"]').click()
    const down = w.locator('[data-testid="source-substring-down"]')
    await expect(down).toBeEnabled()
    await down.click()

    // 第一项现在是新增的空子串，原主数据源到第二项，并且新位置自动选中。
    await expect(w.locator('[data-testid="source-entry-label-0"]')).toHaveText('（空）')
    await expect(w.locator('[data-testid="source-entry-label-1"]')).toHaveText('1234567890')
    await expect(w.locator('[data-testid="source-entry-1"]')).toHaveAttribute('aria-selected', 'true')

    // 再上移回第一项，验证双向调整。
    await w.locator('[data-testid="source-substring-up"]').click()
    await expect(w.locator('[data-testid="source-entry-label-0"]')).toHaveText('1234567890')
    await expect(w.locator('[data-testid="source-entry-0"]')).toHaveAttribute('aria-selected', 'true')
  } finally {
    await launched.close()
  }
})

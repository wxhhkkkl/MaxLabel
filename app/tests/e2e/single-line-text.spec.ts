import { test, expect, type Page } from '@playwright/test'
import { launchApp } from './fixtures/electron-app'

async function createLabel(page: Page): Promise<void> {
  await page.locator('[data-testid="toolbar"] button[title="新建标签模版"]').click()
  await page.locator('[data-testid="new-label-dialog"]').waitFor({ timeout: 10_000 })
  await page.locator('[data-testid="new-label-select"]').click()
  await expect(page.locator('[data-testid="toolbar"]')).toBeVisible({ timeout: 10_000 })
}

async function openTextProps(page: Page): Promise<void> {
  await page.locator('[data-tool="text"]').click()
  await page.locator('canvas').first().click({ position: { x: 300, y: 280 }, force: true })
  await page.waitForTimeout(300)
  await page.keyboard.press('Alt+Enter')
  await page.locator('[data-testid="object-props-dialog"]').waitFor({ timeout: 10_000 })
}

test('单行文本的常量内容不能换行，切到多行后恢复', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await createLabel(w)
    await openTextProps(w)
    await w.locator('[data-testid="object-props-tab-datasource"]').click()
    const editor = w.locator('[data-testid="constant-source-value"]')
    await editor.fill('第一行\n第二行')
    await expect(editor).toHaveValue('第一行第二行')

    // 类型切到多行后允许换行。
    await w.locator('[data-testid="object-props-tab-text"]').click()
    await w.locator('[data-testid="text-type-multi"]').check()
    await w.locator('[data-testid="object-props-tab-datasource"]').click()
    await editor.fill('第一行\n第二行')
    // 多行文本的换行统一显示/保存为 <CR><LF> 记号（画布按正常换行渲染）。
    await expect(editor).toHaveValue('第一行<CR><LF>第二行')
    await w.locator('[data-testid="object-props-ok"]').click()
  } finally {
    await launched.close()
  }
})

import { expect, test, type Page } from '@playwright/test'
import { launchApp } from './fixtures/electron-app'

async function createLabel(page: Page): Promise<void> {
  await page.locator('[data-testid="toolbar"] button[title="新建标签模版"]').click()
  await page.locator('[data-testid="new-label-dialog"]').waitFor({ timeout: 10_000 })
  await page.locator('[data-testid="new-label-select"]').click()
  await expect(page.locator('[data-testid="toolbar"]')).toBeVisible({ timeout: 10_000 })
}

async function selectedIds(page: Page): Promise<string[]> {
  const raw = await page.locator('[data-active-fabric-selection]').first().getAttribute('data-active-fabric-selection')
  return raw ? ((JSON.parse(raw) as { ids?: string[] }).ids ?? []) : []
}

test('解除组合后保持选中原来的组合成员', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await createLabel(w)
    const canvas = w.locator('canvas').first()
    await w.locator('[data-tool="text"]').click()
    await canvas.click({ position: { x: 300, y: 280 }, force: true })
    await w.waitForTimeout(200)
    await w.locator('[data-tool="text"]').click()
    await canvas.click({ position: { x: 620, y: 380 }, force: true })
    await expect(w.locator('[data-testid="layer-object-row"]')).toHaveCount(2)

    await w.keyboard.press('Control+A')
    await expect.poll(async () => (await selectedIds(w)).length).toBe(2)
    const childIds = await selectedIds(w)
    expect(new Set(childIds).size).toBe(2)

    await w.keyboard.press('Control+G')
    await expect(w.locator('[data-testid="status-bar"]')).toHaveAttribute('title', /已组合 2 个对象/)
    await expect.poll(async () => (await selectedIds(w)).length).toBe(1)
    const [groupId] = await selectedIds(w)
    expect(childIds).not.toContain(groupId)

    await w.keyboard.press('Control+U')
    await expect(w.locator('[data-testid="status-bar"]')).toHaveAttribute('title', /已取消组合/)

    // 原组合的子对象一个都不少地被重新选中，而不是掉选或只剩单个。
    await expect.poll(async () => (await selectedIds(w)).length).toBe(2)
    const after = await selectedIds(w)
    expect(new Set(after)).toEqual(new Set(childIds))
    expect(after).not.toContain(groupId)
  } finally {
    await launched.close()
  }
})

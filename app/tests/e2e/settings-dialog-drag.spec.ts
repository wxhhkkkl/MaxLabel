import { test, expect, type Locator, type Page } from '@playwright/test'
import { launchApp } from './fixtures/electron-app'

async function createLabel(page: Page): Promise<void> {
  await page.locator('[data-testid="toolbar"] button[title="新建标签模版"]').click()
  await page.locator('[data-testid="new-label-dialog"]').waitFor({ timeout: 10_000 })
  await page.locator('[data-testid="new-label-select"]').click()
  await expect(page.locator('[data-testid="toolbar"]')).toBeVisible({ timeout: 10_000 })
}

async function dragBy(page: Page, handle: Locator, dx: number, dy: number): Promise<void> {
  const box = await handle.boundingBox()
  if (!box) throw new Error('拖动把手不可见')
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 + dx, box.y + box.height / 2 + dy, { steps: 10 })
  await page.mouse.up()
  await page.waitForTimeout(250)
}

/** 设置类窗口（系统设置）应可以按住标题栏拖动。 */
test('系统设置窗口可以拖动', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await w.getByText('选项(O)', { exact: true }).click()
    await w.getByText('系统选项(C)...', { exact: true }).click()
    const dialog = w.locator('[data-testid="options-dialog"]')
    await expect(dialog).toBeVisible({ timeout: 10_000 })

    const before = await dialog.boundingBox()
    expect(before).not.toBeNull()
    await dragBy(w, dialog.getByText('系统设置', { exact: true }), 90, 50)

    const after = await dialog.boundingBox()
    expect(after).not.toBeNull()
    expect(after!.x - before!.x).toBeGreaterThan(60)
    expect(after!.y - before!.y).toBeGreaterThan(30)
  } finally {
    await launched.close()
  }
})

/** 共享 Modal 渲染的设置窗口（对象属性）同样可以拖动。 */
test('对象属性窗口可以拖动', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await createLabel(w)
    await w.locator('[data-tool="text"]').click()
    await w.locator('canvas').first().click({ position: { x: 260, y: 240 }, force: true })
    await w.waitForTimeout(300)
    await w.keyboard.press('Alt+Enter')
    const dialog = w.locator('[data-testid="object-props-dialog"]')
    await expect(dialog).toBeVisible({ timeout: 10_000 })

    const before = await dialog.boundingBox()
    expect(before).not.toBeNull()
    await dragBy(w, dialog.locator('[data-testid="modal-title"]'), 90, 50)

    const after = await dialog.boundingBox()
    expect(after).not.toBeNull()
    expect(after!.x - before!.x).toBeGreaterThan(60)
    expect(after!.y - before!.y).toBeGreaterThan(30)
  } finally {
    await launched.close()
  }
})

import { test, expect, type Page } from '@playwright/test'
import { launchApp } from './fixtures/electron-app'

/** 显示对象信息浮窗：左上角小字显示对象的「附加说明」。 */

async function createLabel(page: Page): Promise<void> {
  await page.locator('[data-testid="toolbar"] button[title="新建标签模版"]').click()
  await page.locator('[data-testid="new-label-dialog"]').waitFor({ timeout: 10_000 })
  await page.locator('[data-testid="new-label-select"]').click()
  await expect(page.locator('[data-testid="toolbar"]')).toBeVisible({ timeout: 10_000 })
}

test('对象附加说明显示在对象左上角，选中时不显示', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await createLabel(w)
    const canvas = w.locator('canvas').first()
    await w.locator('[data-tool="text"]').click()
    await canvas.click({ position: { x: 300, y: 250 }, force: true })
    await w.keyboard.press('Alt+Enter')
    await w.locator('[data-testid="object-props-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="object-props-tab-general"]').click()
    await w.locator('[data-testid="obj-note"]').fill('L3/2')
    await w.locator('[data-testid="object-props-ok"]').click()

    // 选中状态下不显示说明（避免挡住所选框）。
    await expect(w.locator('[data-object-notes]')).toHaveCount(0)
    const raw = await w.locator('[data-active-fabric-selection]').first().getAttribute('data-active-fabric-selection')
    const snapshot = JSON.parse(raw ?? '{}') as { zoom: number; boxes: Array<{ id: string; left: number; top: number; width: number; height: number }> }
    const target = snapshot.boxes[0]

    // 取消选中 → 说明显示在对象左上角。
    await canvas.click({ position: { x: 40, y: 40 }, force: true })
    await expect(w.locator('[data-active-fabric-selection]')).toHaveCount(0)
    const notesRaw = await w.locator('[data-object-notes]').first().getAttribute('data-object-notes')
    const notes = JSON.parse(notesRaw ?? '[]') as Array<{ id: string; left: number; top: number; text: string }>
    expect(notes).toHaveLength(1)
    expect(notes[0]).toMatchObject({ id: target.id, text: 'L3/2' })
    expect(Math.abs(notes[0].left - target.left)).toBeLessThan(1)
    expect(Math.abs(notes[0].top - target.top)).toBeLessThan(1)

    // 重新选中后再次隐藏。
    const box = await canvas.boundingBox()
    if (!box) throw new Error('canvas has no bounding box')
    await w.mouse.click(
      box.x + (target.left + target.width / 2) * snapshot.zoom,
      box.y + (target.top + target.height / 2) * snapshot.zoom
    )
    await expect.poll(async () => (await w.locator('[data-object-notes]').count())).toBe(0)
  } finally {
    await launched.close()
  }
})

test('对象信息浮窗显示附加说明；排列/查看菜单带图标', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await createLabel(w)
    await w.locator('[data-tool="text"]').click()
    await w.locator('canvas').first().click({ position: { x: 300, y: 250 }, force: true })
    await w.keyboard.press('Alt+Enter')
    await w.locator('[data-testid="object-props-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="object-props-tab-general"]').click()
    await w.locator('[data-testid="obj-note"]').fill('L3/2')
    await w.locator('[data-testid="object-props-ok"]').click()

    await w.locator('[data-menu-title="查看(V)"]').click()
    // 适应高度等菜单项带上工具栏图标
    await expect(w.locator('[data-menu-item="适应高度"] svg')).toHaveCount(1)
    await w.locator('[data-menu-item="显示对象信息(R)"]').click()
    await expect(w.locator('[data-testid="object-info-note"]')).toHaveText('L3/2')

    await w.locator('[data-menu-title="排列(A)"]').click()
    await expect(w.locator('[data-menu-item="组合(G)"] svg')).toHaveCount(1)
    await expect(w.locator('[data-menu-item="前移"] svg')).toHaveCount(1)
    await expect(w.locator('[data-menu-item="移到最后"] svg')).toHaveCount(1)
  } finally {
    await launched.close()
  }
})

import { test, expect, type Page } from '@playwright/test'
import { launchApp } from './fixtures/electron-app'

async function createLabel(page: Page): Promise<void> {
  await page.locator('[data-testid="toolbar"] button[title="新建标签模版"]').click()
  await page.locator('[data-testid="new-label-dialog"]').waitFor({ timeout: 10_000 })
  await page.locator('[data-testid="new-label-spec-mode"]').selectOption('custom')
  await page.locator('[data-testid="new-label-param-width"]').fill('100')
  await page.locator('[data-testid="new-label-param-height"]').fill('70')
  await page.locator('[data-testid="new-label-select"]').click()
  await expect(page.locator('[data-testid="toolbar"]')).toBeVisible({ timeout: 10_000 })
}

type Snapshot = { ids: string[]; zoom: number; boxes: Array<{ id: string; left: number; top: number; width: number; height: number }> }

async function snapshot(page: Page): Promise<Snapshot> {
  const raw = await page.evaluate(() =>
    document.querySelector('[data-active-fabric-selection]')?.getAttribute('data-active-fabric-selection') ?? null
  )
  return raw ? (JSON.parse(raw) as Snapshot) : { ids: [], zoom: 1, boxes: [] }
}

/** 「不打印输出」只影响打印，不影响编辑：对象仍能选中、移动，也不再半透明置灰。 */
test('不打印输出的对象在编辑器里仍可选中和移动', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await createLabel(w)
    const canvas = w.locator('canvas').first()
    await w.locator('[data-tool="text"]').click()
    await canvas.click({ position: { x: 300, y: 280 }, force: true })
    await w.waitForTimeout(200)

    await w.keyboard.press('Alt+Enter')
    const props = w.locator('[data-testid="object-props-dialog"]')
    await expect(props).toBeVisible({ timeout: 10_000 })
    await w.locator('[data-testid="object-props-tab-general"]').click()
    await props.locator('input[data-access-suffix="(N)"]').check()
    await w.locator('[data-testid="object-props-ok"]').click()
    await expect(props).toHaveCount(0, { timeout: 10_000 })

    // 关掉属性页后对象仍选中；先记下位置，再清空选中后点它：非打印对象仍然可以被选中。
    const before = await snapshot(w)
    const target = before.boxes[0]
    if (!target) throw new Error('missing object box')
    const box = await canvas.boundingBox()
    if (!box) throw new Error('canvas has no bounding box')
    const center = { x: box.x + (target.left + target.width / 2) * before.zoom, y: box.y + (target.top + target.height / 2) * before.zoom }
    await canvas.click({ position: { x: 40, y: 40 }, force: true })
    await expect.poll(async () => (await snapshot(w)).ids.length).toBe(0)
    await w.mouse.click(center.x, center.y)
    await expect.poll(async () => (await snapshot(w)).ids.length).toBe(1)
    expect((await snapshot(w)).ids[0]).toBe(target.id)

    // 仍可移动：位置锁定/事件关闭会让方向键也失效，这里同时覆盖拖动前的基础条件。
    await w.keyboard.press('ArrowRight')
    await w.keyboard.press('ArrowDown')
    await expect.poll(async () => (await snapshot(w)).boxes[0]?.left ?? 0).toBeGreaterThan(target.left + 1)
    await expect.poll(async () => (await snapshot(w)).boxes[0]?.top ?? 0).toBeGreaterThan(target.top + 1)
  } finally {
    await launched.close()
  }
})

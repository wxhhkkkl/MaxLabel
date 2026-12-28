import { expect, test, type Page } from '@playwright/test'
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
  const raw = await page.locator('[data-active-fabric-selection]').first().getAttribute('data-active-fabric-selection')
  return JSON.parse(raw ?? '{}') as Snapshot
}

/**
 * LabelShop 帮助（label_object_page_general.html）：
 * 锁定的对象仍可组合；组合后对象失去位置锁定、可以移动；组合后的整体可以再锁定。
 */
test('锁定的对象可以组合，组合后可移动，并可整体再锁定', async () => {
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

    // 多选后点一下第一个对象，收敛为单选，然后锁定它。
    await w.keyboard.press('Control+A')
    await expect.poll(async () => (await snapshot(w)).ids.length).toBe(2)
    const before = await snapshot(w)
    const target = before.boxes[0]
    const box = (await canvas.boundingBox())!
    await w.mouse.click(box.x + (target.left + target.width / 2) * before.zoom, box.y + (target.top + target.height / 2) * before.zoom)
    await expect.poll(async () => (await snapshot(w)).ids.length).toBe(1)
    await w.keyboard.press('Control+L')
    await expect(w.locator('[data-testid="status-bar"]')).toHaveAttribute('title', /已切换位置锁定/)

    // 锁定对象仍能参与组合。
    await w.keyboard.press('Control+A')
    await w.keyboard.press('Control+G')
    await expect(w.locator('[data-testid="status-bar"]')).toHaveAttribute('title', /已组合 2 个对象/)

    // 组合后成员失去位置锁定，整体可以移动。
    await w.keyboard.press('ArrowRight')
    await expect.poll(async () => (await snapshot(w)).boxes[0]?.left ?? 0).toBeGreaterThan(target.left + 1)

    // 组合后的整体可以一起锁定，锁定后不能再移动。
    await w.keyboard.press('Control+L')
    await w.keyboard.press('ArrowRight')
    const lockedLeft = (await snapshot(w)).boxes[0]?.left ?? 0
    await w.keyboard.press('ArrowRight')
    await w.waitForTimeout(200)
    expect(Math.abs(((await snapshot(w)).boxes[0]?.left ?? 0) - lockedLeft)).toBeLessThan(0.5)
  } finally {
    await launched.close()
  }
})

test('第三行工具栏末尾的锁定按钮：锁定后元素不能鼠标拖动，右上角显示锁标记，解锁后标记消失', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await createLabel(w)
    const canvas = w.locator('canvas').first()
    await w.locator('[data-tool="text"]').click()
    await canvas.click({ position: { x: 300, y: 280 }, force: true })
    const objectRow = w.locator('[data-testid="layer-object-row"]').first()
    await expect(objectRow).toBeVisible({ timeout: 10_000 })

    const lockButton = w.locator('[data-testid="formatbar-lock"]')
    await expect(lockButton).toBeVisible()
    // 按钮位于第三行工具栏（格式栏）的最末尾。
    await expect(w.locator('[data-testid="format-bar"]').locator('button').last()).toHaveAttribute('data-testid', 'formatbar-lock')
    await expect(lockButton).toHaveAttribute('data-locked', 'false')
    await lockButton.click()
    await expect(w.locator('[data-testid="status-bar"]')).toHaveAttribute('title', /已切换位置锁定/)
    await expect(lockButton).toHaveAttribute('data-locked', 'true')
    // 只保留图标：按钮内没有“位置锁定/解除锁定”文字，状态通过开锁图标高亮与 title 表达。
    await expect(lockButton).toHaveText('')
    await expect(lockButton).toHaveAttribute('title', /解除锁定/)
    await expect(lockButton).toHaveAttribute('data-icon', 'unlock')

    // 锁标记出现在元素右上角。
    const locked = await snapshot(w)
    const lockId = locked.ids[0]
    const target = locked.boxes[0]
    const locks = JSON.parse((await w.locator('[data-object-locks]').getAttribute('data-object-locks')) ?? '[]') as Array<{ id: string; left: number; top: number }>
    expect(locks).toHaveLength(1)
    expect(locks[0].id).toBe(lockId)
    expect(locks[0].left).toBeCloseTo(target.left + target.width, 1)
    expect(locks[0].top).toBeCloseTo(target.top, 1)

    // 取消选中后锁标记隐藏；锁定元素仍可点击选中，选中后锁标记重新出现。
    await canvas.click({ position: { x: 620, y: 120 }, force: true })
    await expect(w.locator('[data-object-locks]')).toHaveCount(0)
    const box = (await canvas.boundingBox())!
    const startX = box.x + (target.left + target.width / 2) * locked.zoom
    const startY = box.y + (target.top + target.height / 2) * locked.zoom
    await w.mouse.click(startX, startY)
    await expect.poll(async () => (await snapshot(w)).ids[0]).toBe(lockId)
    await expect(w.locator('[data-object-locks]')).toHaveCount(1)
    await expect(lockButton).toHaveAttribute('data-locked', 'true')
    // 点击锁定元素选中后，工具栏锁按钮显示开锁图标。
    await expect(lockButton).toHaveAttribute('data-icon', 'unlock')

    // 鼠标拖动锁定元素：模型位置不变。
    const xBefore = Number(await objectRow.getAttribute('data-object-x'))
    const yBefore = Number(await objectRow.getAttribute('data-object-y'))
    await w.mouse.move(startX, startY)
    await w.mouse.down()
    await w.mouse.move(startX + 80, startY + 50, { steps: 5 })
    await w.mouse.up()
    await w.waitForTimeout(200)
    expect(Number(await objectRow.getAttribute('data-object-x'))).toBeCloseTo(xBefore, 2)
    expect(Number(await objectRow.getAttribute('data-object-y'))).toBeCloseTo(yBefore, 2)

    // 拖动后锁定对象仍在选中态，可用菜单栏按钮解锁，锁标记随之消失。
    await expect(lockButton).toHaveAttribute('data-locked', 'true')
    await lockButton.click()
    await expect(w.locator('[data-testid="status-bar"]')).toHaveAttribute('title', /已切换位置锁定/)
    await expect(lockButton).toHaveAttribute('data-locked', 'false')
    await expect(lockButton).toHaveAttribute('data-icon', 'lock')
    await expect(w.locator('[data-object-locks]')).toHaveCount(0)
  } finally {
    await launched.close()
  }
})

test('位置锁定后右键菜单显示「解除锁定」，解除后恢复「位置锁定」', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await createLabel(w)
    const canvas = w.locator('canvas').first()
    await w.locator('[data-tool="text"]').click()
    await canvas.click({ position: { x: 340, y: 300 }, force: true })
    await w.keyboard.press('Control+L')
    await expect(w.locator('[data-testid="status-bar"]')).toHaveAttribute('title', /已切换位置锁定/)

    const selected = await snapshot(w)
    const target = selected.boxes[0]
    const box = (await canvas.boundingBox())!
    const rightClick = () => w.mouse.click(
      box.x + (target.left + target.width / 2) * selected.zoom,
      box.y + (target.top + target.height / 2) * selected.zoom,
      { button: 'right' }
    )

    await rightClick()
    await expect(w.locator('[data-menu-item="解除锁定"]')).toBeVisible()
    await expect(w.locator('[data-menu-item="位置锁定"]')).toHaveCount(0)
    await w.locator('[data-menu-item="解除锁定"]').click()

    await rightClick()
    await expect(w.locator('[data-menu-item="位置锁定"]')).toBeVisible()
    await expect(w.locator('[data-menu-item="解除锁定"]')).toHaveCount(0)
  } finally {
    await launched.close()
  }
})

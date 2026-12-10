import { test, expect, type Locator, type Page } from '@playwright/test'
import { launchApp } from './fixtures/electron-app'

async function createLabel(page: Page): Promise<void> {
  await page.locator('[data-testid="toolbar"] button[title="新建标签模版"]').click()
  await page.locator('[data-testid="new-label-dialog"]').waitFor({ timeout: 10_000 })
  await page.locator('[data-testid="new-label-select"]').click()
  await expect(page.locator('[data-testid="toolbar"]')).toBeVisible({ timeout: 10_000 })
}

/** 当前画布选中对象的 id（多选时是全部成员）。 */
async function selectedIds(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const raw = document.querySelector('[data-active-fabric-selection]')?.getAttribute('data-active-fabric-selection')
    if (!raw) return []
    try { return (JSON.parse(raw) as { ids?: string[] }).ids ?? [] } catch { return [] }
  })
}

/** 放两个文本对象：左 (260,260)、右 (460,260)。返回 canvas locator。 */
async function createTwoTexts(page: Page): Promise<Locator> {
  const canvas = page.locator('canvas').first()
  await page.locator('[data-tool="text"]').click()
  await canvas.click({ position: { x: 260, y: 260 }, force: true })
  await page.locator('[data-tool="text"]').click()
  await canvas.click({ position: { x: 460, y: 260 }, force: true })
  await page.waitForTimeout(300)
  return canvas
}

/** 015 现场反馈：画布上 Ctrl+拖动对象应该复制出一个副本。 */
test('ctrl-drag on the canvas duplicates the object', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await createLabel(w)
    // 放一个文本对象（创建后工具自动回到选择工具，且新对象处于选中态）。
    await w.locator('[data-tool="text"]').click()
    const canvas = w.locator('canvas').first()
    await canvas.click({ position: { x: 300, y: 300 }, force: true })

    const box = await canvas.boundingBox()
    if (!box) throw new Error('canvas has no bounding box')
    await w.mouse.move(box.x + 320, box.y + 320)
    await w.keyboard.down('Control')
    await w.mouse.down()
    await w.mouse.move(box.x + 420, box.y + 420, { steps: 12 })

    // 拖动过程中原位要留着影子：观感上「拖走的是副本，原件没动」。
    await expect(w.locator('[data-ctrl-ghosts="1"]')).toHaveCount(1)

    await w.mouse.up()
    await w.keyboard.up('Control')

    // 松手后影子撤掉，副本由文档层落到同一坐标。
    await expect(w.locator('[data-ctrl-ghosts]')).toHaveCount(0)
    await expect(w.locator('[data-testid="status-bar"]')).toHaveAttribute('title', /已复制/)

    // 副本确实进了文档：全选复制时应该数到 2 个对象。
    // 副本由 reconcile 异步补进画布，等它到位再全选，避免和重绘抢时序。
    await expect(w.locator('[data-rendered-object-types]').first()).toHaveAttribute('data-rendered-object-types', /,/)
    await w.keyboard.press('Control+A')
    await w.keyboard.press('Control+C')
    await expect(w.locator('[data-testid="status-bar"]')).toHaveAttribute('title', /已复制 2 个对象/)
  } finally {
    await launched.close()
  }
})

/** 不按 Ctrl 时仍然是普通拖动：整张标签上只会有一个对象。 */
test('plain drag does not duplicate', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await createLabel(w)
    await w.locator('[data-tool="text"]').click()
    const canvas = w.locator('canvas').first()
    await canvas.click({ position: { x: 300, y: 300 }, force: true })

    const box = await canvas.boundingBox()
    if (!box) throw new Error('canvas has no bounding box')
    await w.mouse.move(box.x + 320, box.y + 320)
    await w.mouse.down()
    await w.mouse.move(box.x + 420, box.y + 420, { steps: 12 })
    // 不按 Ctrl 时不该出现影子。
    await expect(w.locator('[data-ctrl-ghosts]')).toHaveCount(0)
    await w.mouse.up()

    await w.keyboard.press('Control+A')
    await w.keyboard.press('Control+C')
    await expect(w.locator('[data-testid="status-bar"]')).toHaveAttribute('title', /已复制对象/)
  } finally {
    await launched.close()
  }
})

/**
 * 条码是自定义的 SvgFragmentObject。fabric 默认的 clone 走 classRegistry 认不出它，
 * 会退化成「什么都不画」的普通对象——影子和副本都会看不见。
 */
test('ctrl-drag duplicates a barcode (custom vector object)', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await createLabel(w)
    await w.locator('[data-tool="barcode"]').click()
    const canvas = w.locator('canvas').first()
    await canvas.click({ position: { x: 420, y: 320 }, force: true })
    await w.waitForTimeout(500)

    const transform = JSON.parse(
      (await w.locator('[data-active-fabric-transform]').first().getAttribute('data-active-fabric-transform')) ?? '{}'
    )
    const box = await canvas.boundingBox()
    if (!box) throw new Error('canvas has no bounding box')
    const zoom = transform.zoom ?? 1
    const startX = box.x + (transform.left + (transform.width * (transform.scaleX ?? 1)) / 2) * zoom
    const startY = box.y + transform.top * zoom

    await w.mouse.move(startX, startY)
    await w.keyboard.down('Control')
    await w.mouse.down()
    await w.mouse.move(startX + 320, startY + 150, { steps: 14 })

    await expect(w.locator('[data-ctrl-ghosts="1"]')).toHaveCount(1)

    // 影子必须真的画出来：原件已经被拖走，原位上还能读到黑色竖条才算数。
    const originRect = {
      x: Math.round(transform.left * zoom),
      y: Math.round((transform.top - (transform.height * (transform.scaleY ?? 1)) / 2) * zoom),
      w: Math.round(transform.width * (transform.scaleX ?? 1) * zoom),
      h: Math.round(transform.height * (transform.scaleY ?? 1) * zoom)
    }
    const darkAtOrigin = await w.evaluate((r) => {
      const el = document.querySelector('.lower-canvas') as HTMLCanvasElement | null
      const ctx = el?.getContext('2d')
      if (!el || !ctx) return -1
      const { data } = ctx.getImageData(r.x, r.y, r.w, r.h)
      let count = 0
      for (let i = 0; i < data.length; i += 4) {
        if (data[i] < 100 && data[i + 1] < 100 && data[i + 2] < 100) count += 1
      }
      return count
    }, originRect)
    expect(darkAtOrigin).toBeGreaterThan(100)

    await w.mouse.up()
    await w.keyboard.up('Control')

    await expect(w.locator('[data-testid="status-bar"]')).toHaveAttribute('title', /已复制/)
    // 副本由 reconcile 异步补进画布，等它到位再全选，避免和重绘抢时序。
    await expect(w.locator('[data-rendered-object-types]').first()).toHaveAttribute('data-rendered-object-types', /,/)
    await w.keyboard.press('Control+A')
    await w.keyboard.press('Control+C')
    await expect(w.locator('[data-testid="status-bar"]')).toHaveAttribute('title', /已复制 2 个对象/)
  } finally {
    await launched.close()
  }
})

/** Ctrl 多选后拖动：整组一起复制，而不是只复制被按住的那个。 */
test('ctrl-drag duplicates a multi-selection', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await createLabel(w)
    const canvas = await createTwoTexts(w)

    // 选第一个，再 Ctrl+点第二个 → 多选两个。
    await canvas.click({ position: { x: 280, y: 280 }, force: true })
    await w.keyboard.down('Control')
    await canvas.click({ position: { x: 480, y: 280 }, force: true })
    await w.keyboard.up('Control')
    await expect.poll(() => selectedIds(w)).toHaveLength(2)

    const box = await canvas.boundingBox()
    if (!box) throw new Error('canvas has no bounding box')
    await w.mouse.move(box.x + 280, box.y + 280)
    await w.keyboard.down('Control')
    await w.mouse.down()
    await w.mouse.move(box.x + 400, box.y + 360, { steps: 12 })
    // 整组两个对象都留下影子。
    await expect(w.locator('[data-ctrl-ghosts="2"]')).toHaveCount(1)
    await w.mouse.up()
    await w.keyboard.up('Control')

    await expect(w.locator('[data-testid="status-bar"]')).toHaveAttribute('title', /已复制/)
    await w.keyboard.press('Control+A')
    await w.keyboard.press('Control+C')
    await expect(w.locator('[data-testid="status-bar"]')).toHaveAttribute('title', /已复制 4 个对象/)
  } finally {
    await launched.close()
  }
})

/** Ctrl 拖动未选中对象：先加入多选，再把整组一起复制。 */
test('ctrl-drag starting on an unselected object selects it and duplicates the group', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await createLabel(w)
    const canvas = await createTwoTexts(w)

    // 只选第一个。
    await canvas.click({ position: { x: 280, y: 280 }, force: true })
    await expect.poll(() => selectedIds(w)).toHaveLength(1)

    const box = await canvas.boundingBox()
    if (!box) throw new Error('canvas has no bounding box')
    // 从第二个（未选中）开始 Ctrl+拖动：应当先并入多选，再整组复制。
    await w.mouse.move(box.x + 480, box.y + 280)
    await w.keyboard.down('Control')
    await w.mouse.down()
    await w.mouse.move(box.x + 600, box.y + 360, { steps: 12 })
    await expect(w.locator('[data-ctrl-ghosts="2"]')).toHaveCount(1)
    await w.mouse.up()
    await w.keyboard.up('Control')

    await expect(w.locator('[data-testid="status-bar"]')).toHaveAttribute('title', /已复制/)
    await w.keyboard.press('Control+A')
    await w.keyboard.press('Control+C')
    await expect(w.locator('[data-testid="status-bar"]')).toHaveAttribute('title', /已复制 4 个对象/)
  } finally {
    await launched.close()
  }
})

/** Ctrl+单击多选成员（不拖动）仍然取消该成员的选中。 */
test('ctrl-click a selected member without dragging removes it from the selection', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await createLabel(w)
    const canvas = await createTwoTexts(w)
    await canvas.click({ position: { x: 280, y: 280 }, force: true })
    await w.keyboard.down('Control')
    await canvas.click({ position: { x: 480, y: 280 }, force: true })
    await w.keyboard.up('Control')
    await expect.poll(() => selectedIds(w)).toHaveLength(2)

    await w.keyboard.down('Control')
    await canvas.click({ position: { x: 480, y: 280 }, force: true })
    await w.keyboard.up('Control')
    await expect.poll(() => selectedIds(w)).toHaveLength(1)
  } finally {
    await launched.close()
  }
})

/** Ctrl+单击未选中对象只做多选，不应在左上角闪出一个位置错误的影子。 */
test('ctrl multi-select creates no ghosts; ghosts appear at the object positions only while dragging', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await createLabel(w)
    const canvas = await createTwoTexts(w)
    await canvas.click({ position: { x: 280, y: 280 }, force: true })
    await expect.poll(() => selectedIds(w)).toHaveLength(1)

    const box = await canvas.boundingBox()
    if (!box) throw new Error('canvas has no bounding box')

    // Ctrl+单击未选中对象（不拖动）：只做多选，不应产生任何影子/副本。
    await w.mouse.move(box.x + 480, box.y + 280)
    await w.keyboard.down('Control')
    await w.mouse.down()
    await w.waitForTimeout(250)
    await expect(w.locator('[data-ctrl-ghosts]')).toHaveCount(0)
    await w.mouse.up()
    await w.keyboard.up('Control')
    await expect.poll(() => selectedIds(w)).toHaveLength(2)

    const selection = JSON.parse(
      (await w.locator('[data-active-fabric-selection]').getAttribute('data-active-fabric-selection')) ?? '{}'
    ) as { boxes?: Array<{ left: number; top: number }> }

    // 真正 Ctrl+拖动后影子才出现，且落在两个对象原来的位置附近，不在左上角。
    await w.mouse.move(box.x + 480, box.y + 280)
    await w.keyboard.down('Control')
    await w.mouse.down()
    await w.mouse.move(box.x + 560, box.y + 340, { steps: 8 })
    await expect(w.locator('[data-ctrl-ghosts="2"]')).toHaveCount(1)
    const ghostBoxes = JSON.parse(
      (await w.locator('[data-ctrl-ghost-boxes]').getAttribute('data-ctrl-ghost-boxes')) ?? '[]'
    ) as Array<{ left: number; top: number }>
    expect(ghostBoxes).toHaveLength(2)
    for (const ghost of ghostBoxes) {
      const near = (selection.boxes ?? []).some((selected) => Math.abs(selected.left - ghost.left) <= 6 && Math.abs(selected.top - ghost.top) <= 6)
      expect(near).toBe(true)
    }
    await w.mouse.up()
    await w.keyboard.up('Control')
    await expect(w.locator('[data-ctrl-ghosts]')).toHaveCount(0)
  } finally {
    await launched.close()
  }
})

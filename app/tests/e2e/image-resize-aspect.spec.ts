import { test, expect, type Locator, type Page } from '@playwright/test'
import { launchApp } from './fixtures/electron-app'

const PX_PER_MM = 10

interface Transform { left: number; top: number; width: number; height: number; scaleX: number; scaleY: number; zoom?: number; originX?: string; originY?: string }

async function setNumber(locator: Locator, value: string): Promise<void> {
  await locator.click()
  await locator.press('Control+A')
  await locator.press('Backspace')
  await locator.pressSequentially(value, { delay: 5 })
}

/** 画布上图片的实际显示尺寸（毫米）：fabric 宽度 × 缩放 / 每毫米像素。 */
async function renderedMm(w: Page): Promise<{ width: number; height: number }> {
  const t = await readTransform(w)
  return {
    width: (t.width * (t.scaleX ?? 1)) / PX_PER_MM,
    height: (t.height * (t.scaleY ?? 1)) / PX_PER_MM
  }
}

async function readTransform(w: Page): Promise<Transform> {
  const locator = w.locator('[data-active-fabric-transform]').first()
  await locator.waitFor({ state: 'attached', timeout: 10_000 })
  return JSON.parse((await locator.getAttribute('data-active-fabric-transform')) ?? '{}')
}

function boxOf(t: Transform, canvasBox: { x: number; y: number }) {
  const z = t.zoom ?? 1
  const wpx = t.width * (t.scaleX ?? 1)
  const hpx = t.height * (t.scaleY ?? 1)
  const offX = t.originX === 'center' ? 0 : t.originX === 'right' ? -wpx / 2 : wpx / 2
  const offY = t.originY === 'center' || t.originY === 'middle' ? 0 : t.originY === 'bottom' ? -hpx / 2 : hpx / 2
  return { cx: canvasBox.x + (t.left + offX) * z, cy: canvasBox.y + (t.top + offY) * z, wpx: wpx * z, hpx: hpx * z }
}

/**
 * 现场反馈：勾选「保持长宽比」后拖动图片手柄，属性里的宽高仍各自变化、画面被拉伸。
 * 角手柄必须按当前显示比例等比缩放。
 */
test('图片保持长宽比时角手柄等比缩放', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await w.locator('[data-testid="toolbar"] button[title="新建标签模版"]').click()
    await w.locator('[data-testid="new-label-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="new-label-select"]').click()
    await expect(w.locator('[data-testid="toolbar"]')).toBeVisible({ timeout: 10_000 })

    await w.locator('[data-tool="image"]').click()
    const canvas = w.locator('canvas').first()
    for (let attempt = 0; attempt < 3; attempt++) {
      await canvas.click({ position: { x: 220, y: 200 }, force: true })
      await w.waitForTimeout(600)
      if (await w.locator('[data-active-fabric-transform]').count()) break
    }
    await w.waitForTimeout(400)

    const canvasBox = await canvas.boundingBox()
    if (!canvasBox) throw new Error('no canvas')
    const row = w.locator('[data-testid="layer-object-row"]').first()
    const beforeW = Number(await row.getAttribute('data-object-w'))
    const beforeH = Number(await row.getAttribute('data-object-h'))

    const before = await readTransform(w)
    const b0 = boxOf(before, canvasBox)
    // 右下角手柄横向拖远、纵向只拖一点：保持长宽比时两边应同步放大。
    await w.mouse.move(b0.cx + b0.wpx / 2, b0.cy + b0.hpx / 2)
    await w.mouse.down()
    await w.mouse.move(b0.cx + b0.wpx / 2 + 80, b0.cy + b0.hpx / 2 + 10, { steps: 10 })
    await w.mouse.up()
    await w.waitForTimeout(700)

    const afterW = Number(await row.getAttribute('data-object-w'))
    const afterH = Number(await row.getAttribute('data-object-h'))
    expect(afterW).toBeGreaterThan(beforeW + 1)
    expect(afterW / afterH).toBeCloseTo(beforeW / beforeH, 1)
  } finally {
    await launched.close()
  }
})

/**
 * 现场反馈：保持长宽比时在属性页手动改高度/宽度，另一个值要按比例跟随；
 * 点确定后画布上的图片尺寸也要真的变化（适合边框与比例缩放两种方式）。
 */
test('图片保持长宽比时属性页改宽高联动并更新画布尺寸', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await w.locator('[data-testid="toolbar"] button[title="新建标签模版"]').click()
    await w.locator('[data-testid="new-label-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="new-label-select"]').click()
    await expect(w.locator('[data-testid="toolbar"]')).toBeVisible({ timeout: 10_000 })

    await w.locator('[data-tool="image"]').click()
    const canvas = w.locator('canvas').first()
    for (let attempt = 0; attempt < 3; attempt++) {
      await canvas.click({ position: { x: 220, y: 200 }, force: true })
      await w.waitForTimeout(600)
      if (await w.locator('[data-active-fabric-transform]').count()) break
    }
    await w.waitForTimeout(400)

    await w.keyboard.press('Alt+Enter')
    await w.locator('[data-testid="object-props-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="object-props-tab-image"]').click()

    // 适合边框：改宽度 24mm，高度按 3:2 自动变成 16mm。
    await setNumber(w.locator('[data-testid="image-width-mm"]'), '24')
    await expect(w.locator('[data-testid="image-height-mm"]')).toHaveValue('16')
    await w.locator('[data-testid="object-props-ok"]').click()
    await w.waitForTimeout(600)

    const row = w.locator('[data-testid="layer-object-row"]').first()
    expect(Number(await row.getAttribute('data-object-w'))).toBeCloseTo(24, 1)
    expect(Number(await row.getAttribute('data-object-h'))).toBeCloseTo(16, 1)
    const fitSize = await renderedMm(w)
    expect(fitSize.width).toBeCloseTo(24, 0)
    expect(fitSize.height).toBeCloseTo(16, 0)

    // 比例缩放：百分比控件才驱动绘制尺寸，改宽度后画布同样要跟着变。
    await w.keyboard.press('Alt+Enter')
    await w.locator('[data-testid="object-props-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="object-props-tab-image"]').click()
    await w.locator('[data-testid="image-fit"]').selectOption('scale')
    await setNumber(w.locator('[data-testid="image-width-mm"]'), '20')
    await expect(w.locator('[data-testid="image-height-mm"]')).toHaveValue('13.33')
    await w.locator('[data-testid="object-props-ok"]').click()
    await w.waitForTimeout(600)

    expect(Number(await row.getAttribute('data-object-w'))).toBeCloseTo(20, 1)
    expect(Number(await row.getAttribute('data-object-h'))).toBeCloseTo(13.33, 1)
    const scaleSize = await renderedMm(w)
    expect(scaleSize.width).toBeCloseTo(20, 0)
    expect(scaleSize.height).toBeCloseTo(13.33, 0)
  } finally {
    await launched.close()
  }
})

test('图片缩放方式选择原始尺寸：还原原图宽高并禁止修改尺寸', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await w.locator('[data-testid="toolbar"] button[title="新建标签模版"]').click()
    await w.locator('[data-testid="new-label-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="new-label-select"]').click()
    await expect(w.locator('[data-testid="toolbar"]')).toBeVisible({ timeout: 10_000 })

    await w.locator('[data-tool="image"]').click()
    const canvas = w.locator('canvas').first()
    for (let attempt = 0; attempt < 3; attempt++) {
      await canvas.click({ position: { x: 220, y: 200 }, force: true })
      await w.waitForTimeout(600)
      if (await w.locator('[data-active-fabric-transform]').count()) break
    }
    await w.waitForTimeout(400)

    await w.keyboard.press('Alt+Enter')
    await w.locator('[data-testid="object-props-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="object-props-tab-image"]').click()
    await w.locator('[data-testid="image-fit"]').selectOption('original')

    // 默认占位图 120×80px → 96dpi 下 31.75×21.17mm。
    const widthMm = w.locator('[data-testid="image-width-mm"]')
    const heightMm = w.locator('[data-testid="image-height-mm"]')
    await expect(widthMm).toHaveValue('31.75')
    await expect(heightMm).toHaveValue('21.17')
    await expect(widthMm).toBeDisabled()
    await expect(heightMm).toBeDisabled()
    await expect(w.locator('[data-testid="image-width-percent"]')).toBeDisabled()
    await expect(w.locator('[data-testid="image-height-percent"]')).toBeDisabled()

    // 常规页的宽高输入同样锁定。
    await w.locator('[data-testid="object-props-tab-general"]').click()
    await expect(w.locator('[data-testid="obj-general-extension"] input').first()).toBeDisabled()
    await expect(w.locator('[data-testid="obj-general-extension"] input').nth(1)).toBeDisabled()
    await w.locator('[data-testid="object-props-ok"]').click()
    await w.waitForTimeout(600)

    const row = w.locator('[data-testid="layer-object-row"]').first()
    expect(Number(await row.getAttribute('data-object-w'))).toBeCloseTo(31.75, 1)
    expect(Number(await row.getAttribute('data-object-h'))).toBeCloseTo(21.17, 1)
    const rendered = await renderedMm(w)
    expect(rendered.width).toBeCloseTo(31.75, 1)
    expect(rendered.height).toBeCloseTo(21.17, 1)

    // 切回比例缩放后宽高恢复可编辑。
    await w.keyboard.press('Alt+Enter')
    await w.locator('[data-testid="object-props-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="object-props-tab-image"]').click()
    await w.locator('[data-testid="image-fit"]').selectOption('scale')
    await expect(w.locator('[data-testid="image-width-mm"]')).toBeEnabled()
    await expect(w.locator('[data-testid="image-height-mm"]')).toBeEnabled()
    await w.locator('[data-testid="object-props-ok"]').click()
  } finally {
    await launched.close()
  }
})

test('保持边框尺寸：边框可单独拉伸一边，内部图片按保持长宽比决定是否拉伸', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await w.locator('[data-testid="toolbar"] button[title="新建标签模版"]').click()
    await w.locator('[data-testid="new-label-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="new-label-select"]').click()
    await expect(w.locator('[data-testid="toolbar"]')).toBeVisible({ timeout: 10_000 })

    await w.locator('[data-tool="image"]').click()
    const canvas = w.locator('canvas').first()
    for (let attempt = 0; attempt < 3; attempt++) {
      await canvas.click({ position: { x: 220, y: 200 }, force: true })
      await w.waitForTimeout(600)
      if (await w.locator('[data-active-fabric-transform]').count()) break
    }
    await w.waitForTimeout(400)

    // 默认 12×8mm，原图 120×80（3:2）；切到保持边框尺寸并只改宽度。
    await w.keyboard.press('Alt+Enter')
    await w.locator('[data-testid="object-props-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="object-props-tab-image"]').click()
    await w.locator('[data-testid="image-fit"]').selectOption('fitBox')
    await expect(w.locator('[data-testid="image-keep-aspect"]')).toBeChecked()
    await setNumber(w.locator('[data-testid="image-width-mm"]'), '24')
    await expect(w.locator('[data-testid="image-width-mm"]')).toHaveValue('24')
    // 保持长宽比勾选时，边框高度不跟随宽度变化。
    await expect(w.locator('[data-testid="image-height-mm"]')).toHaveValue('8')
    await w.locator('[data-testid="object-props-ok"]').click()
    await w.waitForTimeout(600)

    const row = w.locator('[data-testid="layer-object-row"]').first()
    expect(Number(await row.getAttribute('data-object-w'))).toBeCloseTo(24, 1)
    expect(Number(await row.getAttribute('data-object-h'))).toBeCloseTo(8, 1)

    // 画布拖右边手柄：边框只拉宽，高度不变。
    const canvasBox = await canvas.boundingBox()
    if (!canvasBox) throw new Error('no canvas')
    const before = boxOf(await readTransform(w), canvasBox)
    await w.mouse.move(before.cx + before.wpx / 2, before.cy)
    await w.mouse.down()
    await w.mouse.move(before.cx + before.wpx / 2 + 80, before.cy, { steps: 10 })
    await w.mouse.up()
    await w.waitForTimeout(700)
    const widthAfter = Number(await row.getAttribute('data-object-w'))
    const heightAfter = Number(await row.getAttribute('data-object-h'))
    expect(widthAfter).toBeGreaterThan(24)
    expect(heightAfter).toBeCloseTo(8, 1)

    // 取消保持长宽比后，边框仍可单边拉伸（内部图片随边框拉伸由渲染单元测试覆盖）。
    await w.keyboard.press('Alt+Enter')
    await w.locator('[data-testid="object-props-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="object-props-tab-image"]').click()
    await w.locator('[data-testid="image-keep-aspect"]').uncheck()
    await setNumber(w.locator('[data-testid="image-height-mm"]'), '12')
    await expect(w.locator('[data-testid="image-width-mm"]')).toHaveValue(String(Math.round(widthAfter * 100) / 100))
    await expect(w.locator('[data-testid="image-height-mm"]')).toHaveValue('12')
    await w.locator('[data-testid="object-props-ok"]').click()
  } finally {
    await launched.close()
  }
})

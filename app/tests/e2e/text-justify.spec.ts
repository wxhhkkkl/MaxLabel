import { test, expect, type Locator, type Page } from '@playwright/test'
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

async function setNumber(locator: Locator, value: string): Promise<void> {
  await locator.click()
  await locator.press('Control+A')
  await locator.press('Backspace')
  await locator.pressSequentially(value, { delay: 5 })
}

async function openTextTab(page: Page): Promise<void> {
  await page.keyboard.press('Alt+Enter')
  await page.locator('[data-testid="object-props-dialog"]').waitFor({ timeout: 10_000 })
  await page.locator('[data-testid="object-props-tab-text"]').click()
}

async function commit(page: Page): Promise<void> {
  await page.locator('[data-testid="object-props-ok"]').click()
  await page.locator('[data-testid="object-props-dialog"]').waitFor({ state: 'hidden', timeout: 10_000 })
  await page.waitForTimeout(500)
}

interface Transform { left: number; top: number; width: number; height: number; scaleX: number; scaleY: number; zoom?: number; originX?: string; originY?: string; textWidth?: number; textLeft?: number }

async function readTransform(page: Page): Promise<Transform> {
  const locator = page.locator('[data-active-fabric-transform]').first()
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

interface VisualBox { left: number; width: number; height: number }
async function visualBox(page: Page): Promise<VisualBox> {
  const raw = await page.locator('[data-active-fabric-selection]').getAttribute('data-active-fabric-selection')
  const parsed = raw ? JSON.parse(raw) as { boxes?: VisualBox[] } : {}
  const box = parsed.boxes?.[0]
  if (!box) throw new Error('no visual box')
  return box
}

async function modelFrame(page: Page): Promise<{ x: number; w: number }> {
  const row = page.locator('[data-testid="layer-object-row"]').first()
  return { x: Number(await row.getAttribute('data-object-x')), w: Number(await row.getAttribute('data-object-w')) }
}

/**
 * 帮助 label_object_page_text.html：单行「撑满」以对象框为边框——
 * 短文本用字间距撑满；超宽时压缩字体宽度，不越框；停靠=居中时保持文字原宽居中。
 */
test('单行文本撑满：短文本补字间距、超宽压缩、停靠居中', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await createLabel(w)
    await createText(w)

    // 撑满 + 两端停靠（默认），把边框拉宽到 60mm。
    await openTextTab(w)
    await w.locator('[data-testid="text-align"]').selectOption('justify')
    await expect(w.locator('[data-testid="text-dock"]')).toBeVisible()
    await expect(w.locator('[data-testid="text-dock"]')).toHaveValue('both')
    // 单行撑满时行宽度可调，且直接对应对象框宽度（撑满边框）。
    await expect(w.locator('[data-testid="text-line-width"]')).toBeEnabled()
    await setNumber(w.locator('[data-testid="text-line-width"]'), '60')
    // 对象框高度设得比文字大：撑满的文字框仍应贴合文字高度，不能在底部留白。
    await w.locator('[data-testid="object-props-tab-general"]').click()
    await setNumber(w.locator('[data-testid="obj-general-extension"] input').nth(1), '20')
    await commit(w)

    const frame = await modelFrame(w)
    expect(frame.w).toBeCloseTo(60, 1)
    const frameLeft = frame.x * 10
    // 1mm = 10 场景像素；单行撑满的画布框/选择框就是对象框。
    const filled = await visualBox(w)
    expect(Math.abs(filled.width - 60 * 10)).toBeLessThan(6)
    // 模型框高 20mm，但选择框高度应贴合文字内容（4mm 字约 46px），不是 200px。
    expect(filled.height).toBeLessThan(60)
    // 两端停靠时字形宽度（含字间距）也应撑满边框。
    const filledText = await readTransform(w)
    expect(Math.abs((filledText.textWidth ?? 0) - 60 * 10)).toBeLessThan(6)
    expect(Math.abs((filledText.textLeft ?? 0) - frameLeft)).toBeLessThan(2)

    // 停靠=居中：框保持 60mm，字形按原宽居中（不拉伸）。
    await openTextTab(w)
    await w.locator('[data-testid="text-align"]').selectOption('justify')
    await w.locator('[data-testid="text-dock"]').selectOption('center')
    await commit(w)
    const centered = await visualBox(w)
    expect(Math.abs(centered.width - 60 * 10)).toBeLessThan(6)
    const centeredText = await readTransform(w)
    const centeredWidth = centeredText.textWidth ?? 0
    expect(centeredWidth).toBeLessThan(60 * 10 - 50)
    expect(Math.abs((centeredText.textLeft ?? 0) - (frameLeft + (60 * 10 - centeredWidth) / 2))).toBeLessThan(2)

    // 停靠=左侧：文字保持原宽贴在框的左边缘（现场截图的效果）。
    await openTextTab(w)
    await w.locator('[data-testid="text-align"]').selectOption('justify')
    await w.locator('[data-testid="text-dock"]').selectOption('left')
    await commit(w)
    const leftText = await readTransform(w)
    expect(leftText.textWidth ?? 0).toBeLessThan(60 * 10 - 50)
    expect(Math.abs((leftText.textLeft ?? 0) - frameLeft)).toBeLessThan(2)
    // 文本短于框：不缩放字体，保持原宽贴左侧。
    expect(leftText.scaleX ?? 1).toBeCloseTo(1, 2)

    // 边框收到 5mm：文字必须压缩到框内，不能溢出。
    await openTextTab(w)
    await w.locator('[data-testid="text-align"]').selectOption('justify')
    await setNumber(w.locator('[data-testid="text-line-width"]'), '5')
    await commit(w)
    const squeezed = await visualBox(w)
    expect(squeezed.width).toBeLessThanOrEqual(5 * 10 + 3)
    const squeezedText = await readTransform(w)
    expect(squeezedText.textWidth ?? 0).toBeLessThanOrEqual(5 * 10 + 3)
    // 文本长于框：压缩字体宽度撑满边框。
    expect(squeezedText.scaleX ?? 1).toBeLessThan(0.9)

    // 再把框拉回 60mm：文本仍短于框，必须恢复原宽、不缩放，继续贴左侧。
    await openTextTab(w)
    await w.locator('[data-testid="text-align"]').selectOption('justify')
    await setNumber(w.locator('[data-testid="text-line-width"]'), '60')
    await commit(w)
    const restoredText = await readTransform(w)
    expect(restoredText.scaleX ?? 1).toBeCloseTo(1, 2)
    expect(restoredText.textWidth ?? 0).toBeLessThan(60 * 10 - 50)
    expect(Math.abs((restoredText.textLeft ?? 0) - frameLeft)).toBeLessThan(2)

    // 现场反馈：撑满后拖一下文本框手柄，对齐方式会自动变成左对齐；拖完必须仍是撑满，
    // 且居中对齐的对象框不能被换算回写到错误位置（左边缘保持不动）。
    const beforeDrag = await modelFrame(w)
    const canvas = w.locator('canvas').first()
    const canvasBox = await canvas.boundingBox()
    if (!canvasBox) throw new Error('no canvas')
    const box = boxOf(await readTransform(w), canvasBox)
    await w.mouse.move(box.cx + box.wpx / 2, box.cy)
    await w.mouse.down()
    await w.mouse.move(box.cx + box.wpx / 2 + 30, box.cy, { steps: 6 })
    await w.mouse.up()
    await w.waitForTimeout(400)
    expect(Math.abs((await modelFrame(w)).x - beforeDrag.x)).toBeLessThan(1)
    // 拖完框仍比文字宽：文字恢复原宽，没有被手柄二次缩放。
    expect((await readTransform(w)).scaleX ?? 1).toBeCloseTo(1, 2)
    await openTextTab(w)
    await expect(w.locator('[data-testid="text-align"]')).toHaveValue('justify')
    await commit(w)
  } finally {
    await launched.close()
  }
})

import { test, expect, type Page } from '@playwright/test'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { launchApp, openFixture } from './fixtures/electron-app'

interface Transform { left: number; top: number; width: number; height: number; scaleX: number; scaleY: number; zoom?: number; originX?: string; originY?: string }
interface ModelFrame { x: number; y: number; w: number; h: number }
interface SelectionBox { left: number; top: number; width: number; height: number }

async function modelFrame(page: Page): Promise<ModelFrame> {
  const row = page.locator('[data-testid="layer-object-row"]').first()
  return {
    x: Number(await row.getAttribute('data-object-x')),
    y: Number(await row.getAttribute('data-object-y')),
    w: Number(await row.getAttribute('data-object-w')),
    h: Number(await row.getAttribute('data-object-h'))
  }
}

async function transform(page: Page): Promise<Transform> {
  const raw = await page.locator('[data-active-fabric-transform]').first().getAttribute('data-active-fabric-transform')
  return raw ? JSON.parse(raw) as Transform : { left: 0, top: 0, width: 0, height: 0, scaleX: 1, scaleY: 1 }
}

async function selectionBox(page: Page): Promise<SelectionBox> {
  const raw = await page.locator('[data-active-fabric-selection]').first().getAttribute('data-active-fabric-selection')
  const parsed = raw ? JSON.parse(raw) as { boxes?: SelectionBox[] } : {}
  const box = parsed.boxes?.[0]
  if (!box) throw new Error('no selection box')
  return box
}

function handlePoint(tr: Transform, fx: number, fy: number, canvasBox: { x: number; y: number }) {
  const zoom = tr.zoom ?? 1
  return {
    x: canvasBox.x + (tr.left + tr.width * Math.abs(tr.scaleX) * fx) * zoom,
    y: canvasBox.y + (tr.top + tr.height * Math.abs(tr.scaleY) * fy) * zoom
  }
}

async function drag(page: Page, from: { x: number; y: number }, dx: number, dy: number): Promise<void> {
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(from.x + dx, from.y + dy, { steps: 8 })
  await page.mouse.up()
  await page.waitForTimeout(600)
}

async function editConstantContent(page: Page, value: string): Promise<void> {
  await page.keyboard.press('Alt+Enter')
  await page.locator('[data-testid="object-props-dialog"]').waitFor({ timeout: 10_000 })
  await page.locator('[data-testid="object-props-tab-datasource"]').click()
  await page.locator('[data-testid="constant-source-value"]').fill(value)
  await page.locator('[data-testid="object-props-ok"]').click()
  await page.locator('[data-testid="object-props-dialog"]').waitFor({ state: 'hidden', timeout: 10_000 })
  await page.waitForTimeout(500)
}

test('单行文本修改文字内容时对象框随文字多少自动调整大小', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-single-autofit-'))
  const path = join(dir, 'single.msdx')
  await writeFile(path, JSON.stringify({
    format: 'maxlabel-msdx', version: 3, app: 'MaxLabel',
    doc: {
      version: 3, name: '单行自适应', widthMm: 80, heightMm: 40,
      objects: [{
        id: 'single', type: 'text', x: 10, y: 8, w: 20, h: 6, rotation: 0,
        fontFamily: '微软雅黑', fontSize: 4, bold: false, align: 'left', color: '#000000',
        textType: 'single', source: { kind: 'constant', value: '短' }
      }]
    }
  }), 'utf8')
  const launched = await launchApp({ MAXLABEL_OPEN_PATH: path })
  const w = launched.window
  try {
    await openFixture(w)
    const row = w.locator('[data-object-id="single"]')
    await expect(row).toBeVisible({ timeout: 10_000 })
    await row.click()
    await expect(w.locator('[data-active-fabric-selection]')).toBeVisible({ timeout: 10_000 })

    await editConstantContent(w, '这是一段很长很长的单行文字内容')
    const grown = await modelFrame(w)
    expect(grown.x).toBe(10)
    expect(grown.y).toBe(8)
    expect(grown.w).toBeGreaterThan(25)
    // 单行框高贴合文字字号（4mm），不再保留旧的 6mm 框高。
    expect(Math.abs(grown.h - 4)).toBeLessThan(0.2)
    // 蓝框就是自动适配后的对象框。
    const grownBox = await selectionBox(w)
    expect(Math.abs(grownBox.width - grown.w * 10)).toBeLessThan(3)
    expect(Math.abs(grownBox.left - grown.x * 10)).toBeLessThan(3)
    expect(grownBox.left + grownBox.width).toBeGreaterThan(grown.x * 10 + grown.w * 10 - 3)

    await editConstantContent(w, '短')
    const shrunk = await modelFrame(w)
    expect(shrunk.x).toBe(10)
    expect(shrunk.y).toBe(8)
    expect(shrunk.w).toBeLessThan(grown.w - 5)
    const shrunkBox = await selectionBox(w)
    expect(Math.abs(shrunkBox.width - shrunk.w * 10)).toBeLessThan(3)
    expect(Math.abs(shrunkBox.left - shrunk.x * 10)).toBeLessThan(3)
  } finally {
    await launched.close()
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
})

test('多行文本宽度可拉伸且不改高度；纵向手柄不能拉伸高度', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-multi-frame-'))
  const path = join(dir, 'multi.msdx')
  await writeFile(path, JSON.stringify({
    format: 'maxlabel-msdx', version: 3, app: 'MaxLabel',
    doc: {
      version: 3, name: '多行尺寸', widthMm: 90, heightMm: 60,
      objects: [{
        id: 'multi', type: 'text', x: 10, y: 10, w: 30, h: 10, rotation: 0,
        fontFamily: '微软雅黑', fontSize: 4, bold: false, align: 'left', color: '#000000',
        textType: 'multi', source: { kind: 'constant', value: '接天莲叶无穷碧，映日荷花别样红' }
      }]
    }
  }), 'utf8')
  const launched = await launchApp({ MAXLABEL_OPEN_PATH: path })
  const w = launched.window
  try {
    await openFixture(w)
    const row = w.locator('[data-object-id="multi"]')
    await expect(row).toBeVisible({ timeout: 10_000 })
    await row.click()
    await expect(w.locator('[data-active-fabric-selection]')).toBeVisible({ timeout: 10_000 })
    const canvas = w.locator('canvas').first()
    const canvasBox = await canvas.boundingBox()
    if (!canvasBox) throw new Error('no canvas')

    // 修改多行内容：宽度不变，高度随折行自动更新。
    await editConstantContent(w, '第一行\n第二行\n第三行\n第四行')
    const contentFit = await modelFrame(w)
    expect(contentFit.w).toBe(30)
    expect(contentFit.h).toBeGreaterThan(12)

    // 右中手柄向右拉：只改宽度（重新折行），顶边和左边不动，字体不被横向拉伸。
    let tr = await transform(w)
    const beforeStretch = { model: await modelFrame(w), tr }
    await drag(w, handlePoint(tr, 1, 0.5, canvasBox), 60, 0)
    const stretched = await modelFrame(w)
    tr = await transform(w)
    expect(stretched.w).toBeGreaterThan(beforeStretch.model.w + 3)
    expect(Math.abs(stretched.x - beforeStretch.model.x)).toBeLessThan(0.3)
    expect(Math.abs(stretched.y - beforeStretch.model.y)).toBeLessThan(0.3)
    expect(Math.abs(Math.abs(tr.scaleX) - 1)).toBeLessThan(0.02)
    expect(Math.abs(Math.abs(tr.scaleY) - 1)).toBeLessThan(0.02)
    // 对象框高度与画布自动折行后的真实高度一致。
    expect(Math.abs(tr.height * Math.abs(tr.scaleY) - stretched.h * 10)).toBeLessThan(4)

    // 下中手柄向下拉：不能拉伸高度。
    const beforeBottom = { model: await modelFrame(w), tr: await transform(w) }
    await drag(w, handlePoint(beforeBottom.tr, 0.5, 1, canvasBox), 0, 60)
    const afterBottom = { model: await modelFrame(w), tr: await transform(w) }
    expect(Math.abs(afterBottom.model.h - beforeBottom.model.h)).toBeLessThan(0.1)
    expect(Math.abs(afterBottom.model.w - beforeBottom.model.w)).toBeLessThan(0.1)
    expect(Math.abs(afterBottom.model.x - beforeBottom.model.x)).toBeLessThan(0.1)
    expect(Math.abs(afterBottom.model.y - beforeBottom.model.y)).toBeLessThan(0.1)
    expect(Math.abs(Math.abs(afterBottom.tr.scaleY) - 1)).toBeLessThan(0.02)

    // 右下角手柄只向下拉：同样不能拉伸高度（宽度/位置也不变）。
    const beforeCorner = { model: await modelFrame(w), tr: await transform(w) }
    await drag(w, handlePoint(beforeCorner.tr, 1, 1, canvasBox), 0, 50)
    const afterCorner = { model: await modelFrame(w), tr: await transform(w) }
    expect(Math.abs(afterCorner.model.h - beforeCorner.model.h)).toBeLessThan(0.2)
    expect(Math.abs(afterCorner.model.w - beforeCorner.model.w)).toBeLessThan(0.2)
    expect(Math.abs(afterCorner.model.y - beforeCorner.model.y)).toBeLessThan(0.2)
    expect(Math.abs(Math.abs(afterCorner.tr.scaleY) - 1)).toBeLessThan(0.02)

    // 右下角手柄横向拉宽：宽度变化、重新折行，字体比例保持 1。
    const beforeCornerWidth = { model: await modelFrame(w), tr: await transform(w) }
    await drag(w, handlePoint(beforeCornerWidth.tr, 1, 1, canvasBox), 50, 0)
    const afterCornerWidth = { model: await modelFrame(w), tr: await transform(w) }
    expect(afterCornerWidth.model.w).toBeGreaterThan(beforeCornerWidth.model.w + 2)
    expect(Math.abs(afterCornerWidth.model.y - beforeCornerWidth.model.y)).toBeLessThan(0.3)
    expect(Math.abs(Math.abs(afterCornerWidth.tr.scaleX) - 1)).toBeLessThan(0.02)
    expect(Math.abs(Math.abs(afterCornerWidth.tr.scaleY) - 1)).toBeLessThan(0.02)
    expect(Math.abs(afterCornerWidth.tr.height * Math.abs(afterCornerWidth.tr.scaleY) - afterCornerWidth.model.h * 10)).toBeLessThan(4)
  } finally {
    await launched.close()
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
})

test('多行数字/英文文本可继续收窄并自动逐字换行', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-multi-shrink-'))
  const path = join(dir, 'multi-shrink.msdx')
  await writeFile(path, JSON.stringify({
    format: 'maxlabel-msdx', version: 3, app: 'MaxLabel',
    doc: {
      version: 3, name: '多行收窄', widthMm: 90, heightMm: 60,
      objects: [{
        id: 'multi', type: 'text', x: 10, y: 10, w: 30, h: 10, rotation: 0,
        fontFamily: '微软雅黑', fontSize: 4, bold: false, align: 'left', color: '#000000',
        textType: 'multi', source: { kind: 'constant', value: '12345678' }
      }]
    }
  }), 'utf8')
  const launched = await launchApp({ MAXLABEL_OPEN_PATH: path })
  const w = launched.window
  try {
    await openFixture(w)
    const row = w.locator('[data-object-id="multi"]')
    await expect(row).toBeVisible({ timeout: 10_000 })
    await row.click()
    await expect(w.locator('[data-active-fabric-selection]')).toBeVisible({ timeout: 10_000 })
    const canvas = w.locator('canvas').first()
    const canvasBox = await canvas.boundingBox()
    if (!canvasBox) throw new Error('no canvas')
    const before = { model: await modelFrame(w), tr: await transform(w) }
    expect(before.model.w).toBeCloseTo(30, 1)

    // 右中手柄向左拖到约 14mm：应能继续缩窄，文字自动分成多行，高度随折行增加。
    await drag(w, handlePoint(before.tr, 1, 0.5, canvasBox), -160, 0)
    const after = { model: await modelFrame(w), tr: await transform(w) }
    expect(after.model.w).toBeLessThan(18)
    // 收窄后自动折成多行，文本框真实高度随折行增加。
    expect(after.tr.height).toBeGreaterThan(before.tr.height * 1.5)
    expect(Math.abs(after.model.x - before.model.x)).toBeLessThan(0.3)
    expect(Math.abs(after.model.y - before.model.y)).toBeLessThan(0.3)
    expect(Math.abs(Math.abs(after.tr.scaleX) - 1)).toBeLessThan(0.02)
    expect(Math.abs(after.tr.height * Math.abs(after.tr.scaleY) - after.model.h * 10)).toBeLessThan(4)
  } finally {
    await launched.close()
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
})

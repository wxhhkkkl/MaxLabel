import { test, expect } from '@playwright/test'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { launchApp, openFixture } from './fixtures/electron-app'

interface Transform { left: number; top: number; width: number; height: number; zoom?: number; textWidth?: number }

async function readTransform(page: import('@playwright/test').Page): Promise<Transform> {
  const raw = await page.locator('[data-active-fabric-transform]').first().getAttribute('data-active-fabric-transform')
  return raw ? JSON.parse(raw) as Transform : { left: 0, top: 0, width: 0, height: 0 }
}

test('时间属性文本拖动位置后按当前时间重新取值', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-time-move-'))
  const path = join(dir, 'time-move.msdx')
  await writeFile(path, JSON.stringify({
    format: 'maxlabel-msdx', version: 3, app: 'MaxLabel',
    doc: {
      version: 3, name: '时间刷新', widthMm: 60, heightMm: 40,
      objects: [{
        id: 'time', type: 'text', x: 5, y: 5, w: 24, h: 6, rotation: 0,
        fontFamily: 'Arial', fontSize: 4, bold: false, align: 'left', color: '#000000',
        textType: 'single',
        source: { kind: 'time', format: 'H:mm:ss' }
      }]
    }
  }), 'utf8')
  const launched = await launchApp({ MAXLABEL_OPEN_PATH: path })
  const w = launched.window
  try {
    // 在打开模板前固定时钟：9:00:00 → 7 个字符；拖动前改到 10:00:00 → 8 个字符。
    await w.evaluate(() => {
      const scope = window as typeof window & { __testNow?: number }
      scope.__testNow = new Date(2026, 0, 1, 9, 0, 0).getTime()
      Date.now = () => scope.__testNow ?? 0
    })
    await openFixture(w)
    await w.locator('[data-object-id="time"]').click()
    await expect(w.locator('[data-active-fabric-transform]')).toBeAttached({ timeout: 10_000 })
    const before = await readTransform(w)
    expect((before.textWidth ?? 0)).toBeGreaterThan(0)

    await w.evaluate(() => {
      (window as typeof window & { __testNow?: number }).__testNow = new Date(2026, 0, 1, 10, 0, 0).getTime()
    })
    const canvas = w.locator('canvas').first()
    const canvasBox = await canvas.boundingBox()
    if (!canvasBox) throw new Error('no canvas')
    const zoom = before.zoom ?? 1
    const startX = canvasBox.x + (before.left + before.width * 0.5) * zoom
    const startY = canvasBox.y + (before.top + before.height * 0.5) * zoom
    await w.mouse.move(startX, startY)
    await w.mouse.down()
    await w.mouse.move(startX + 40, startY + 10, { steps: 6 })
    await w.mouse.up()
    await w.waitForTimeout(700)

    // 拖动结束的增量对账必须重建时间文本，内容由 9:00:00 变为宽度更大的 10:00:00。
    const after = await readTransform(w)
    expect((after.textWidth ?? 0)).toBeGreaterThan((before.textWidth ?? 0) + 2)
  } finally {
    await launched.close()
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
})

test('点击时间属性文本后按当前时间重新取值（含已选中再次点击）', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-time-click-'))
  const path = join(dir, 'time-click.msdx')
  await writeFile(path, JSON.stringify({
    format: 'maxlabel-msdx', version: 3, app: 'MaxLabel',
    doc: {
      version: 3, name: '时间点击刷新', widthMm: 60, heightMm: 40,
      objects: [{
        id: 'time', type: 'text', x: 5, y: 5, w: 24, h: 6, rotation: 0,
        fontFamily: 'Arial', fontSize: 4, bold: false, align: 'left', color: '#000000',
        textType: 'single',
        source: { kind: 'time', format: 'H:mm:ss' }
      }]
    }
  }), 'utf8')
  const launched = await launchApp({ MAXLABEL_OPEN_PATH: path })
  const w = launched.window
  try {
    await w.evaluate(() => {
      const scope = window as typeof window & { __testNow?: number }
      scope.__testNow = new Date(2026, 0, 1, 9, 0, 0).getTime()
      Date.now = () => scope.__testNow ?? 0
    })
    await openFixture(w)
    const canvas = w.locator('canvas').first()
    const canvasBox = (await canvas.boundingBox())!
    await w.locator('[data-object-id="time"]').click()
    await expect(w.locator('[data-active-fabric-transform]')).toBeAttached({ timeout: 10_000 })
    const before = await readTransform(w)
    const zoom = before.zoom ?? 1
    const centerX = canvasBox.x + (before.left + before.width * 0.5) * zoom
    const centerY = canvasBox.y + (before.top + before.height * 0.5) * zoom
    // 先点空白取消选中。
    await w.mouse.click(canvasBox.x + canvasBox.width - 12, canvasBox.y + canvasBox.height - 12)
    await expect(w.locator('[data-active-fabric-transform]')).toHaveCount(0)
    await w.evaluate(() => {
      (window as typeof window & { __testNow?: number }).__testNow = new Date(2026, 0, 1, 10, 0, 0).getTime()
    })
    // 点击元素：选中并按 10:00:00（8 位）重绘。
    await w.mouse.click(centerX, centerY)
    await expect.poll(async () => (await readTransform(w)).textWidth ?? 0).toBeGreaterThan((before.textWidth ?? 0) + 2)
    const grown = await readTransform(w)
    // 已选中时再次点击同一元素，同样按当前时间重绘回 9:00:00（7 位）。
    await w.evaluate(() => {
      (window as typeof window & { __testNow?: number }).__testNow = new Date(2026, 0, 1, 9, 0, 0).getTime()
    })
    await w.mouse.click(centerX, centerY)
    await expect.poll(async () => (await readTransform(w)).textWidth ?? 0).toBeLessThan((grown.textWidth ?? 0) - 2)
  } finally {
    await launched.close()
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
})

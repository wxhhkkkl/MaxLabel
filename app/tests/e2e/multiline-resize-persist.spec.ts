import { test, expect, type Locator, type Page } from '@playwright/test'
import { launchApp, openFixture } from './fixtures/electron-app'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

interface Transform { left: number; top: number; width: number; height: number; scaleX: number; scaleY: number; zoom?: number; originX?: string; originY?: string }

async function readTransform(page: Page): Promise<Transform> {
  const raw = await page.locator('[data-active-fabric-transform]').getAttribute('data-active-fabric-transform')
  return raw ? JSON.parse(raw) as Transform : {} as Transform
}

function boxOf(t: Transform, canvasBox: { x: number; y: number }) {
  const z = t.zoom ?? 1
  const wpx = t.width * (t.scaleX ?? 1)
  const hpx = t.height * (t.scaleY ?? 1)
  const offX = t.originX === 'center' ? 0 : t.originX === 'right' ? -wpx / 2 : wpx / 2
  const offY = t.originY === 'center' || t.originY === 'middle' ? 0 : t.originY === 'bottom' ? -hpx / 2 : hpx / 2
  return { cx: canvasBox.x + (t.left + offX) * z, cy: canvasBox.y + (t.top + offY) * z, wpx: wpx * z, hpx: hpx * z }
}

async function modelWidth(page: Page): Promise<number> {
  return Number(await page.locator('[data-testid="layer-object-row"]').first().getAttribute('data-object-w'))
}

async function visualWidth(page: Page): Promise<number> {
  const raw = await page.locator('[data-active-fabric-selection]').getAttribute('data-active-fabric-selection')
  const parsed = raw ? JSON.parse(raw) as { boxes?: Array<{ width: number }> } : {}
  return parsed.boxes?.[0]?.width ?? 0
}

async function openAndSelect(w: Page): Promise<void> {
  await openFixture(w)
  const row = w.locator('[data-testid="layer-object-row"]').first()
  await expect(row).toBeVisible({ timeout: 10_000 })
  await row.click()
  await expect(w.locator('[data-active-fabric-selection]')).toBeVisible({ timeout: 10_000 })
}

async function setNumber(locator: Locator, value: string): Promise<void> {
  await locator.click()
  await locator.press('Control+A')
  await locator.press('Backspace')
  await locator.pressSequentially(value, { delay: 5 })
}

/**
 * 现场反馈：多行文本框拉宽后保存再打开，宽度又缩回原样。
 * 多行 Textbox 横向拉手柄改的是 fabric width（scaleX 不变），回写不能当成纯移动。
 */
test('多行文本框拉宽后保存、重开宽度仍然保留', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-multiline-resize-'))
  const path = join(dir, 'multiline.msdx')
  await writeFile(path, JSON.stringify({
    format: 'maxlabel-msdx',
    version: 3,
    app: 'MaxLabel',
    doc: {
      version: 3,
      name: '多行拉宽',
      widthMm: 40,
      heightMm: 30,
      objects: [{
        id: 'multi',
        type: 'text',
        x: 10.5,
        y: 3.09,
        w: 16.5,
        h: 4.64,
        rotation: 0,
        fontFamily: '微软雅黑',
        fontSize: 4,
        bold: false,
        align: 'center',
        color: '#000000',
        textType: 'multi',
        source: { kind: 'constant', value: '接天莲叶无穷碧，\n映日荷花别样红' }
      }]
    }
  }, null, 2), 'utf8')

  let launched = await launchApp({ MAXLABEL_OPEN_PATH: path })
  let w = launched.window
  try {
    await openAndSelect(w)
    expect(await modelWidth(w)).toBeCloseTo(16.5, 1)

    // 现场步骤：先在属性页设置「行宽度」，再拉手柄。设置后行宽度和对象框宽度必须同步，
    // 否则拖手柄只改 w、重绘仍按旧 lineWidth 折行，看起来拉不动。
    await w.keyboard.press('Alt+Enter')
    await w.locator('[data-testid="object-props-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="object-props-tab-text"]').click()
    await setNumber(w.locator('[data-testid="text-line-width"]'), '20')
    await w.locator('[data-testid="object-props-ok"]').click()
    await w.locator('[data-testid="object-props-dialog"]').waitFor({ state: 'hidden', timeout: 10_000 })
    await w.waitForTimeout(500)
    expect(await modelWidth(w)).toBeCloseTo(20, 1)
    const canvas = w.locator('canvas').first()
    const canvasBox = await canvas.boundingBox()
    if (!canvasBox) throw new Error('no canvas')
    const b = boxOf(await readTransform(w), canvasBox)
    // 右中手柄向右拉，约拉宽一倍。
    await w.mouse.move(b.cx + b.wpx / 2, b.cy)
    await w.mouse.down()
    await w.mouse.move(b.cx + b.wpx / 2 + 150, b.cy, { steps: 12 })
    await w.mouse.up()
    await w.waitForTimeout(800)

    const resizedWidth = await modelWidth(w)
    expect(resizedWidth).toBeGreaterThan(24)
    expect(Math.abs((await visualWidth(w)) - resizedWidth * 10)).toBeLessThan(10)

    // 保存并确认落盘：行宽度合并到 w，旧模板的 lineWidth 不再写出。
    await w.locator('[data-testid="toolbar"] button[title="保存"]').click()
    await w.locator('[data-testid="template-save-local"]').click()
    await w.waitForTimeout(1200)
    const saved = JSON.parse(await readFile(path, 'utf8')) as { doc: { objects: Array<{ w: number; lineWidth?: number }> } }
    expect(saved.doc.objects[0].w).toBeGreaterThan(24)
    expect(saved.doc.objects[0].lineWidth).toBeUndefined()

    // 关掉重开：宽度和画布框都要保持。
    await launched.close()
    launched = await launchApp({ MAXLABEL_OPEN_PATH: path })
    w = launched.window
    await openAndSelect(w)
    expect(await modelWidth(w)).toBeGreaterThan(24)
    expect(Math.abs((await visualWidth(w)) - (await modelWidth(w)) * 10)).toBeLessThan(10)
  } finally {
    await launched.close()
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
})

test('常用属性面板修改多行文本宽度时按新宽度重新折行', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-multiline-side-'))
  const path = join(dir, 'multiline-side.msdx')
  await writeFile(path, JSON.stringify({
    format: 'maxlabel-msdx',
    version: 3,
    app: 'MaxLabel',
    doc: {
      version: 3,
      name: '多行侧栏宽度',
      widthMm: 80,
      heightMm: 60,
      objects: [{
        id: 'multi',
        type: 'text',
        x: 10,
        y: 10,
        w: 50,
        h: 24,
        rotation: 0,
        fontFamily: '微软雅黑',
        fontSize: 4,
        bold: false,
        align: 'left',
        color: '#000000',
        textType: 'multi',
        lineWidth: 40,
        source: { kind: 'constant', value: '这是一段较长的多行文本内容，用来检查宽度设置后页面会不会变化。' }
      }]
    }
  }, null, 2), 'utf8')

  const launched = await launchApp({ MAXLABEL_OPEN_PATH: path })
  const w = launched.window
  try {
    await openFixture(w)
    await w.locator('[data-menu-title="查看(V)"]').click()
    await w.locator('[data-menu-item="常用属性"]').click()
    await w.locator('[data-object-id="multi"]').click()
    await expect(w.locator('[data-testid="property-panel"]')).toBeVisible({ timeout: 10_000 })
    await w.locator('[data-testid="property-panel-tab-general"]').click()
    // 旧模板 lineWidth=40 先按 40mm 折行。
    expect(Math.abs((await visualWidth(w)) - 400)).toBeLessThan(10)

    const widthInput = w.locator('[data-testid="property-panel"] input[type="number"]').nth(2)
    await widthInput.fill('20')
    await w.waitForTimeout(600)
    expect(await modelWidth(w)).toBeCloseTo(20, 1)
    // 编辑宽度后旧 lineWidth 被清掉，重新按 20mm 折行（不是仍按 40mm）。
    expect(Math.abs((await visualWidth(w)) - 200)).toBeLessThan(10)
  } finally {
    await launched.close()
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
})

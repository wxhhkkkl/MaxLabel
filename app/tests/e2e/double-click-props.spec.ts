import { test, expect, type Page } from '@playwright/test'
import { launchApp, openFixture, pickShapeTool } from './fixtures/electron-app'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

/**
 * 双击对象 = 打开「对象属性」（020 现场反馈）
 *
 * 多行文字用的是 fabric 的 Textbox（继承 IText），**自带双击就地编辑**：双击后
 * 光标进到文字里能直接打字，属性框反而不出来。复刻版要的是双击一律开属性，
 * 所以关掉了 fabric 的 `editable`，并补了一条 fabric 侧的双击兜底。
 */

const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
)

type Snapshot = { ids: string[]; zoom: number; boxes: Array<{ id: string; left: number; top: number; width: number; height: number }> }

async function snapshot(page: Page): Promise<Snapshot> {
  const raw = await page.locator('[data-active-fabric-selection]').first().getAttribute('data-active-fabric-selection')
  return JSON.parse(raw ?? '{}') as Snapshot
}

async function createLabel(page: Page): Promise<void> {
  await page.locator('[data-testid="toolbar"] button[title="新建标签模版"]').click()
  await page.locator('[data-testid="new-label-dialog"]').waitFor({ timeout: 10_000 })
  await page.locator('[data-testid="new-label-select"]').click()
  await expect(page.locator('[data-testid="toolbar"]')).toBeVisible({ timeout: 10_000 })
}

test('双击普通对象打开属性', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await createLabel(w)
    await pickShapeTool(w)
    const canvas = w.locator('canvas.upper-canvas')
    const box = await canvas.boundingBox()
    if (!box) throw new Error('canvas has no bounding box')
    const x = box.x + box.width / 3
    const y = box.y + box.height / 3
    await w.mouse.click(x, y)
    await expect(w.locator('[data-active-fabric-selection]')).toBeVisible()
    await w.mouse.dblclick(x + 1, y + 1)
    await expect(w.locator('[data-testid="object-props-dialog"]')).toBeVisible({ timeout: 10_000 })
  } finally {
    await launched.close()
  }
})

test('触屏单击选中文字，连续轻点同一文字才打开属性', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await createLabel(w)
    await w.locator('[data-tool="text"]').click()
    const canvas = w.locator('canvas.upper-canvas').first()
    await canvas.click({ position: { x: 300, y: 300 } })
    const box = await canvas.boundingBox()
    if (!box) throw new Error('canvas has no bounding box')
    const session = await w.context().newCDPSession(w)
    await session.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 })
    const point = (x: number, y: number) => ({ x: box.x + x, y: box.y + y })
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', ...touchPoints: ReturnType<typeof point>[]) =>
      session.send('Input.dispatchTouchEvent', { type, touchPoints })
    const first = point(320, 320)
    const tap = async (p = first) => {
      await touch('touchStart', p)
      await touch('touchEnd')
    }
    await w.keyboard.press('Escape')
    await tap()
    await expect(w.getByTestId('object-props-dialog')).toHaveCount(0)
    // Moving away and back should cancel the tap even when the end point matches.
    await touch('touchStart', first)
    await touch('touchMove', point(350, 320))
    await touch('touchMove', first)
    await touch('touchEnd')
    await expect(w.getByTestId('object-props-dialog')).toHaveCount(0)
    await tap()
    await touch('touchStart', first, point(355, 325))
    await touch('touchEnd')
    await expect(w.getByTestId('object-props-dialog')).toHaveCount(0)
    await tap()
    await expect(w.getByTestId('object-props-dialog')).toHaveCount(0)
    await tap(point(323, 321))
    await expect(w.getByTestId('object-props-tab-text')).toBeVisible({ timeout: 3000 })
    await w.keyboard.press('Escape')
    await expect(w.getByTestId('object-props-dialog')).toHaveCount(0)
  } finally {
    await launched.close()
  }
})

test('双击多行文字打开属性，且不会进入就地编辑', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await createLabel(w)
    await w.locator('[data-tool="text"]').click()
    await w.locator('canvas').first().click({ position: { x: 300, y: 300 }, force: true })
    await w.keyboard.press('Alt+Enter')
    await expect(w.locator('[data-testid="object-props-dialog"]')).toBeVisible({ timeout: 10_000 })
    await w.locator('[data-testid="object-props-tab-text"]').click()
    await w.locator('[data-testid="text-type-multi"]').check()
    await w.locator('[data-testid="object-props-ok"]').click()
    await w.waitForTimeout(200)

    await w.locator('canvas').first().dblclick({ position: { x: 320, y: 320 }, force: true })
    await expect(w.locator('[data-testid="object-props-dialog"]')).toBeVisible({ timeout: 10_000 })
    // fabric 的就地编辑会在画布容器里插入隐藏 textarea；关掉 editable 后不应出现。
    // ⚠️ 只数画布容器内的，别把属性对话框里「常量内容」的文本框算进来。
    const editorTextareas = await w.evaluate(() => {
      const root = document.querySelector('[data-testid="paper-outline"]')?.parentElement ?? null
      return root?.querySelectorAll('textarea').length ?? 0
    })
    expect(editorTextareas).toBe(0)
  } finally {
    await launched.close()
  }
})

for (const edge of [{ label: '左', sceneX: 16 * 10 }, { label: '右', sceneX: 42 * 10 }]) {
  test(`双击文字框${edge.label}侧溢出部分仍打开文字属性`, async () => {
    const dir = await mkdtemp(join(tmpdir(), 'maxlabel-text-overflow-'))
    const path = join(dir, 'text-overflow.msdx')
    await writeFile(path, JSON.stringify({
      format: 'maxlabel-msdx',
      version: 2,
      app: 'MaxLabel',
      doc: {
        version: 2,
        name: '文字溢出双击',
        widthMm: 60,
        heightMm: 40,
        objects: [{
          id: 'text-overflow',
          type: 'text',
          x: 21.1,
          y: 17.4,
          w: 16.5,
          h: 4.64,
          rotation: 0,
          fontFamily: '微软雅黑',
          fontSize: 4,
          bold: false,
          align: 'center',
          color: '#000000',
          source: { kind: 'constant', value: '我命由我不由天' }
        }]
      }
    }), 'utf8')
    const launched = await launchApp({ MAXLABEL_OPEN_PATH: path })
    const w = launched.window
    try {
      await openFixture(w)
      const row = w.locator('[data-testid="layer-object-row"]').first()
      await expect(row).toHaveCount(1, { timeout: 10_000 })
      await row.click()
      const before = await snapshot(w)
      const canvas = w.locator('canvas.upper-canvas').first()
      const box = await canvas.boundingBox()
      if (!box) throw new Error('canvas has no bounding box')
      const centerY = (17.4 + 4.64 / 2) * 10
      // 对象框是 21.1–37.6mm；文字实际约 15–44mm，两侧都已超出模型框。
      await w.mouse.dblclick(
        box.x + edge.sceneX * before.zoom,
        box.y + centerY * before.zoom
      )
      await expect(w.locator('[data-testid="object-props-dialog"]')).toBeVisible({ timeout: 10_000 })
      await expect(w.locator('[data-testid="new-label-dialog"]')).toHaveCount(0)
    } finally {
      await launched.close()
      await rm(dir, { recursive: true, force: true }).catch(() => undefined)
    }
  })
}

test('双击图片模型框内、实际绘制区域外，仍打开对象属性', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-img-dblclick-'))
  const file = join(dir, 'dot.png')
  await writeFile(file, PNG_1X1)
  const launched = await launchApp()
  const w = launched.window
  try {
    await createLabel(w)
    await w.locator('input[type="file"][accept="image/*"]').setInputFiles(file)
    await expect(w.locator('[data-testid="layer-object-row"]')).toHaveCount(1, { timeout: 10_000 })
    await w.waitForTimeout(300)

    // 新插入的图片是 40×30mm 框 + 1×1 源图：保持比例后实际绘制 30×30mm，
    // 左右各留 5mm。这里点进模型框的左侧留白（距框左边 3mm），仍在图片对象上。
    const before = await snapshot(w)
    const target = before.boxes[0]
    const canvas = w.locator('canvas.upper-canvas').first()
    const box = await canvas.boundingBox()
    if (!box) throw new Error('canvas has no bounding box')
    const sceneX = target.left - 30 // 3mm × PX_PER_MM
    const sceneY = target.top + target.height / 2
    await w.mouse.dblclick(box.x + sceneX * before.zoom, box.y + sceneY * before.zoom)

    await expect(w.locator('[data-testid="object-props-dialog"]')).toBeVisible({ timeout: 10_000 })
    await expect(w.locator('[data-testid="new-label-dialog"]')).toHaveCount(0)
  } finally {
    await launched.close()
  }
})

test('双击无法绘制的图片（缺图/云图未下载）打开对象属性，而不是标签格式', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-missing-img-'))
  const path = join(dir, 'missing-image.msdx')
  await writeFile(path, JSON.stringify({
    format: 'maxlabel-msdx',
    version: 3,
    app: 'MaxLabel',
    doc: {
      version: 3,
      name: '缺图',
      widthMm: 60,
      heightMm: 40,
      objects: [
        { id: 'rect-1', type: 'rect', x: 5, y: 5, w: 10, h: 10, rotation: 0, fill: '#ffffff', stroke: '#000000', strokeWidth: 0.3 },
        {
          id: 'missing-image', type: 'image', x: 10, y: 10, w: 40, h: 30, rotation: 0,
          src: '', imgType: 'link', linkPath: 'C:/no/such/image.png', missingImage: 'skip'
        }
      ]
    }
  }, null, 2), 'utf8')

  const launched = await launchApp({ MAXLABEL_OPEN_PATH: path })
  const w = launched.window
  try {
    await openFixture(w)
    await expect(w.locator('[data-object-id="missing-image"]')).toBeVisible({ timeout: 10_000 })

    // 缺图的链接图片在编辑器里显示 × 占位框：对象可见、可选中，尺寸等于对象框。
    await w.locator('[data-object-id="missing-image"]').click()
    await expect(w.locator('[data-active-fabric-transform]').first()).toBeVisible({ timeout: 10_000 })
    const placeholder = JSON.parse((await w.locator('[data-active-fabric-transform]').first().getAttribute('data-active-fabric-transform')) ?? '{}') as { width?: number; height?: number }
    expect(placeholder.width).toBeCloseTo(400, 0)
    expect(placeholder.height).toBeCloseTo(300, 0)
    await w.locator('[data-object-id="rect-1"]').click()
    const before = await snapshot(w)
    const canvas = w.locator('canvas.upper-canvas').first()
    const box = await canvas.boundingBox()
    if (!box) throw new Error('canvas has no bounding box')
    const sceneX = (10 + 40 / 2) * 10
    const sceneY = (10 + 30 / 2) * 10
    // 选中矩形后双击缺图对象中心：X 占位框不应抢走「打开对象属性」的双击语义。
    await w.mouse.dblclick(box.x + sceneX * before.zoom, box.y + sceneY * before.zoom)

    await expect(w.locator('[data-testid="object-props-dialog"]')).toBeVisible({ timeout: 10_000 })
    await expect(w.locator('[data-testid="new-label-dialog"]')).toHaveCount(0)
  } finally {
    await launched.close()
  }
})

test('双击普通条码也默认打开条码属性页', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await createLabel(w)
    await w.locator('[data-tool="barcode"]').click()
    const canvas = w.locator('canvas.upper-canvas').first()
    const canvasBox = await canvas.boundingBox()
    if (!canvasBox) throw new Error('canvas has no bounding box')
    await w.mouse.click(canvasBox.x + 300, canvasBox.y + 240)
    await expect(w.locator('[data-active-fabric-transform]')).toBeVisible({ timeout: 10_000 })
    // 条码创建后会异步测量实际码宽并重画对象框；等框稳定后再读中心，否则可能点到旧框外。
    await w.waitForTimeout(800)

    const raw = await w.locator('[data-active-fabric-transform]').first().getAttribute('data-active-fabric-transform')
    const t = JSON.parse(raw ?? '{}') as { left: number; top: number; width: number; height: number; scaleX?: number; scaleY?: number; zoom?: number; originX?: string; originY?: string }
    const zoom = t.zoom ?? 1
    const widthPx = t.width * (t.scaleX ?? 1)
    const heightPx = t.height * (t.scaleY ?? 1)
    const offX = t.originX === 'center' ? 0 : t.originX === 'right' ? -widthPx / 2 : widthPx / 2
    const offY = t.originY === 'center' || t.originY === 'middle' ? 0 : t.originY === 'bottom' ? -heightPx / 2 : heightPx / 2
    await w.mouse.dblclick(canvasBox.x + (t.left + offX) * zoom, canvasBox.y + (t.top + offY) * zoom)

    await expect(w.locator('[data-testid="object-props-dialog"]')).toBeVisible({ timeout: 10_000 })
    await expect(w.locator('[data-testid="object-props-tab-barcode"]')).toHaveAttribute('data-active', 'true')
    await expect(w.locator('[data-testid="barcode-symbology"]')).toBeVisible()
    // 现场要求：条码设置里不再显示各码制的介绍文字（原「码制特性」面板）。
    await expect(w.locator('[data-testid="barcode-charset"]')).toHaveCount(0)
  } finally {
    await launched.close()
  }
})

test('双击二维码打开条码属性，而不是标签格式设置', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await createLabel(w)
    await w.locator('[data-tool="barcode"]').click()
    const canvas = w.locator('canvas.upper-canvas').first()
    const canvasBox = await canvas.boundingBox()
    if (!canvasBox) throw new Error('canvas has no bounding box')
    await w.mouse.click(canvasBox.x + 300, canvasBox.y + 240)
    await expect(w.locator('[data-active-fabric-transform]')).toBeVisible({ timeout: 10_000 })
    await w.keyboard.press('Alt+Enter')
    await expect(w.locator('[data-testid="object-props-dialog"]')).toBeVisible({ timeout: 10_000 })
    await w.locator('[data-testid="object-props-tab-barcode"]').click()
    await w.locator('[data-testid="barcode-symbology"]').selectOption('qrcode')
    await w.locator('[data-testid="object-props-ok"]').click()
    await w.waitForTimeout(500)

    const raw = await w.locator('[data-active-fabric-transform]').first().getAttribute('data-active-fabric-transform')
    const t = JSON.parse(raw ?? '{}') as { left: number; top: number; width: number; height: number; scaleX?: number; scaleY?: number; zoom?: number; originX?: string; originY?: string }
    const zoom = t.zoom ?? 1
    const widthPx = t.width * (t.scaleX ?? 1)
    const heightPx = t.height * (t.scaleY ?? 1)
    const offX = t.originX === 'center' ? 0 : t.originX === 'right' ? -widthPx / 2 : widthPx / 2
    const offY = t.originY === 'center' || t.originY === 'middle' ? 0 : t.originY === 'bottom' ? -heightPx / 2 : heightPx / 2
    await w.mouse.dblclick(canvasBox.x + (t.left + offX) * zoom, canvasBox.y + (t.top + offY) * zoom)

    await expect(w.locator('[data-testid="object-props-dialog"]')).toBeVisible({ timeout: 10_000 })
    await expect(w.locator('[data-testid="new-label-dialog"]')).toHaveCount(0)
    // 二维码双击默认落在「条码」属性页，而不是数据源页。
    await expect(w.locator('[data-testid="object-props-tab-barcode"]')).toHaveAttribute('data-active', 'true')
    await expect(w.locator('[data-testid="barcode-symbology"]')).toBeVisible()
  } finally {
    await launched.close()
  }
})

test('二维码码区超出对象框时，双击可见码区仍打开条码属性', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-qr-dblclick-'))
  const path = join(dir, 'qr-overflow.msdx')
  await writeFile(path, JSON.stringify({
    format: 'maxlabel-msdx',
    version: 3,
    app: 'MaxLabel',
    doc: {
      version: 3,
      name: '二维码溢出',
      widthMm: 40,
      heightMm: 30,
      objects: [
        { id: 'anchor', type: 'rect', x: 1, y: 1, w: 2, h: 2, rotation: 0, fill: '#ffffff', stroke: '#000000', strokeWidth: 0.3 },
        {
          id: 'qr-overflow', type: 'barcode', x: 10, y: 10, w: 5.33, h: 5.33, rotation: 0,
          symbology: 'qrcode', showText: false, color: '#000000', fontFamily: 'Arial', fontSize: 2.822,
          source: { kind: 'constant', value: '1234567890' },
          barcodeOptions: { xSizeMil: 19.69, xSizeMm: 0.5, humanPosition: 'below', humanAlign: 'center' }
        }
      ]
    }
  }, null, 2), 'utf8')

  const launched = await launchApp({ MAXLABEL_OPEN_PATH: path })
  const w = launched.window
  try {
    await openFixture(w)
    await expect(w.locator('[data-object-id="qr-overflow"]')).toBeVisible({ timeout: 10_000 })
    await w.locator('[data-object-id="anchor"]').click()
    const before = await snapshot(w)
    const canvas = w.locator('canvas.upper-canvas').first()
    const box = await canvas.boundingBox()
    if (!box) throw new Error('canvas has no bounding box')
    // 21 模组 × 0.5mm ≈ 10.5mm，居中后码区约 7.47–17.86mm；x=16mm 在可见码区里，
    // 但已超出 10–15.33mm 的对象框。
    await w.mouse.dblclick(box.x + 16 * 10 * before.zoom, box.y + 12.6 * 10 * before.zoom)

    await expect(w.locator('[data-testid="object-props-dialog"]')).toBeVisible({ timeout: 10_000 })
    await expect(w.locator('[data-testid="new-label-dialog"]')).toHaveCount(0)
  } finally {
    await launched.close()
  }
})

test('双击画布空白处打开标签格式设置（默认开启，系统设置可关闭）', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await createLabel(w)
    await w.locator('canvas').first().dblclick({ position: { x: 500, y: 300 }, force: true })
    await expect(w.locator('[data-testid="new-label-dialog"]')).toBeVisible({ timeout: 10_000 })
    await expect(w.locator('[data-testid="new-label-dialog"]')).toHaveAttribute('aria-label', '标签格式设置')
    await w.locator('[data-testid="new-label-dialog"] button[aria-label="关闭"]').click()
    await expect(w.locator('[data-testid="new-label-dialog"]')).toHaveCount(0)
  } finally {
    await launched.close()
  }
})

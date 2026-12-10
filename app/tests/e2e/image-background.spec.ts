import { test, expect, type Page } from '@playwright/test'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { launchApp, openFixture, type LaunchedApp } from './fixtures/electron-app'

/** 8×8 全透明 PNG：叠在黑矩形上时，透明像素应露出下面的黑色。 */
const TRANSPARENT_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAYAAADED76LAAAAD0lEQVR4nGNgGAUMDAwMAAEIAAGRKR9tAAAAAElFTkSuQmCC'
/** 8×8 白底（中心红色）不透明 PNG：普通扫描/白底图片。 */
const WHITE_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAJElEQVR4nGP8//8/AzbAhFUUnwQLgsnICGX8/0+pUajOw6kDAHYGBw/l91ggAAAAAElFTkSuQmCC'

/** 打开一份「黑矩形 + 图片」的模板：图片正好盖住黑矩形，背景处理效果用黑矩形是否露出判断。 */
async function openImageFixture(src: string, backgroundTransparent?: boolean): Promise<{ launched: LaunchedApp; w: Page; dir: string }> {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-image-bg-'))
  const path = join(dir, 'image-bg.msdx')
  await writeFile(path, JSON.stringify({
    format: 'maxlabel-msdx',
    version: 2,
    app: 'MaxLabel',
    doc: {
      version: 2,
      name: '图片背景',
      widthMm: 60,
      heightMm: 40,
      objects: [
        { id: 'backing', type: 'rect', x: 10, y: 10, w: 20, h: 20, rotation: 0, fill: '#000000', stroke: '#000000', strokeWidth: 0 },
        {
          id: 'pic', type: 'image', x: 10, y: 10, w: 20, h: 20, rotation: 0,
          src, imgType: 'embed', imageFit: 'fit', keepAspect: false, imageAlign: 'center',
          ...(backgroundTransparent === undefined ? {} : { backgroundTransparent })
        }
      ]
    }
  }), 'utf8')
  const launched = await launchApp({ MAXLABEL_OPEN_PATH: path })
  const w = launched.window
  await openFixture(w)
  await expect(w.locator('[data-testid="layer-object-row"][data-object-id="pic"]')).toHaveCount(1, { timeout: 10_000 })
  return { launched, w, dir }
}

/** 打开图片属性「常规」页，返回背景下拉。 */
async function openImageGeneral(w: Page) {
  await w.locator('[data-testid="layer-object-row"][data-object-id="pic"]').click()
  await w.keyboard.press('Alt+Enter')
  await w.locator('[data-testid="object-props-dialog"]').waitFor({ timeout: 10_000 })
  await w.locator('[data-testid="object-props-tab-general"]').click()
  return w.locator('[data-testid="obj-background"]')
}

/** 画布上不透明黑色像素数：黑色纸张底面是白的，黑色只来自黑矩形。 */
function darkPixels(w: Page): Promise<number> {
  return w.evaluate(() => {
    const canvas = document.querySelectorAll('canvas')[0] as HTMLCanvasElement
    const ctx = canvas.getContext('2d')
    if (!ctx) return 0
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data
    let count = 0
    for (let i = 0; i < data.length; i += 4) {
      if (data[i] < 20 && data[i + 1] < 20 && data[i + 2] < 20 && data[i + 3] > 200) count += 1
    }
    return count
  })
}

test('图片默认透明背景；选「不透明」后透明 PNG 被白底填充', async () => {
  const { launched, w, dir } = await openImageFixture(TRANSPARENT_PNG)
  try {
    const background = await openImageGeneral(w)
    // 旧模板没有 backgroundTransparent 字段时，图片也按「透明」显示（默认值）。
    await expect(background).toHaveValue('transparent')
    // 透明图片叠在黑矩形上：黑矩形完整可见。
    await expect.poll(() => darkPixels(w)).toBeGreaterThan(1000)

    await background.selectOption('opaque')
    await w.locator('[data-testid="object-props-ok"]').click()
    await expect(w.locator('[data-testid="object-props-dialog"]')).toHaveCount(0, { timeout: 10_000 })
    // 选「不透明」后透明像素被白色填满，黑矩形被盖住。
    await expect.poll(() => darkPixels(w)).toBe(0)
  } finally {
    await launched.close()
    await rm(dir, { recursive: true, force: true })
  }
})

test('普通白底图片选「透明」后抠掉背景', async () => {
  const { launched, w, dir } = await openImageFixture(WHITE_PNG, false)
  try {
    const background = await openImageGeneral(w)
    await expect(background).toHaveValue('opaque')
    // 不透明：白底图片把黑矩形完全盖住。
    await expect.poll(() => darkPixels(w)).toBe(0)

    await background.selectOption('transparent')
    await w.locator('[data-testid="object-props-ok"]').click()
    await expect(w.locator('[data-testid="object-props-dialog"]')).toHaveCount(0, { timeout: 10_000 })
    // 透明：四角同色的白底被抠掉，黑矩形重新露出（中心的红块不受影响）。
    await expect.poll(() => darkPixels(w)).toBeGreaterThan(1000)
  } finally {
    await launched.close()
    await rm(dir, { recursive: true, force: true })
  }
})

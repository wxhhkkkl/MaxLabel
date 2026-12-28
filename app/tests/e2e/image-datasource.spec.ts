import { test, expect } from '@playwright/test'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { launchApp, openFixture } from './fixtures/electron-app'

const TRANSPARENT_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAYAAADED76LAAAAD0lEQVR4nGNgGAUMDAwMAAEIAAGRKR9tAAAAAElFTkSuQmCC'

test('目录中的图片按自然顺序循环显示在打印预览', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-image-folder-'))
  const template = join(dir, 'folder.msdx')
  await writeFile(template, JSON.stringify({
    format: 'maxlabel-msdx', version: 3, app: 'MaxLabel',
    doc: { version: 3, name: '目录图片', widthMm: 50, heightMm: 30, objects: [{
      id: 'pic', type: 'image', x: 4, y: 4, w: 20, h: 20, rotation: 0, src: TRANSPARENT_PNG, imgType: 'embed'
    }] }
  }))
  const launched = await launchApp({ MAXLABEL_OPEN_PATH: template })
  const w = launched.window
  try {
    await openFixture(w)
    for (const [index, name] of ['1.png', '2.PNG', '10.png'].entries()) {
      const png = await w.evaluate(n => {
        const canvas = document.createElement('canvas')
        canvas.width = canvas.height = 40
        canvas.getContext('2d')!.fillRect(0, 0, n * 10, 40)
        return canvas.toDataURL().split(',')[1]
      }, index + 1)
      await writeFile(join(dir, name), Buffer.from(png, 'base64'))
    }
    await launched.app.evaluate(({ dialog }, folder) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] })
    }, dir)
    await w.locator('[data-testid="layer-object-row"][data-object-id="pic"]').click()
    await w.keyboard.press('Alt+Enter')
    await w.getByTestId('image-type').selectOption('directory')
    await w.getByTestId('image-browse').click()
    await expect(w.getByTestId('image-path')).toHaveValue(dir)
    const result = await w.evaluate(path => window.maxlabel.listDirectoryImages(path), dir)
    expect(result.paths).toEqual(['1.png', '2.PNG', '10.png'].map(name => join(dir, name)))
    await w.getByTestId('object-props-ok').click()
    await w.locator('[data-testid="toolbar"] [title="打印"]').click()
    await w.getByTestId('print-dialog-count').fill('4')
    const opening = launched.app.waitForEvent('window')
    await w.getByTestId('print-dialog-preview').click()
    const preview = await opening
    const pages: Buffer[] = []
    for (let i = 0; i < 4; i++) {
      if (i) await preview.locator('#pnext').click()
      await expect(preview.locator('#ppage')).toHaveText((i + 1) + '/4')
      const image = preview.locator('.page img').nth(i)
      await expect.poll(() => image.evaluate(el => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
      pages.push(await image.screenshot())
    }
    expect(new Set(pages.map(p => p.toString('base64'))).size).toBe(3)
    expect(pages[0].equals(pages[3])).toBe(true)
  } finally {
    await launched.close()
    await rm(dir, { recursive: true, force: true })
  }
})

test('图片选择数据源图片后出现数据源页，文件地址由数据源确定并保存', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-image-datasource-'))
  const template = join(dir, 'image-source.msdx')
  await writeFile(template, JSON.stringify({
    format: 'maxlabel-msdx',
    version: 3,
    app: 'MaxLabel',
    doc: {
      version: 3,
      name: '数据源图片',
      widthMm: 50,
      heightMm: 30,
      objects: [{
        id: 'pic', type: 'image', x: 4, y: 4, w: 20, h: 20, rotation: 0,
        src: TRANSPARENT_PNG, imgType: 'embed'
      }]
    }
  }), 'utf8')

  const launched = await launchApp({ MAXLABEL_OPEN_PATH: template })
  const w = launched.window
  try {
    await openFixture(w)
    const row = w.locator('[data-testid="layer-object-row"][data-object-id="pic"]')
    await expect(row).toHaveCount(1, { timeout: 10_000 })
    await row.click()
    await w.keyboard.press('Alt+Enter')
    await w.locator('[data-testid="object-props-dialog"]').waitFor({ timeout: 10_000 })

    // 嵌入图片没有数据源页。
    await expect(w.locator('[data-testid="object-props-tab-datasource"]')).toHaveCount(0)
    await w.locator('[data-testid="image-type"]').selectOption('datasource')

    // 选择数据源图片后自动出现并切到「数据源」页，显示数据源选框。
    await expect(w.locator('[data-testid="object-props-tab-datasource"]')).toBeVisible()
    await expect(w.locator('[data-testid="barcode-source-page"]')).toBeVisible()
    await expect(w.locator('[data-testid="source-kind-select"]')).toHaveValue('constant')
    await expect(w.locator('[data-testid="image-browse"]')).toHaveCount(0)

    await w.locator('[data-testid="constant-source-value"]').fill('C:\\cards\\aaa.jpg')

    // 图片页地址由数据源确定（只读显示），不能再手工填写文件名。
    await w.locator('[data-testid="object-props-tab-image"]').click()
    await expect(w.locator('[data-testid="image-path"]')).toHaveCount(0)
    await expect(w.locator('[data-testid="image-datasource-path"]')).toHaveText('C:\\cards\\aaa.jpg')

    await w.locator('[data-testid="object-props-ok"]').click()
    await w.locator('[data-testid="object-props-dialog"]').waitFor({ state: 'hidden', timeout: 10_000 })

    // 重新打开：数据源与文件地址都保留。
    await w.keyboard.press('Alt+Enter')
    await w.locator('[data-testid="object-props-dialog"]').waitFor({ timeout: 10_000 })
    await expect(w.locator('[data-testid="image-type"]')).toHaveValue('datasource')
    await w.locator('[data-testid="object-props-tab-datasource"]').click()
    await expect(w.locator('[data-testid="constant-source-value"]')).toHaveValue('C:\\cards\\aaa.jpg')
  } finally {
    await launched.close()
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
})

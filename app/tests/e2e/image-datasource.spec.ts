import { test, expect } from '@playwright/test'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { launchApp, openFixture } from './fixtures/electron-app'

const TRANSPARENT_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAYAAADED76LAAAAD0lEQVR4nGNgGAUMDAwMAAEIAAGRKR9tAAAAAElFTkSuQmCC'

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

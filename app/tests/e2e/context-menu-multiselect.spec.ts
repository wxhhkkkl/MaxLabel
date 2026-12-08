import { expect, test } from '@playwright/test'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launchApp, openFixture } from './fixtures/electron-app'

// 1×1 透明 PNG：足够让图片对象在编辑器里加载并参与选中/组合。
const IMAGE_SRC = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='

function doc(): string {
  return JSON.stringify({
    format: 'maxlabel-msdx',
    version: 3,
    app: 'MaxLabel',
    doc: {
      version: 3,
      name: '图片条码组合',
      widthMm: 60,
      heightMm: 40,
      layout: { rows: 1, cols: 1 },
      objects: [
        { id: 'img-1', type: 'image', x: 2, y: 2, w: 40, h: 30, rotation: 0, src: IMAGE_SRC, imageFit: 'fit' },
        {
          id: 'bar-1', type: 'barcode', x: 45, y: 5, w: 12, h: 13, rotation: 0,
          symbology: 'code128', showText: true, fontFamily: 'Arial', fontSize: 2.82,
          bold: false, italic: false, underline: false, strikeout: false, reverse: false,
          fontWidthScale: 1, charSpacing: 0, color: '#000000',
          source: { kind: 'constant', value: '1234567890' }
        }
      ]
    }
  })
}

test('多选后右键选中项不会丢掉其它对象，仍可组合图片和条码', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-group-'))
  const path = join(dir, 'group.msdx')
  await writeFile(path, doc(), 'utf8')
  const launched = await launchApp({ MAXLABEL_OPEN_PATH: path })
  const w = launched.window
  try {
    await openFixture(w)
    const canvas = w.locator('canvas').first()
    await canvas.click({ position: { x: 260, y: 200 }, force: true })
    await w.keyboard.press('Control+A')
    await expect
      .poll(async () => JSON.parse((await w.locator('[data-testid="label-editor-view"]').getAttribute('data-active-fabric-selection')) ?? '{"ids":[]}').ids.length)
      .toBe(2)

    // 右键点到图片（画布中心），不能把 ActiveSelection 收缩成单选。
    const box = (await canvas.boundingBox())!
    await w.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { button: 'right' })
    await expect(w.locator('[data-menu-item="组合(G)"]')).toBeVisible()
    await w.locator('[data-menu-item="组合(G)"]').click()
    await expect(w.locator('[data-testid="status-bar"]')).toHaveAttribute('title', /已组合 2 个对象/)
  } finally {
    await launched.close()
  }
})

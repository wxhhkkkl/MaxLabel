import { expect, test } from '@playwright/test'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { deflateSync } from 'node:zlib'
import { launchApp, openFixture } from './fixtures/electron-app'

/** 生成 24 位未压缩 BMP：33.6MB > 32MB 普通上限，但像素数 11.76M < 40MP 限制。 */
function largeBmp(): Buffer {
  const width = 4200
  const height = 2800
  const stride = Math.ceil((width * 3) / 4) * 4
  const dataSize = stride * height
  const buf = Buffer.alloc(54 + dataSize)
  buf.write('BM', 0, 'ascii')
  buf.writeUInt32LE(54 + dataSize, 2)
  buf.writeUInt32LE(54, 10)
  buf.writeUInt32LE(40, 14)
  buf.writeInt32LE(width, 18)
  buf.writeInt32LE(height, 22)
  buf.writeUInt16LE(1, 26)
  buf.writeUInt16LE(24, 28)
  buf.writeUInt32LE(dataSize, 34)
  // 全 0 像素（黑色）；zlib 后很小。
  return buf
}

test('打开模板时解压超过 32MB 的内嵌 BMP 图片仍可显示', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-lsdx-large-img-'))
  const path = join(dir, 'large-image.lsdx')
  const bmp = largeBmp()
  const compressed = deflateSync(bmp).toString('base64')
  await writeFile(path, `<labelshopdocument version="1.5"><labelform>
    <label width="10000" height="6000" rows="1" cols="1" rowgap="0" colgap="0"/>
    <labelobjects><drawobj type="drawpicture" id="1" left="500" top="500" right="3500" bottom="2500" rotation="none">
      <picture type="0" scale="1" keep="1" srcwidth="43783" srcheight="31270" onerr="3" compress="2">${compressed}</picture>
    </drawobj></labelobjects>
  </labelform></labelshopdocument>`, 'utf8')

  const launched = await launchApp({ MAXLABEL_OPEN_PATH: path })
  const w = launched.window
  try {
    await openFixture(w)
    let warningText = ''
    for (let i = 0; i < 30; i++) {
      await w.waitForTimeout(400)
      const ok = w.getByRole('button', { name: '知道了' })
      if (await ok.count()) {
        warningText = await w.locator('body').innerText()
        await ok.click()
      }
      if (await w.locator('[data-testid="layer-object-row"]').count()) break
    }
    await expect(w.locator('[data-testid="layer-object-row"][data-object-type="image"]')).toHaveCount(1, { timeout: 10_000 })
    expect(warningText).not.toContain('图像数据解码失败')
  } finally {
    await launched.close()
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
})

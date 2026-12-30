import { test, expect } from '@playwright/test'
import { launchApp } from './fixtures/electron-app'

/** 「打印标签边框」不记忆上次勾选：打开打印对话框时始终默认不勾选。 */
test('打印标签边框默认不勾选，其它高级打印选项仍恢复', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await w.evaluate(() => {
      localStorage.setItem('maxlabel.print-advanced.v1', JSON.stringify({ printBorder: true, updateSerial: true }))
    })
    await w.reload()
    await w.locator('[data-testid="start-page"]').waitFor({ timeout: 15_000 })
    await w.locator('[data-testid="toolbar"] button[title="新建标签模版"]').click()
    await w.locator('[data-testid="new-label-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="new-label-select"]').click()
    await expect(w.locator('[data-testid="toolbar"]')).toBeVisible({ timeout: 10_000 })

    await w.locator('[data-testid="toolbar"] button[title="打印"]').click()
    await w.locator('[data-testid="print-dialog"]').waitFor({ timeout: 10_000 })
    await expect(w.locator('[data-testid="print-option-border"]')).not.toBeChecked()
    // 只重置边框；其它高级选项仍按偏好恢复。
    await expect(w.locator('[data-testid="print-option-update-vars"]')).toBeChecked()
    await w.getByTestId('print-option-border').check()
    await w.getByTestId('border-settings').click()
    await expect(w.locator('#border-width')).toHaveValue('0.25')
    await expect(w.locator('#border-inset')).toHaveValue('0.5')
    await w.locator('#border-width').fill('0.6')
    await w.locator('#border-inset').fill('1')
    await w.getByTestId('border-dialog').locator('button[type=submit]').click()
    await expect(w.getByTestId('print-option-border')).toBeChecked()
    const opening = launched.app.waitForEvent('window', { timeout: 15000 })
    await w.getByTestId('print-dialog-preview').click()
    const preview = await opening
    const image = preview.locator('.page img').first()
    await expect.poll(() => image.evaluate(el => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
    const url = await image.evaluate(el => (el as HTMLImageElement).src)
    const edges = await launched.app.evaluate(({ nativeImage }, url) => {
      const path = decodeURIComponent(new URL(url).pathname).replace(/^\/([A-Za-z]:)/, '$1')
      const page = nativeImage.createFromPath(path)
      const { width, height } = page.getSize()
      const pixels = page.toBitmap()
      let left = width, right = -1, top = height, bottom = -1
      for (let i = 0; i < width * height; i++) if (pixels[i * 4] < 128) {
        left = Math.min(left, i % width); right = Math.max(right, i % width)
        top = Math.min(top, Math.floor(i / width)); bottom = Math.max(bottom, Math.floor(i / width))
      }
      const dark = (x: number, y: number) => pixels[4 * (y * width + x)] < 128
      // The default stock may have several columns, with only the first occupied.
      const row = Array.from({ length: width }, (_, x) => dark(x, Math.floor((top + bottom) / 2)))
      const col = Array.from({ length: height }, (_, y) => dark(Math.floor((left + right) / 2), y))
      return [left > 0 && top > 0 && right < width - 1 && bottom < height - 1, ...[row, col].map(line => line.filter((ink, i) => ink && !line[i - 1]).length)]
    }, url)
    expect(edges).toEqual([true, 2, 2])
  } finally {
    await launched.close()
  }
})

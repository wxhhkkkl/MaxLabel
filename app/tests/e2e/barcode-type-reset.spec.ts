import { test, expect } from '@playwright/test'
import { launchApp } from './fixtures/electron-app'

test('切换条码类型时清空上一个码制的设置，恢复新码制默认值', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await w.locator('[data-testid="toolbar"] button[title="新建标签模版"]').click()
    await w.locator('[data-testid="new-label-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="new-label-select"]').click()
    await w.locator('[data-testid="toolbar"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-tool="barcode"]').click()
    const canvas = w.locator('canvas').first()
    for (let attempt = 0; attempt < 3; attempt++) {
      await canvas.click({ position: { x: 300, y: 240 }, force: true })
      await w.waitForTimeout(500)
      if (await w.locator('[data-active-fabric-transform]').count()) break
    }
    await w.keyboard.press('Alt+Enter')
    await w.locator('[data-testid="object-props-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="object-props-tab-barcode"]').click()

    // 在 Code128 上改一个公共项（X）和一个专属项（GS1）。
    await w.locator('[data-testid="barcode-x-size"]').selectOption('19.70 mil')
    const code128Gs1 = w.locator('label').filter({ hasText: 'GS1/EAN 128' }).locator('input[type="checkbox"]')
    await code128Gs1.check()
    await expect(code128Gs1).toBeChecked()

    // 切到 Data Matrix：X 回默认 10mil，Code128 的 GS1 不跟着过来。
    await w.locator('[data-testid="barcode-symbology"]').selectOption('datamatrix')
    await w.waitForTimeout(400)
    expect(parseFloat(await w.locator('[data-testid="barcode-x-size"]').inputValue())).toBeCloseTo(10, 0)
    await expect(w.locator('[data-testid="barcode-gs1"]')).not.toBeChecked()
    // 2D 默认不显示供人识读文字。
    await w.locator('[data-testid="object-props-tab-general"]').click()
    await expect(w.locator('[data-testid="barcode-show-text"]')).not.toBeChecked()
    await w.locator('[data-testid="object-props-tab-barcode"]').click()

    // 切到 Code 39：一维码默认显示 HRI，条宽比回 2.00。
    await w.locator('[data-testid="barcode-symbology"]').selectOption('code39')
    await w.waitForTimeout(400)
    await w.locator('[data-testid="object-props-tab-general"]').click()
    await expect(w.locator('[data-testid="barcode-show-text"]')).toBeChecked()
    await w.locator('[data-testid="object-props-tab-barcode"]').click()
    await expect(w.locator('[data-testid="barcode-w2n"]')).toHaveValue('2')
    expect(parseFloat(await w.locator('[data-testid="barcode-x-size"]').inputValue())).toBeCloseTo(10, 0)

    // 切到 PDF 417：条宽比回它自己的默认 3X，行列/纠错回「自动」。
    await w.locator('[data-testid="barcode-symbology"]').selectOption('pdf417')
    await w.waitForTimeout(400)
    await expect(w.locator('[data-testid="barcode-w2n"]')).toHaveValue('3')
    await expect(w.locator('[data-testid="pdf417-rows"]')).toHaveValue('自动')
    await expect(w.locator('[data-testid="pdf417-columns"]')).toHaveValue('自动')
    await expect(w.locator('[data-testid="pdf417-eclevel"]')).toHaveValue('auto')
    expect(parseFloat(await w.locator('[data-testid="barcode-x-size"]').inputValue())).toBeCloseTo(10, 0)
  } finally {
    await launched.close()
  }
})

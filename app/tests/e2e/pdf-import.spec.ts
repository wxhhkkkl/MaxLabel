import { join } from 'node:path'
import { test, expect } from '@playwright/test'
import { appRoot, launchApp } from './fixtures/electron-app'

/**
 * PDF 导入：工具栏「PDF 导入」→ 选择文件 → 选页/预览 → 作为图片对象等比放进标签。
 * 页面尺寸 200×100pt = 70.56×35.28mm；默认标签 40×30mm，按宽度缩放后为 40×20mm。
 */
test('PDF 页面作为图片导入当前标签', async () => {
  const pdfPath = join(appRoot, 'fixtures', 'pdf', 'sample-3pages.pdf')
  const launched = await launchApp({ MAXLABEL_PICK_PATH: pdfPath })
  const w = launched.window
  try {
    await w.locator('[data-testid="toolbar"] button[title="新建标签模版"]').click()
    await w.locator('[data-testid="new-label-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="new-label-select"]').click()
    await expect(w.locator('[data-testid="toolbar"]')).toBeVisible({ timeout: 10_000 })

    const pdfButton = w.locator('[data-testid="toolbar-import-pdf"]')
    await expect(pdfButton).toBeVisible()
    await pdfButton.click()

    await w.locator('[data-testid="pdf-import-dialog"]').waitFor({ timeout: 15_000 })
    const select = w.locator('[data-testid="pdf-page-select"]')
    await expect(select.locator('option')).toHaveCount(3)
    await expect(w.locator('[data-testid="pdf-page-size"]')).toHaveText('70.6 × 35.3 mm')
    await select.selectOption('2')
    await expect(w.locator('[data-testid="pdf-page-preview"]')).toBeVisible()

    await w.locator('[data-testid="pdf-import-confirm"]').click()
    await expect(w.locator('[data-testid="pdf-import-dialog"]')).toHaveCount(0)
    await expect(w.locator('[data-testid="status-message"]')).toContainText('已导入 PDF 第 2 页')

    const row = w.locator('[data-testid="layer-object-row"][data-object-type="image"]')
    await expect(row).toHaveCount(1)
    // 等比放到 40×30mm 标签：宽铺满 40mm，高 40 × 100/200 = 20mm。
    expect(Number(await row.getAttribute('data-object-w'))).toBeCloseTo(40, 1)
    expect(Number(await row.getAttribute('data-object-h'))).toBeCloseTo(20, 1)
  } finally {
    await launched.close()
  }
})

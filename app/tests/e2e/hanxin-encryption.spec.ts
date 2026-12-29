import { test, expect } from '@playwright/test'
import { launchApp } from './fixtures/electron-app'

test('新建汉信码密钥、扫码解密、应用到条码并预览', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await w.locator('[data-testid="toolbar"] button[title="新建标签模版"]').click()
    await w.getByTestId('new-label-select').click()
    await w.locator('[data-tool="barcode"]').click()
    await w.locator('canvas').first().click({ position: { x: 300, y: 240 }, force: true })
    const row = w.getByTestId('layer-object-row').first()
    await expect(row).toBeVisible()
    if (await row.getAttribute('data-selected') !== 'true') await row.click()
    await w.keyboard.press('Alt+Enter')
    await w.getByTestId('object-props-tab-barcode').click()
    await w.getByTestId('barcode-symbology').selectOption('hanxin')
    await w.getByTestId('hx-enable').click()
    const panel = w.getByTestId('hx-manager')
    await expect(panel).toBeVisible()
    // 全局 * { margin: 0 } 会把原生 <dialog> 的居中 margin 清零，导致面板贴左上角。
    const viewport = await w.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }))
    const box = (await panel.boundingBox())!
    expect(Math.abs(box.x + box.width / 2 - viewport.width / 2)).toBeLessThan(2)
    expect(Math.abs(box.y + box.height / 2 - viewport.height / 2)).toBeLessThan(2)
    await w.getByTestId('hx-name').fill('测试密钥')
    await panel.getByText('生成密钥', { exact: true }).click()
    await expect(panel.getByRole('status')).toContainText('已生成')
    await panel.getByText('扫码与加解密测试').click()
    await w.getByTestId('hx-plain').fill('生产批号-001')
    await panel.getByText('加密到上方').click()
    await expect(w.getByTestId('hx-scan')).toHaveValue(/^ML1\./)
    await w.getByTestId('hx-plain').fill('')
    await w.getByTestId('hx-scan').press('Enter')
    await expect(w.getByTestId('hx-plain')).toHaveValue('生产批号-001')
    await panel.getByText('使用此密钥').click()
    await expect(w.getByTestId('hx-enable')).toBeChecked()
    await w.getByTestId('hanxin-eclevel').selectOption('2')
    await expect(w.locator('.hx-options')).toContainText('模块')
    await w.getByTestId('object-props-ok').click()
    await w.getByTestId('object-props-dialog').waitFor({ state: 'hidden' })
    await w.keyboard.press('Alt+Enter')
    await w.getByTestId('object-props-tab-barcode').click()
    await expect(w.getByTestId('hx-enable')).toBeChecked()
    await w.getByTestId('object-props-ok').click()
    const opening = launched.app.waitForEvent('window', { timeout: 15000 })
    await w.locator('[title="打印预览"]').click()
    const preview = await opening
    await expect.poll(() => preview.locator('.page img').first().evaluate(el => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
  } finally { await launched.close() }
})

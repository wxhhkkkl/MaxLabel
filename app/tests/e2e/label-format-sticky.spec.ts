import { test, expect, type Page } from '@playwright/test'
import { launchApp } from './fixtures/electron-app'

/**
 * 「新建标签」的介质由目标打印机类别决定（对齐真机 probe-09 / round-105）：
 * - Windows 页式打印机（激光/喷墨/PDF）→ 平张；
 * - 其余 Windows 驱动打印机（含认不出的标签机）默认 → 卷筒；
 * - 内置 LabelShop 打印机 → 卷筒。
 * 页面设置（左空/上空等）仍记住上次确认的值。
 */

async function openNewLabel(page: Page): Promise<void> {
  await page.locator('[data-testid="toolbar"] button[title="新建标签模版"]').click()
  await page.locator('[data-testid="new-label-dialog"]').waitFor({ timeout: 10_000 })
}

async function createSheetLabel(page: Page): Promise<void> {
  await openNewLabel(page)
  await page.waitForTimeout(1200)
  await page.locator('[data-testid="new-label-printer"]').selectOption('Microsoft Print to PDF')
  await expect(page.locator('[data-testid="new-label-media-sheet"]')).toBeChecked()
  await page.locator('[data-testid="new-label-select"]').click()
  await expect(page.locator('[data-testid="toolbar"]')).toBeVisible({ timeout: 10_000 })
}

test('选择普通 Windows 页式打印机后自动切到平张介质', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await openNewLabel(w)
    await w.waitForTimeout(1200)
    await w.locator('[data-testid="new-label-printer"]').selectOption('Microsoft Print to PDF')
    await expect(w.locator('[data-testid="new-label-media-sheet"]')).toBeChecked()
    await expect(w.locator('[data-testid="new-label-media-roll"]')).not.toBeChecked()
    // 用户仍可手动切回卷筒
    await w.locator('[data-testid="new-label-media-roll"]').check()
    await expect(w.locator('[data-testid="new-label-media-roll"]')).toBeChecked()
  } finally {
    await launched.close()
  }
})

test('切换到内置标签打印机后自动回到卷筒介质', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await openNewLabel(w)
    await w.waitForTimeout(1200)
    // 先选页式打印机 → 平张
    await w.locator('[data-testid="new-label-printer"]').selectOption('Microsoft Print to PDF')
    await expect(w.locator('[data-testid="new-label-media-sheet"]')).toBeChecked()

    // 装一台内置标签机，选中后介质按打印机类别切回卷筒
    await w.locator('[data-testid="new-label-install"]').click()
    await expect(w.locator('[data-testid="printer-install-dialog"]')).toBeVisible({ timeout: 10_000 })
    await w.locator('[data-testid="printer-install-row"]').first().click()
    await w.locator('[data-testid="printer-install-submit"]').click()
    await w.locator('[data-testid="printer-install-back"]').click()
    await expect(w.locator('[data-testid="new-label-dialog"]')).toBeVisible({ timeout: 10_000 })
    await w.waitForTimeout(800)
    await w.locator('[data-testid="new-label-printer"]').selectOption({ label: 'Gprinter GPL-N (203 dpi)' })
    await expect(w.locator('[data-testid="new-label-media-roll"]')).toBeChecked()
    await expect(w.locator('[data-testid="new-label-media-sheet"]')).not.toBeChecked()
  } finally {
    await launched.close()
  }
})

test('标签格式设置里切换到卷筒打印机后自动选中卷筒标签', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await createSheetLabel(w)

    // 打开当前标签的「标签格式设置」
    await w.locator('canvas').first().dblclick({ position: { x: 500, y: 300 }, force: true })
    const dialog = w.locator('[data-testid="new-label-dialog"]')
    await expect(dialog).toHaveAttribute('aria-label', '标签格式设置', { timeout: 10_000 })
    await expect(w.locator('[data-testid="new-label-media-sheet"]')).toBeChecked()

    // 装一台卷筒标签机（内置 Gprinter），返回后选中它
    await w.locator('[data-testid="new-label-install"]').click()
    await expect(w.locator('[data-testid="printer-install-dialog"]')).toBeVisible({ timeout: 10_000 })
    await w.locator('[data-testid="printer-install-row"]').first().click()
    await w.locator('[data-testid="printer-install-submit"]').click()
    await w.locator('[data-testid="printer-install-back"]').click()
    await expect(dialog).toBeVisible({ timeout: 10_000 })
    await w.waitForTimeout(800)

    await w.locator('[data-testid="new-label-printer"]').selectOption({ label: 'Gprinter GPL-N (203 dpi)' })
    await expect(w.locator('[data-testid="new-label-media-roll"]')).toBeChecked()
    await expect(w.locator('[data-testid="new-label-media-sheet"]')).not.toBeChecked()
  } finally {
    await launched.close()
  }
})

test('换到默认介质不同的打印机后，预览图跟随打印机的默认介质格式', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await createSheetLabel(w)
    // 重开新建标签：记住上次平张格式，当前打印机是平张的 PDF 打印机
    await openNewLabel(w)
    await w.waitForTimeout(800)
    await expect(w.locator('[data-testid="new-label-media-sheet"]')).toBeChecked()

    // 从对话框里安装一台卷筒标签打印机并返回：目标打印机变为卷筒
    await w.locator('[data-testid="new-label-install"]').click()
    await expect(w.locator('[data-testid="printer-install-dialog"]')).toBeVisible({ timeout: 10_000 })
    await w.locator('[data-testid="printer-install-row"]').first().click()
    await w.locator('[data-testid="printer-install-submit"]').click()
    // 等安装把默认打印机偏好写成刚装的标签机，再返回对话框
    await expect.poll(() => w.evaluate(() => localStorage.getItem('maxlabel.defaultPrinter') ?? ''))
      .not.toContain('Microsoft Print to PDF')
    await w.locator('[data-testid="printer-install-back"]').click()
    await expect(w.locator('[data-testid="new-label-dialog"]')).toBeVisible({ timeout: 10_000 })
    await w.waitForTimeout(800)

    // 介质切到卷筒，预览也应回到卷筒默认格式（40×30 双列单行、纸宽 85），
    // 而不是把上次平张格式的行列/间距带过来。
    await expect(w.locator('[data-testid="new-label-media-roll"]')).toBeChecked()
    await expect(w.locator('[data-testid="new-label-param-cols"]')).toHaveValue('2')
    await expect(w.locator('[data-testid="new-label-param-rows"]')).toHaveValue('1')
    await expect(w.locator('[data-testid="new-label-preview-number"]')).toHaveCount(2)
    await expect(w.locator('[data-testid="new-label-roll-label"]')).toHaveCount(2)
    await expect(w.locator('[data-testid="new-label-sheet-info"]')).toContainText('85')

    // 直接在弹窗里换回页式打印机：预览同样切回平张默认格式（A4、8 枚标签）
    await w.locator('[data-testid="new-label-printer"]').selectOption('Microsoft Print to PDF')
    await expect(w.locator('[data-testid="new-label-media-sheet"]')).toBeChecked()
    await expect(w.locator('[data-testid="new-label-preview-paper"]')).toHaveAttribute('data-paper-width-mm', '210')
    await expect(w.locator('[data-testid="new-label-preview-paper"]')).toHaveAttribute('data-paper-height-mm', '297')
    await expect(w.locator('[data-testid="new-label-preview-number"]')).toHaveCount(8)
  } finally {
    await launched.close()
  }
})

test('重开新建标签时按已保存打印机类别恢复介质，并记住页面设置', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await openNewLabel(w)
    // 选一台真实队列，避免依赖本机默认打印机
    const printer = w.locator('[data-testid="new-label-printer"]')
    await w.waitForTimeout(1200)
    await printer.selectOption('Microsoft Print to PDF')
    // 页式打印机 → 平张
    await expect(w.locator('[data-testid="new-label-media-sheet"]')).toBeChecked()
    await w.locator('[data-testid="new-label-advanced-toggle"]').click()
    await w.locator('[data-testid="new-label-page-left"]').fill('2.5')
    await w.locator('[data-testid="new-label-page-top"]').fill('1.5')
    await w.locator('[data-testid="new-label-select"]').click()
    await expect(w.locator('[data-testid="new-label-dialog"]')).toHaveCount(0, { timeout: 10_000 })

    await openNewLabel(w)
    // 保存的打印机是页式打印机，重开仍按平张；页面设置照旧记住
    await expect(w.locator('[data-testid="new-label-media-sheet"]')).toBeChecked()
    await expect(w.locator('[data-testid="new-label-media-roll"]')).not.toBeChecked()
    await w.locator('[data-testid="new-label-advanced-toggle"]').click()
    await expect(w.locator('[data-testid="new-label-page-left"]')).toHaveValue('2.5')
    await expect(w.locator('[data-testid="new-label-page-top"]')).toHaveValue('1.5')
  } finally {
    await launched.close()
  }
})

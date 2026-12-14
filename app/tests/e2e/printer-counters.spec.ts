import { test, expect } from '@playwright/test'
import { launchApp, makeFixtureTemplate, openFixture, openPrinterSettingsFromPrintDialog } from './fixtures/electron-app'

/**
 * 打印机设置里的「设备计数器」：驱动端口读不到设备值时，
 * 必须显示本软件累计并说明原因，不能假装读到了设备终身计数。
 */
test('printer settings shows counters and explains unsupported ports', async () => {
  const fixture = await makeFixtureTemplate()
  const launched = await launchApp({ MAXLABEL_OPEN_PATH: fixture.path }, { seedInstalledPrinters: ['ls-001'] })
  const w = launched.window
  try {
    await w.locator('[data-testid="start-page"]').waitFor({ timeout: 15_000 })
    await openFixture(w)
    await w.locator('[data-testid="print-dock"]').waitFor({ timeout: 15_000 })
    await openPrinterSettingsFromPrintDialog(w)

    await expect(w.locator('[data-testid="printer-counters"]')).toBeVisible()
    // E2E 用内置直连打印机进入应用设置页；计数器「不支持读取」的场景要驱动端口，这里在草稿里切回去。
    await w.locator('[data-testid="printer-settings-port-tab"]').click()
    await w.locator('[data-testid="printer-port-type"]').selectOption('driver')
    await w.locator('[data-testid="printer-settings-prefs-tab"]').click()
    await w.locator('[data-testid="printer-counter-read"]').click()
    await expect(w.locator('[data-testid="printer-counter-local"]')).toBeVisible({ timeout: 10_000 })
    await expect(w.locator('[data-testid="printer-counter-notes"]')).toContainText('不支持')
  } finally {
    await launched.close()
  }
})

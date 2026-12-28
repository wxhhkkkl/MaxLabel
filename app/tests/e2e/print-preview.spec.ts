import { rm } from 'node:fs/promises'
import { test, expect } from '@playwright/test'
import { launchApp, makeFixtureTemplate, openFixture } from './fixtures/electron-app'

test('opens the print preview window and renders one page', async () => {
  const fixture = await makeFixtureTemplate()
  const launched = await launchApp({ MAXLABEL_OPEN_PATH: fixture.path })
  try {
    await openFixture(launched.window)

    const previewPromise = launched.app.waitForEvent('window', { timeout: 15_000 })
    await launched.window.locator('[title="打印预览"]').click()
    const preview = await previewPromise
    await preview.waitForLoadState('domcontentloaded')

    await expect(preview.locator('#ppage')).toHaveText('1/1', { timeout: 15_000 })
    const image = preview.locator('.page img').first()
    await expect
      .poll(() => image.evaluate((element) => (element as HTMLImageElement).naturalWidth), { timeout: 15_000 })
      .toBeGreaterThan(0)

    const closed = preview.waitForEvent('close', { timeout: 10_000 })
    await preview.locator('#pclose').click()
    await closed
  } finally {
    await launched.close()
    await rm(fixture.dir, { recursive: true, force: true }).catch(() => undefined)
  }
})

test('loads later preview pages on demand when navigating', async () => {
  const fixture = await makeFixtureTemplate()
  const launched = await launchApp({ MAXLABEL_OPEN_PATH: fixture.path })
  try {
    const w = launched.window
    await openFixture(w)
    await w.locator('[data-testid="toolbar"] [title="打印"]').click()
    await w.locator('[data-testid="print-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="print-dialog-count"]').fill('3')
    const opening = launched.app.waitForEvent('window', { timeout: 15_000 })
    await w.locator('[data-testid="print-dialog-preview"]').click()
    const preview = await opening
    await preview.waitForLoadState('domcontentloaded')
    await expect(preview.locator('#ppage')).toHaveText('1/3', { timeout: 15_000 })
    const first = preview.locator('.page').nth(0).locator('img')
    await expect.poll(() => first.evaluate((element) => (element as HTMLImageElement).naturalWidth), { timeout: 15_000 }).toBeGreaterThan(0)
    const second = preview.locator('.page').nth(1).locator('img')
    expect(await second.evaluate((element) => (element as HTMLImageElement).getAttribute('src'))).toBeNull()

    await preview.locator('#pnext').click()
    await expect(preview.locator('#ppage')).toHaveText('2/3')
    await expect.poll(() => second.evaluate((element) => (element as HTMLImageElement).naturalWidth), { timeout: 15_000 }).toBeGreaterThan(0)
    expect(await second.evaluate((element) => (element as HTMLImageElement).src)).toContain('p1.png')

    await preview.locator('#pprev').click()
    await expect(preview.locator('#ppage')).toHaveText('1/3')
    const closed = preview.waitForEvent('close', { timeout: 10_000 })
    await preview.locator('#pclose').click()
    await closed
  } finally {
    await launched.close()
    await rm(fixture.dir, { recursive: true, force: true }).catch(() => undefined)
  }
})

test('omits objects marked 不打印输出 by default', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await w.locator('[data-testid="toolbar"] button[title="新建标签模版"]').click()
    await w.locator('[data-testid="new-label-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="new-label-spec-mode"]').selectOption('custom')
    await w.locator('[data-testid="new-label-param-width"]').fill('100')
    await w.locator('[data-testid="new-label-param-height"]').fill('70')
    await w.locator('[data-testid="new-label-select"]').click()
    await expect(w.locator('[data-testid="toolbar"]')).toBeVisible({ timeout: 10_000 })

    const canvas = w.locator('canvas').first()
    await w.locator('[data-tool="text"]').click()
    await canvas.click({ position: { x: 300, y: 280 }, force: true })
    await w.waitForTimeout(200)
    await w.keyboard.press('Alt+Enter')
    const props = w.locator('[data-testid="object-props-dialog"]')
    await expect(props).toBeVisible({ timeout: 10_000 })
    await w.locator('[data-testid="object-props-tab-general"]').click()
    await props.locator('input[data-access-suffix="(N)"]').check()
    await w.locator('[data-testid="object-props-ok"]').click()
    await expect(props).toHaveCount(0, { timeout: 10_000 })

    const opening = launched.app.waitForEvent('window', { timeout: 20_000 })
    await w.locator('[title="打印预览"]').click()
    const preview = await opening
    await preview.waitForLoadState('domcontentloaded')
    await expect(preview.locator('#ppage')).toHaveText('1/1', { timeout: 20_000 })
    const image = preview.locator('.page img').first()
    await expect.poll(() => image.evaluate((element) => (element as HTMLImageElement).naturalWidth), { timeout: 15_000 }).toBeGreaterThan(0)
    const src = await image.evaluate((element) => (element as HTMLImageElement).src)

    // 页面应是一张纯白图：对象标记了「不打印输出」，预览里不能再出现它。
    const darkPixels = await launched.app.evaluate(({ nativeImage }, url) => {
      const path = decodeURIComponent(new URL(url).pathname).replace(/^\/([A-Za-z]:)/, '$1')
      // Electron 的类型声明把 getBitmap 标成 void；运行时返回 BGRA Buffer。
      const bitmap = nativeImage.createFromPath(path).getBitmap() as unknown as Uint8Array
      let dark = 0
      for (let i = 0; i < bitmap.length; i += 4) {
        if (bitmap[i] < 100 || bitmap[i + 1] < 100 || bitmap[i + 2] < 100) dark += 1
      }
      return dark
    }, src)
    expect(darkPixels).toBe(0)
  } finally {
    await launched.close()
  }
})

test('submits through the normal print workflow when printing from preview', async () => {
  const fixture = await makeFixtureTemplate()
  const launched = await launchApp({ MAXLABEL_OPEN_PATH: fixture.path })
  try {
    await openFixture(launched.window)
    await launched.app.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('printers:list')
      ipcMain.handle('printers:list', () => ({
        ok: true, printers: [{ name: 'Preview test', displayName: 'Preview test', status: 0, isDefault: true }]
      }))
      for (const channel of ['print-label', 'print:command', 'print:gdi']) {
        ipcMain.removeHandler(channel)
        ipcMain.handle(channel, () => ({ ok: true, status: 'accepted' }))
      }
    })
    const opening = launched.app.waitForEvent('window')
    await launched.window.locator('[title="打印预览"]').click()
    const preview = await opening
    await expect(preview.locator('#ppage')).toHaveText('1/1')
    await preview.evaluate(() => {
      // Guard the regression test against opening the system print dialog on the old implementation.
      window.print = () => undefined
    })
    await preview.locator('#pprint').click()
    await expect.poll(() => launched.window.evaluate(async () => (await window.maxlabel.listPrintLogs()).logs?.length ?? 0)).toBe(1)
  } finally {
    await launched.close()
    await rm(fixture.dir, { recursive: true, force: true }).catch(() => undefined)
  }
})

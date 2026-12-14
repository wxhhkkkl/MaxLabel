import { readFileSync, statSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { basename } from 'node:path'
import { test, expect } from '@playwright/test'
import { launchApp, makeFixtureTemplate, openFixture } from './fixtures/electron-app'

test('opens a template, saves it and preserves the document', async () => {
  const fixture = await makeFixtureTemplate()
  const launched = await launchApp({ MAXLABEL_OPEN_PATH: fixture.path })
  try {
    const path = fixture.path
    await openFixture(launched.window)
    const before = statSync(path).mtimeMs

    await launched.window.keyboard.press('Control+s')
    await launched.window.getByTestId('template-save-local').click()
    await expect.poll(() => statSync(path).mtimeMs, { timeout: 10_000 }).toBeGreaterThan(before)

    const saved = JSON.parse(readFileSync(path, 'utf8'))
    expect(saved.format).toBe('maxlabel-msdx')
    // 本地模板保存时以文件名（去掉 .msdx）作为文档名（见 template-name.spec.ts）。
    expect(saved.doc.name).toBe(basename(path).replace(/\.msdx$/i, ''))
    expect(saved.doc.widthMm).toBe(60)
    expect(saved.doc.heightMm).toBe(40)
    expect(saved.doc.objects).toHaveLength(1)
  } finally {
    await launched.close()
    await rm(fixture.dir, { recursive: true, force: true }).catch(() => undefined)
  }
})

test('closing a dirty document uses the same save dialog and respects cancellation', async () => {
  const fixture = await makeFixtureTemplate()
  const launched = await launchApp({ MAXLABEL_OPEN_PATH: fixture.path })
  const w = launched.window
  try {
    await openFixture(w)
    const before = readFileSync(fixture.path, 'utf8')
    await launched.app.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('dialog:confirmClose')
      ipcMain.handle('dialog:confirmClose', () => 'save')
    })
    await w.locator('[data-tool="text"]').click()
    await w.locator('canvas').first().click({ position: { x: 260, y: 240 }, force: true })
    await w.keyboard.press('Control+w')
    await expect(w.getByTestId('template-save-dialog')).toBeVisible()
    await w.keyboard.press('Escape')
    await expect(w.getByTestId('template-save-dialog')).toHaveCount(0)
    await expect(w.getByTestId('start-page')).toHaveCount(0)
    expect(readFileSync(fixture.path, 'utf8')).toBe(before)

    await w.keyboard.press('Control+w')
    await w.getByTestId('template-save-local').click()
    await expect(w.getByTestId('start-page')).toBeVisible()
    expect(readFileSync(fixture.path, 'utf8')).not.toBe(before)
  } finally {
    await launched.close()
    await rm(fixture.dir, { recursive: true, force: true }).catch(() => undefined)
  }
})

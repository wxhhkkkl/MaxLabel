import { readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test, expect } from '@playwright/test'
import { launchApp, makeFixtureTemplate, openFixture } from './fixtures/electron-app'

test('首张拷贝数量校验、快捷键隔离及预览转打印保持一致', async () => {
  const fixture = await makeFixtureTemplate()
  const output = join(fixture.dir, 'first-copies.prn')
  const template = JSON.parse(await readFile(fixture.path, 'utf8'))
  template.doc.printAdvanced = { firstCopyAsk: true }
  template.doc.printer = {
    driver: 'tspl', dpi: 203, speed: 4, density: 8, printMode: 'thermal', labelType: 'gap',
    topOffsetMm: 0, mediaHandle: 'tear', backfeedMm: 0, port: { type: 'file', encoding: 'utf8' }
  }
  await writeFile(fixture.path, JSON.stringify(template))
  const launched = await launchApp({ MAXLABEL_OPEN_PATH: fixture.path })
  const w = launched.window
  const input = w.getByTestId('prompt-input')
  const ok = w.getByTestId('prompt-ok')
  const printFile = () => readFile(output, 'latin1').catch(() => '')
  try {
    await launched.app.evaluate(({ dialog }, path) => {
      dialog.showSaveDialog = (async () => ({ canceled: false, filePath: path })) as never
    }, output)
    await openFixture(w)
    await w.locator('[title="打印预览"]').click()
    await expect(input).toBeFocused()
    await input.press('Control+p')
    await expect(w.getByTestId('print-dialog')).toHaveCount(0)
    await input.fill('2.8')
    await input.press('Enter')
    await expect(ok).toBeDisabled()
    await expect(input).toBeFocused()
    await input.fill('3')
    const opening = launched.app.waitForEvent('window')
    await input.press('Enter')
    const preview = await opening
    await expect(preview.locator('#ppage')).toHaveText('1/3')
    await preview.locator('#pprint').click()
    await expect.poll(async () => ((await printFile()).match(/PRINT 1,1/g) ?? []).length).toBe(3)
    await expect(input).toHaveCount(0)
    await rm(output)

    // A new job must ask again, with the original default.
    await w.locator('[data-testid="toolbar"] [title="打印"]').click()
    await w.getByTestId('print-dialog-submit').click()
    await expect(input).toHaveValue('1')
    for (const value of ['', '0', '-1', 'abc', '3abc', '2.8', '1e2', '100000']) {
      await input.fill(value)
      await expect(ok).toBeDisabled()
      await input.press('Enter')
      await expect(w.getByTestId('prompt-dialog').getByRole('alert')).toBeVisible()
    }
    await input.fill('99999')
    await expect(ok).toBeEnabled()
    await input.press('Escape')
    await expect(input).toHaveCount(0)
    expect(await printFile()).toBe('')
  } finally {
    await launched.close()
    await rm(fixture.dir, { recursive: true, force: true })
  }
})

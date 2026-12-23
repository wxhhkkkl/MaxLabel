import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, expect } from '@playwright/test'
import { launchApp, openFixture } from './fixtures/electron-app'

test('每次打印结束后清空键盘输入，下一次打印需要重新输入', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-keyboard-reset-'))
  const path = join(dir, 'keyboard-reset.msdx')
  const out = join(dir, 'print.prn')
  await writeFile(path, JSON.stringify({
    format: 'maxlabel-msdx', version: 3, app: 'MaxLabel',
    doc: {
      version: 3, name: '键盘输入复位', widthMm: 60, heightMm: 40,
      printer: {
        driver: 'tspl', dpi: 203, speed: 4, density: 8, printMode: 'thermal', labelType: 'gap',
        topOffsetMm: 0, mediaHandle: 'tear', backfeedMm: 0, port: { type: 'file', encoding: 'utf8' }
      },
      objects: [{
        id: 't1', type: 'text', x: 4, y: 4, w: 40, h: 8, rotation: 0,
        fontFamily: 'Arial', fontSize: 5, bold: false, align: 'left', color: '#000000',
        source: { kind: 'keyboard', label: '批次号', placeholder: '比如A001' }
      }]
    }
  }), 'utf8')
  const launched = await launchApp({ MAXLABEL_OPEN_PATH: path })
  const w = launched.window
  try {
    await launched.app.evaluate(async ({ dialog }, outPath) => {
      dialog.showSaveDialog = (async () => ({ canceled: false, filePath: outPath })) as never
    }, out)
    await openFixture(w)
    const input = w.locator('[data-testid="print-keyboard-input-0"]')
    await expect(input).toBeVisible({ timeout: 10_000 })
    await input.fill('A001')
    await w.locator('[data-testid="print-submit"]').click()
    let data: Buffer | undefined
    for (let attempt = 0; attempt < 80 && !data; attempt++) {
      await w.waitForTimeout(200)
      data = await readFile(out).catch(() => undefined)
    }
    expect(data).toBeTruthy()
    // 打印完成后输入框清空并恢复文字内容提示占位；再点打印需要重新在弹窗里输入。
    await expect.poll(async () => input.inputValue(), { timeout: 15_000 }).toBe('')
    await expect(input).toHaveAttribute('placeholder', 'A001')
    await w.locator('[data-testid="print-submit"]').click()
    const modal = w.locator('[data-testid="keyboard-input-modal"]')
    await expect(modal).toBeVisible({ timeout: 10_000 })
    await expect(w.locator('[data-testid="keyboard-input-批次号"]')).toHaveValue('')
    await expect(w.locator('[data-testid="keyboard-input-批次号"]')).toHaveAttribute('placeholder', 'A001')
    await w.locator('[data-testid="keyboard-input-cancel"]').click()
  } finally {
    await launched.close()
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
})

test('序列号键盘输入不符合字符集时在输入框内提示且不能打印', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-keyboard-serial-invalid-'))
  const path = join(dir, 'serial-invalid.msdx')
  const out = join(dir, 'print.prn')
  await writeFile(path, JSON.stringify({
    format: 'maxlabel-msdx', version: 3, app: 'MaxLabel',
    doc: {
      version: 3, name: '序列号键盘校验', widthMm: 60, heightMm: 40,
      printer: {
        driver: 'tspl', dpi: 203, speed: 4, density: 8, printMode: 'thermal', labelType: 'gap',
        topOffsetMm: 0, mediaHandle: 'tear', backfeedMm: 0, port: { type: 'file', encoding: 'utf8' }
      },
      objects: [{
        id: 't1', type: 'text', x: 4, y: 4, w: 40, h: 8, rotation: 0,
        fontFamily: 'Arial', fontSize: 5, bold: false, align: 'left', color: '#000000',
        source: { kind: 'serial', prefix: '', start: 0, step: 1, digits: 4, current: 0, padZero: true, charset: '0123456789', initialValueSource: 'keyboard', initialValueField: '输入1' }
      }]
    }
  }), 'utf8')
  const launched = await launchApp({ MAXLABEL_OPEN_PATH: path })
  const w = launched.window
  try {
    await launched.app.evaluate(async ({ dialog }, outPath) => {
      dialog.showSaveDialog = (async () => ({ canceled: false, filePath: outPath })) as never
    }, out)
    await openFixture(w)
    const input = w.locator('[data-testid="print-keyboard-input-0"]')
    await expect(input).toBeVisible({ timeout: 10_000 })
    await input.fill('1A')
    const inlineError = w.locator('[data-testid="print-keyboard-input-error-0"]')
    await expect(inlineError).toBeVisible()
    await expect(inlineError).toContainText('不符合')
    await expect(w.locator('[data-testid="print-keyboard-input-box-0"]')).toContainText('不符合')
    await w.locator('[data-testid="print-submit"]').click()
    await w.waitForTimeout(500)
    expect(await readFile(out).catch(() => undefined)).toBeUndefined()
    await input.fill('12')
    await expect(inlineError).toHaveCount(0)
  } finally {
    await launched.close()
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
})

import { test, expect, type Page } from '@playwright/test'
import { launchApp, openFixture } from './fixtures/electron-app'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

async function openTextTab(page: Page): Promise<void> {
  await page.keyboard.press('Alt+Enter')
  await page.locator('[data-testid="object-props-dialog"]').waitFor({ timeout: 10_000 })
  await page.locator('[data-testid="object-props-tab-text"]').click()
}

async function commit(page: Page): Promise<void> {
  await page.locator('[data-testid="object-props-ok"]').click()
  await page.locator('[data-testid="object-props-dialog"]').waitFor({ state: 'hidden', timeout: 10_000 })
  await page.waitForTimeout(500)
}

async function textHeight(page: Page): Promise<number> {
  const raw = await page.locator('[data-active-fabric-transform]').getAttribute('data-active-fabric-transform')
  const parsed = raw ? JSON.parse(raw) as { height?: number } : {}
  return Number(parsed.height ?? 0)
}

/**
 * 多行行距：单倍 / 一倍半 / 两倍 / 自定义；只有自定义显示毫米输入。
 * 行距模式要落文档、重开保持，并真实改变画布行高。
 */
test('多行行距模式：单倍/一倍半/两倍/自定义', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-line-spacing-'))
  const path = join(dir, 'spacing.msdx')
  await writeFile(path, JSON.stringify({
    format: 'maxlabel-msdx',
    version: 3,
    app: 'MaxLabel',
    doc: {
      version: 3,
      name: '行距',
      widthMm: 40,
      heightMm: 30,
      objects: [{
        id: 'multi',
        type: 'text',
        x: 3,
        y: 3,
        w: 33,
        h: 8,
        rotation: 0,
        fontFamily: '微软雅黑',
        fontSize: 4,
        bold: false,
        align: 'center',
        color: '#000000',
        textType: 'multi',
        source: { kind: 'constant', value: '第一行文字\n第二行文字' }
      }]
    }
  }, null, 2), 'utf8')

  const launched = await launchApp({ MAXLABEL_OPEN_PATH: path })
  const w = launched.window
  try {
    await openFixture(w)
    const row = w.locator('[data-testid="layer-object-row"]').first()
    await expect(row).toBeVisible({ timeout: 10_000 })
    await row.click()
    await expect(w.locator('[data-active-fabric-selection]')).toBeVisible({ timeout: 10_000 })

    await openTextTab(w)
    const mode = w.locator('[data-testid="text-line-spacing-mode"]')
    await expect(mode).toHaveValue('single')
    await expect(w.locator('[data-testid="text-line-spacing"]')).toHaveCount(0)
    await commit(w)
    const singleHeight = await textHeight(w)
    expect(singleHeight).toBeGreaterThan(0)

    // 一倍半：行高明显增加，自定义输入仍不显示。
    await openTextTab(w)
    await mode.selectOption('oneHalf')
    await expect(w.locator('[data-testid="text-line-spacing"]')).toHaveCount(0)
    await commit(w)
    const oneHalfHeight = await textHeight(w)
    expect(oneHalfHeight).toBeGreaterThan(singleHeight + 5)
    await openTextTab(w)
    await expect(mode).toHaveValue('oneHalf')
    await commit(w)

    // 两倍：行高继续增加。
    await openTextTab(w)
    await mode.selectOption('double')
    await commit(w)
    const doubleHeight = await textHeight(w)
    expect(doubleHeight).toBeGreaterThan(oneHalfHeight + 5)
    await openTextTab(w)
    await expect(mode).toHaveValue('double')

    // 自定义：出现毫米输入，填写后落盘并重开保持。
    await mode.selectOption('custom')
    await expect(w.locator('[data-testid="text-line-spacing"]')).toHaveCount(1)
    await w.locator('[data-testid="text-line-spacing"]').fill('2')
    await commit(w)
    const customHeight = await textHeight(w)
    expect(customHeight).toBeGreaterThan(singleHeight + 5)
    await openTextTab(w)
    await expect(mode).toHaveValue('custom')
    await expect(w.locator('[data-testid="text-line-spacing"]')).toHaveValue('2')

    // 切回单倍：自定义输入消失，行高回到单倍。
    await mode.selectOption('single')
    await expect(w.locator('[data-testid="text-line-spacing"]')).toHaveCount(0)
    await commit(w)
    expect(Math.abs((await textHeight(w)) - singleHeight)).toBeLessThan(2)
    await openTextTab(w)
    await expect(mode).toHaveValue('single')
    await commit(w)
  } finally {
    await launched.close()
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
})

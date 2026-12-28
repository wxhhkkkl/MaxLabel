import { test, expect, type Page } from '@playwright/test'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { launchApp, openFixture } from './fixtures/electron-app'

async function openTextProps(page: Page): Promise<void> {
  await page.keyboard.press('Alt+Enter')
  await page.locator('[data-testid="object-props-dialog"]').waitFor({ timeout: 10_000 })
  await page.locator('[data-testid="object-props-tab-text"]').click()
}

async function commit(page: Page): Promise<void> {
  await page.locator('[data-testid="object-props-ok"]').click()
  await page.locator('[data-testid="object-props-dialog"]').waitFor({ state: 'hidden', timeout: 10_000 })
  await page.waitForTimeout(400)
}

test('文本属性的文字停靠与格式栏居左/居中/居右/撑满双向同步', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-text-dock-sync-'))
  const path = join(dir, 'dock-sync.msdx')
  await writeFile(path, JSON.stringify({
    format: 'maxlabel-msdx', version: 3, app: 'MaxLabel',
    doc: {
      version: 3, name: '停靠同步', widthMm: 80, heightMm: 60,
      objects: [{
        id: 'multi', type: 'text', x: 10, y: 10, w: 50, h: 20, rotation: 0,
        fontFamily: '微软雅黑', fontSize: 4, bold: false, align: 'left', color: '#000000',
        textType: 'multi', source: { kind: 'constant', value: '一二三四五六七八九十' }
      }]
    }
  }), 'utf8')
  const launched = await launchApp({ MAXLABEL_OPEN_PATH: path })
  const w = launched.window
  try {
    await openFixture(w)
    await w.locator('[data-object-id="multi"]').click()
    await expect(w.locator('[data-active-fabric-selection]')).toBeVisible({ timeout: 10_000 })

    // 居左对齐时属性页文本停靠回显左侧，而不是默认两端。
    await openTextProps(w)
    await expect(w.locator('[data-testid="text-align"]')).toHaveValue('left')
    await expect(w.locator('[data-testid="text-dock"]')).toHaveValue('left')
    await commit(w)

    // 格式栏居右 → 属性页文本停靠同步为右侧。
    await w.locator('[data-testid="format-bar"] button[title="居右"]').click()
    await w.waitForTimeout(400)
    await openTextProps(w)
    await expect(w.locator('[data-testid="text-align"]')).toHaveValue('right')
    await expect(w.locator('[data-testid="text-dock"]')).toHaveValue('right')
    await commit(w)
    await expect(w.locator('[data-testid="format-bar"] button[title="居右"]')).toHaveAttribute('data-active', 'true')

    // 属性页文本停靠改为中间 → 格式栏居中按钮激活。
    await openTextProps(w)
    await w.locator('[data-testid="text-dock"]').selectOption('center')
    await commit(w)
    await expect(w.locator('[data-testid="format-bar"] button[title="居中"]')).toHaveAttribute('data-active', 'true')
    await expect(w.locator('[data-testid="format-bar"] button[title="居右"]')).not.toHaveAttribute('data-active', 'true')

    // 格式栏撑满 → 文本停靠同步为两端。
    await w.locator('[data-testid="format-bar"] button[title="撑满（两端对齐）"]').click()
    await w.waitForTimeout(400)
    await openTextProps(w)
    await expect(w.locator('[data-testid="text-align"]')).toHaveValue('justify')
    await expect(w.locator('[data-testid="text-dock"]')).toHaveValue('both')
    await commit(w)
    await expect(w.locator('[data-testid="format-bar"] button[title="撑满（两端对齐）"]')).toHaveAttribute('data-active', 'true')

    // 属性页文本停靠改为左侧 → 格式栏居左按钮激活。
    await openTextProps(w)
    await w.locator('[data-testid="text-dock"]').selectOption('left')
    await commit(w)
    await expect(w.locator('[data-testid="format-bar"] button[title="居左"]')).toHaveAttribute('data-active', 'true')
  } finally {
    await launched.close()
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
})

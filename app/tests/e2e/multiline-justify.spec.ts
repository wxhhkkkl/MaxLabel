import { test, expect, type Locator, type Page } from '@playwright/test'
import { launchApp, openFixture } from './fixtures/electron-app'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

interface Transform { left: number; top: number; width: number; height: number; scaleX: number; scaleY: number; textLineWidths?: number[] }

async function readTransform(page: Page): Promise<Transform> {
  const raw = await page.locator('[data-active-fabric-transform]').getAttribute('data-active-fabric-transform')
  return raw ? JSON.parse(raw) as Transform : {} as Transform
}

async function setNumber(locator: Locator, value: string): Promise<void> {
  await locator.click()
  await locator.press('Control+A')
  await locator.press('Backspace')
  await locator.pressSequentially(value, { delay: 5 })
}

/**
 * 多行「撑满」：按框宽折行；每行内容比框窄时用字间距撑满（中文没有空格，
 * fabric 自带 justify 不会生效，必须逐行分配字符间隙）。
 */
test('多行撑满逐行补字间距、超宽折行', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-multiline-justify-'))
  const path = join(dir, 'multiline.msdx')
  await writeFile(path, JSON.stringify({
    format: 'maxlabel-msdx',
    version: 3,
    app: 'MaxLabel',
    doc: {
      version: 3,
      name: '多行撑满',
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
        align: 'justify',
        color: '#000000',
        textType: 'multi',
        textDock: 'both',
        source: { kind: 'constant', value: '接天莲叶无穷碧，\n映日荷花别样红' }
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

    const boxWidth = 33 * 10
    const justify = await readTransform(w)
    // 两行（含较短的第二行）都要撑满 33mm。
    expect(justify.textLineWidths?.length ?? 0).toBe(2)
    for (const line of justify.textLineWidths ?? []) {
      expect(Math.abs(line - boxWidth)).toBeLessThan(3)
    }

    // 居中：不补字间距，行宽回到自然宽度（小于框宽）。
    await w.locator('[data-testid="format-bar"] button[title="居中"]').click()
    await w.waitForTimeout(500)
    const centered = await readTransform(w)
    expect(centered.textLineWidths?.length ?? 0).toBe(2)
    for (const line of centered.textLineWidths ?? []) {
      expect(line).toBeLessThan(boxWidth - 5)
    }

    // 撑满仍能逐行撑满。
    await w.locator('[data-testid="format-bar"] button[title="撑满（两端对齐）"]').click()
    await w.waitForTimeout(500)
    for (const line of (await readTransform(w)).textLineWidths ?? []) {
      expect(Math.abs(line - boxWidth)).toBeLessThan(3)
    }

    // 框收窄到 16.5mm：按框宽重新折行，每行仍要撑满。
    await w.keyboard.press('Alt+Enter')
    await w.locator('[data-testid="object-props-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="object-props-tab-general"]').click()
    await setNumber(w.locator('[data-testid="obj-general-extension"] input').first(), '16.5')
    await w.locator('[data-testid="object-props-ok"]').click()
    await w.locator('[data-testid="object-props-dialog"]').waitFor({ state: 'hidden', timeout: 10_000 })
    await w.waitForTimeout(600)

    const narrow = await readTransform(w)
    const narrowWidth = 16.5 * 10
    expect(narrow.textLineWidths?.length ?? 0).toBeGreaterThanOrEqual(4)
    for (const line of narrow.textLineWidths ?? []) {
      expect(Math.abs(line - narrowWidth)).toBeLessThan(3)
    }
  } finally {
    await launched.close()
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
})

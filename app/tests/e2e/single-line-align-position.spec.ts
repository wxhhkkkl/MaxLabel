import { test, expect, type Page } from '@playwright/test'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { launchApp, openFixture } from './fixtures/electron-app'

interface Transform { textLeft?: number; textWidth?: number }
interface SelectionBox { left: number; top: number; width: number; height: number }

async function selectionBox(page: Page): Promise<SelectionBox> {
  const raw = await page.locator('[data-active-fabric-selection]').first().getAttribute('data-active-fabric-selection')
  const parsed = raw ? JSON.parse(raw) as { boxes?: SelectionBox[] } : {}
  const box = parsed.boxes?.[0]
  if (!box) throw new Error('no selection box')
  return box
}

async function modelFrame(page: Page): Promise<{ x: number; y: number; w: number; h: number }> {
  const row = page.locator('[data-testid="layer-object-row"]').first()
  return {
    x: Number(await row.getAttribute('data-object-x')),
    y: Number(await row.getAttribute('data-object-y')),
    w: Number(await row.getAttribute('data-object-w')),
    h: Number(await row.getAttribute('data-object-h'))
  }
}

async function textTransform(page: Page): Promise<Transform> {
  const raw = await page.locator('[data-active-fabric-transform]').first().getAttribute('data-active-fabric-transform')
  return raw ? JSON.parse(raw) as Transform : {}
}

/**
 * 单行文本切换水平对齐时，对象框位置/尺寸不能跟着对齐方式跑；
 * 只有文字在对象框内按左/中/右对齐（内容比框宽时仍可见、仍能双击命中）。
 */
test('单行文本切换水平对齐不改变对象位置和选框', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-single-align-'))
  const path = join(dir, 'align.msdx')
  await writeFile(path, JSON.stringify({
    format: 'maxlabel-msdx',
    version: 3,
    app: 'MaxLabel',
    doc: {
      version: 3,
      name: '单行对齐',
      widthMm: 60,
      heightMm: 30,
      objects: [{
        id: 'single',
        type: 'text',
        x: 12,
        y: 8,
        w: 16.5,
        h: 6,
        rotation: 0,
        fontFamily: '微软雅黑',
        fontSize: 4,
        bold: false,
        align: 'center',
        color: '#000000',
        textType: 'single',
        source: { kind: 'constant', value: '1234567890' }
      }]
    }
  }), 'utf8')

  const launched = await launchApp({ MAXLABEL_OPEN_PATH: path })
  const w = launched.window
  try {
    await openFixture(w)
    const row = w.locator('[data-object-id="single"]')
    await expect(row).toBeVisible({ timeout: 10_000 })
    await row.click()
    await expect(w.locator('[data-active-fabric-selection]')).toBeVisible({ timeout: 10_000 })

    const frame = await modelFrame(w)
    const before = await selectionBox(w)
    // 第一行文字比模型框宽：选框仍要盖住溢出内容。
    expect(before.width).toBeGreaterThan(frame.w * 10 + 10)

    for (const title of ['居左', '居右', '居中']) {
      await w.locator(`[data-testid="format-bar"] button[title="${title}"]`).click()
      await w.waitForTimeout(500)
      expect(await modelFrame(w)).toEqual(frame)
      const box = await selectionBox(w)
      for (const key of ['left', 'top', 'width', 'height'] as const) {
        expect(Math.abs(box[key] - before[key])).toBeLessThan(2)
      }
    }

    // 属性页切右对齐同样不改对象位置和选框。
    const beforeDialog = await selectionBox(w)
    await w.keyboard.press('Alt+Enter')
    await w.locator('[data-testid="object-props-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="object-props-tab-text"]').click()
    await w.locator('[data-testid="text-align"]').selectOption('right')
    await w.locator('[data-testid="object-props-ok"]').click()
    await w.locator('[data-testid="object-props-dialog"]').waitFor({ state: 'hidden', timeout: 10_000 })
    await w.waitForTimeout(500)
    expect(await modelFrame(w)).toEqual(frame)
    const afterDialog = await selectionBox(w)
    for (const key of ['left', 'top', 'width', 'height'] as const) {
      expect(Math.abs(afterDialog[key] - beforeDialog[key])).toBeLessThan(2)
    }
    // 对齐仍生效：内容比模型框宽时，左对齐从中框左边起、右对齐贴模型框右边（向左溢出）。
    const rightText = await textTransform(w)
    await w.locator('[data-testid="format-bar"] button[title="居左"]').click()
    await w.waitForTimeout(500)
    const leftText = await textTransform(w)
    expect((leftText.textLeft ?? 0) - (rightText.textLeft ?? 0)).toBeGreaterThan(10)
  } finally {
    await launched.close()
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
})

import { test, expect, type Page } from '@playwright/test'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { launchApp, openFixture } from './fixtures/electron-app'

interface Transform { left: number; top: number; width: number; height: number; scaleX: number; scaleY: number; textLeft?: number; textWidth?: number }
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
  return raw ? JSON.parse(raw) as Transform : { left: 0, top: 0, width: 0, height: 0, scaleX: 1, scaleY: 1 }
}

/**
 * 单行文本的对象框（蓝框）就是模型框：切换水平对齐时对象框位置/尺寸不能变，
 * 文字在模型框内按左/中/右对齐；内容比框宽时字形从对齐边溢出到框外（左对齐贴框左边）。
 */
test('单行文本切换水平对齐不改变对象框，左对齐时溢出文字仍从框左边开始', async () => {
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
    const frameLeft = frame.x * 10
    const frameRight = (frame.x + frame.w) * 10
    const before = await textTransform(w)
    // 蓝框 = 模型框：宽度等于对象框宽度，不再被溢出文字撑开。
    expect(Math.abs(before.width * Math.abs(before.scaleX) - frame.w * 10)).toBeLessThan(2)
    expect(Math.abs(before.left - frameLeft)).toBeLessThan(2)
    // 溢出文字仍纳入可见包围盒（用于对齐/命中/越界提示）。
    expect((await selectionBox(w)).width).toBeGreaterThan(frame.w * 10 + 10)

    for (const title of ['居左', '居右', '居中']) {
      await w.locator(`[data-testid="format-bar"] button[title="${title}"]`).click()
      await w.waitForTimeout(500)
      expect(await modelFrame(w)).toEqual(frame)
      const box = await textTransform(w)
      for (const key of ['left', 'top'] as const) {
        expect(Math.abs(box[key] - before[key])).toBeLessThan(2)
      }
      expect(Math.abs(box.width * Math.abs(box.scaleX) - before.width * Math.abs(before.scaleX))).toBeLessThan(2)
      expect(Math.abs(box.height * Math.abs(box.scaleY) - before.height * Math.abs(before.scaleY))).toBeLessThan(2)
      const textLeft = box.textLeft ?? 0
      const textRight = textLeft + (box.textWidth ?? 0)
      if (title === '居左') expect(Math.abs(textLeft - frameLeft)).toBeLessThan(2)
      if (title === '居右') expect(Math.abs(textRight - frameRight)).toBeLessThan(2)
      if (title === '居中') expect(Math.abs(textLeft + (box.textWidth ?? 0) / 2 - (frameLeft + frameRight) / 2)).toBeLessThan(2)
    }

    // 属性页切右对齐同样不改对象位置和对象框。
    await w.keyboard.press('Alt+Enter')
    await w.locator('[data-testid="object-props-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="object-props-tab-text"]').click()
    await w.locator('[data-testid="text-align"]').selectOption('right')
    await w.locator('[data-testid="object-props-ok"]').click()
    await w.locator('[data-testid="object-props-dialog"]').waitFor({ state: 'hidden', timeout: 10_000 })
    await w.waitForTimeout(500)
    expect(await modelFrame(w)).toEqual(frame)
    const afterDialog = await textTransform(w)
    for (const key of ['left', 'top'] as const) {
      expect(Math.abs(afterDialog[key] - before[key])).toBeLessThan(2)
    }
    expect(Math.abs(afterDialog.width * Math.abs(afterDialog.scaleX) - before.width * Math.abs(before.scaleX))).toBeLessThan(2)
    expect(Math.abs((afterDialog.textLeft ?? 0) + (afterDialog.textWidth ?? 0) - frameRight)).toBeLessThan(2)

    // 对齐仍生效：居左与居右的文字左端明显不同（右对齐向左溢出、左对齐向右溢出）。
    const rightText = afterDialog
    await w.locator('[data-testid="format-bar"] button[title="居左"]').click()
    await w.waitForTimeout(500)
    const leftText = await textTransform(w)
    expect((leftText.textLeft ?? 0) - (rightText.textLeft ?? 0)).toBeGreaterThan(10)
    expect(Math.abs((leftText.textLeft ?? 0) - frameLeft)).toBeLessThan(2)
  } finally {
    await launched.close()
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
})

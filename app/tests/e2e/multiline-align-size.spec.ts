import { test, expect, type Page } from '@playwright/test'
import { launchApp, openFixture } from './fixtures/electron-app'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

interface VisualBox { left: number; top: number; width: number; height: number }

async function visualBox(page: Page): Promise<VisualBox> {
  const raw = await page.locator('[data-active-fabric-selection]').getAttribute('data-active-fabric-selection')
  const parsed = raw ? JSON.parse(raw) as { boxes?: VisualBox[] } : {}
  const box = parsed.boxes?.[0]
  if (!box) throw new Error('no visual box')
  return box
}

async function modelSize(page: Page): Promise<{ w: number; h: number }> {
  const row = page.locator('[data-testid="layer-object-row"]').first()
  return { w: Number(await row.getAttribute('data-object-w')), h: Number(await row.getAttribute('data-object-h')) }
}

/**
 * 现场反馈：多行文本点格式栏「居左」会把文本框改小。
 * 对齐只应改变文字在框内的对齐方式，模型宽高和画布框都不能变。
 */
test('多行文本切换居左不改变文本框大小', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-multiline-align-'))
  const path = join(dir, 'multiline.msdx')
  await writeFile(path, JSON.stringify({
    format: 'maxlabel-msdx',
    version: 3,
    app: 'MaxLabel',
    doc: {
      version: 3,
      name: '多行对齐',
      widthMm: 80,
      heightMm: 60,
      objects: [{
        id: 'multi',
        type: 'text',
        x: 10,
        y: 10,
        w: 50,
        h: 24,
        rotation: 0,
        fontFamily: '微软雅黑',
        fontSize: 4,
        bold: false,
        fontWidthScale: 0.7,
        charSpacing: 0.5,
        align: 'justify',
        color: '#000000',
        textType: 'multi',
        textDock: 'both',
        lineWidth: 40,
        source: { kind: 'constant', value: '这是一段较长的多行文本内容，用来检查居左对齐时文本框会不会变小。' }
      }]
    }
  }, null, 2), 'utf8')

  const launched = await launchApp({ MAXLABEL_OPEN_PATH: path })
  const w = launched.window
  try {
    await openFixture(w)
    await expect(w.locator('[data-object-id="multi"]')).toBeVisible({ timeout: 10_000 })
    await w.locator('[data-object-id="multi"]').click()
    await expect(w.locator('[data-active-fabric-selection]')).toBeVisible({ timeout: 10_000 })

    const beforeModel = await modelSize(w)
    const beforeBox = await visualBox(w)

    await w.locator('[data-testid="format-bar"] button[title="居左"]').click()
    await w.waitForTimeout(600)

    expect(await modelSize(w)).toEqual(beforeModel)
    const afterBox = await visualBox(w)
    expect(Math.abs(afterBox.width - beforeBox.width)).toBeLessThan(1)
    expect(Math.abs(afterBox.height - beforeBox.height)).toBeLessThan(1)

    // 居左 → 居中 → 居右 → 撑满 → 居左，所有切换都不能改蓝框宽高。
    for (const title of ['居中', '居右', '撑满（两端对齐）', '居左']) {
      await w.locator(`[data-testid="format-bar"] button[title="${title}"]`).click()
      await w.waitForTimeout(500)
      expect(await modelSize(w)).toEqual(beforeModel)
      const box = await visualBox(w)
      expect(Math.abs(box.width - beforeBox.width)).toBeLessThan(1)
      expect(Math.abs(box.height - beforeBox.height)).toBeLessThan(1)
    }

    // 属性页「文本 → 水平对齐」切居左，尺寸同样不能变。
    await w.locator('[data-testid="format-bar"] button[title="居中"]').click()
    await w.waitForTimeout(500)
    const beforeDialogModel = await modelSize(w)
    const beforeDialogBox = await visualBox(w)
    await w.keyboard.press('Alt+Enter')
    await w.locator('[data-testid="object-props-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="object-props-tab-text"]').click()
    await w.locator('[data-testid="text-align"]').selectOption('left')
    await w.locator('[data-testid="object-props-ok"]').click()
    await w.locator('[data-testid="object-props-dialog"]').waitFor({ state: 'hidden', timeout: 10_000 })
    await w.waitForTimeout(600)

    expect(await modelSize(w)).toEqual(beforeDialogModel)
    const afterDialogBox = await visualBox(w)
    expect(Math.abs(afterDialogBox.width - beforeDialogBox.width)).toBeLessThan(1)
    expect(Math.abs(afterDialogBox.height - beforeDialogBox.height)).toBeLessThan(1)
  } finally {
    await launched.close()
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
})

/**
 * 单行类型但内容含换行（常见于数据源/常量里带 \n）：撑满时画布框被撑成对象框宽度，
 * 切到居左后不能退回「文字内容宽度」而把蓝框缩小。
 */
test('含换行的文本切居左后蓝框宽度仍等于对象宽度', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-newline-align-'))
  const path = join(dir, 'newline.msdx')
  await writeFile(path, JSON.stringify({
    format: 'maxlabel-msdx',
    version: 3,
    app: 'MaxLabel',
    doc: {
      version: 3,
      name: '换行文本',
      widthMm: 80,
      heightMm: 60,
      objects: [{
        id: 'newline-text',
        type: 'text',
        x: 10,
        y: 10,
        w: 50,
        h: 20,
        rotation: 0,
        fontFamily: '微软雅黑',
        fontSize: 4,
        bold: false,
        align: 'justify',
        textDock: 'both',
        color: '#000000',
        source: { kind: 'constant', value: '第一行文字\n第二行文字' }
      }]
    }
  }, null, 2), 'utf8')

  const launched = await launchApp({ MAXLABEL_OPEN_PATH: path })
  const w = launched.window
  try {
    await openFixture(w)
    await expect(w.locator('[data-object-id="newline-text"]')).toBeVisible({ timeout: 10_000 })
    await w.locator('[data-object-id="newline-text"]').click()
    await expect(w.locator('[data-active-fabric-selection]')).toBeVisible({ timeout: 10_000 })

    const beforeModel = await modelSize(w)
    const beforeBox = await visualBox(w)
    // 撑满时蓝框宽度应等于对象框宽度 50mm。
    expect(Math.abs(beforeBox.width - beforeModel.w * 10)).toBeLessThan(2)

    await w.locator('[data-testid="format-bar"] button[title="居左"]').click()
    await w.waitForTimeout(600)

    expect(await modelSize(w)).toEqual(beforeModel)
    const afterBox = await visualBox(w)
    expect(Math.abs(afterBox.width - beforeModel.w * 10)).toBeLessThan(2)
  } finally {
    await launched.close()
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
})

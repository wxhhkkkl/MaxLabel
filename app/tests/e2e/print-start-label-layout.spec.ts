import { test, expect, type Page } from '@playwright/test'
import { launchApp, openFixture } from './fixtures/electron-app'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

/** 平张 9 行 × 4 列（36 个拼版位置）的模板，用来核对打印对话框的起始标签排版。 */
async function makeFlatFixture(dir: string, mediaType: 0 | 1 | 2): Promise<string> {
  const path = join(dir, `start-label-${mediaType}.msdx`)
  await writeFile(path, JSON.stringify({
    format: 'maxlabel-msdx',
    version: 3,
    app: 'MaxLabel',
    doc: {
      version: 3,
      name: '起始标签排版',
      widthMm: 60,
      heightMm: 40,
      layout: {
        rows: 9,
        cols: 4,
        rowGapMm: 0,
        colGapMm: 0,
        shape: 'rect',
        mediaType,
        printOrder: 'row',
        startPos: 'tl',
        pageWidthMm: 210,
        pageHeightMm: 297
      },
      objects: [{
        id: 't1',
        type: 'text',
        x: 4,
        y: 4,
        w: 52,
        h: 8,
        rotation: 0,
        fontFamily: 'Arial',
        fontSize: 6,
        bold: false,
        align: 'left',
        color: '#000000',
        source: { kind: 'constant', value: 'START' }
      }]
    }
  }), 'utf8')
  return path
}

async function openPrintDialog(w: Page): Promise<void> {
  await w.locator('[data-testid="print-dock"]').waitFor({ timeout: 15_000 })
  await w.locator('[data-testid="toolbar"] [title="打印"]').click()
  await w.locator('[data-testid="print-dialog"]').waitFor({ timeout: 10_000 })
}

test('平张的起始标签按标签格式的行列排版（9 行 × 4 列）', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-start-label-'))
  const fixture = await makeFlatFixture(dir, 1)
  const launched = await launchApp({ MAXLABEL_OPEN_PATH: fixture })
  const w = launched.window
  try {
    await w.locator('[data-testid="start-page"]').waitFor({ timeout: 15_000 })
    await openFixture(w)
    await openPrintDialog(w)

    const grid = w.locator('[data-testid="print-start-label-grid"]')
    await expect(grid).toBeVisible()
    await expect(w.locator('button[data-testid^="print-start-label-"]')).toHaveCount(36)
    expect(await grid.evaluate((element) => (element as HTMLElement).style.gridTemplateColumns)).toBe('repeat(4, 1fr)')

    // 点第 6 个位置：前 5 格置灰，第 6 格重新排号为 1。
    await w.locator('[data-testid="print-start-label-6"]').click()
    await expect(w.locator('[data-testid="print-start-label-5"]')).toBeDisabled()
    await expect(w.locator('[data-testid="print-start-label-6"]')).toHaveText('1')
    await expect(w.locator('[data-testid="print-start-label-7"]')).toHaveText('2')
    await w.locator('[data-testid="print-start-label-clear"]').click()
    await expect(w.locator('[data-testid="print-start-label-1"]')).toHaveText('1')
  } finally {
    await launched.close()
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
})

test('卷筒 / 条幅不显示起始标签选择', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-start-label-'))
  for (const mediaType of [0, 2] as const) {
    const fixture = await makeFlatFixture(dir, mediaType)
    const launched = await launchApp({ MAXLABEL_OPEN_PATH: fixture })
    const w = launched.window
    try {
      await w.locator('[data-testid="start-page"]').waitFor({ timeout: 15_000 })
      await openFixture(w)
      await openPrintDialog(w)
      await expect(w.locator('[data-testid="print-dialog-start-labels"]')).toHaveCount(0)
      await expect(w.locator('button[data-testid^="print-start-label-"]')).toHaveCount(0)
    } finally {
      await launched.close()
    }
  }
  await rm(dir, { recursive: true, force: true }).catch(() => undefined)
})

test('命令输出方式支持选取起始标签并自动跟踪推进', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-start-label-cmd-'))
  const fixture = join(dir, 'cmd.msdx')
  const out = join(dir, 'cmd.prn')
  await writeFile(fixture, JSON.stringify({
    format: 'maxlabel-msdx', version: 3, app: 'MaxLabel',
    doc: {
      version: 3, name: '命令输出起始标签', widthMm: 30, heightMm: 20,
      printer: {
        driver: 'tspl', dpi: 203, speed: 4, density: 8, printMode: 'thermal', labelType: 'gap',
        topOffsetMm: 0, mediaHandle: 'tear', backfeedMm: 0, port: { type: 'file', encoding: 'utf8' }
      },
      layout: {
        rows: 2, cols: 3, rowGapMm: 0, colGapMm: 0, shape: 'rect', mediaType: 1,
        printOrder: 'row', startPos: 'tl', pageWidthMm: 90, pageHeightMm: 40
      },
      objects: [{
        id: 't1', type: 'text', x: 2, y: 2, w: 26, h: 6, rotation: 0,
        fontFamily: 'Arial', fontSize: 4, bold: false, align: 'left', color: '#000000',
        source: { kind: 'constant', value: 'CMD' }
      }]
    }
  }), 'utf8')
  const launched = await launchApp({ MAXLABEL_OPEN_PATH: fixture })
  const w = launched.window
  try {
    await launched.app.evaluate(async ({ dialog }, outPath) => {
      dialog.showSaveDialog = (async () => ({ canceled: false, filePath: outPath })) as never
    }, out)
    await openFixture(w)
    await openPrintDialog(w)

    await expect(w.locator('[data-testid="print-dialog-start-labels"]')).toHaveAttribute('data-command-output', 'true')
    await expect(w.locator('[data-testid="print-dialog-start-disabled"]')).toHaveCount(0)
    await expect(w.locator('[data-testid="print-start-label-grid"]')).toBeVisible()
    const track = w.locator('[data-testid="print-option-track-start"]')
    await expect(track).toBeEnabled()

    // 从第 3 个槽位打印 2 枚：打印后起始标签自动推进到第 5 个槽位。
    await w.locator('[data-testid="print-start-label-3"]').click()
    await track.check()
    await w.locator('[data-testid="print-dialog-count"]').fill('2')
    await w.locator('[data-testid="print-dialog-submit"]').click()
    let data: Buffer | undefined
    for (let attempt = 0; attempt < 80 && !data; attempt++) {
      await w.waitForTimeout(200)
      data = await readFile(out).catch(() => undefined)
    }
    expect(data?.toString('latin1')).toContain('PRINT 1,1')

    // 再打开打印对话框：起始槽位已跟到第 5 格，跟踪选项保持勾选。
    await w.locator('[data-testid="toolbar"] [title="打印"]').click()
    await w.locator('[data-testid="print-dialog"]').waitFor({ timeout: 10_000 })
    await expect(w.locator('[data-testid="print-start-label-5"]')).toHaveText('1')
    await expect(w.locator('[data-testid="print-start-label-4"]')).toBeDisabled()
    await expect(w.locator('[data-testid="print-option-track-start"]')).toBeChecked()
  } finally {
    await launched.close()
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
})

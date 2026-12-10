import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, expect } from '@playwright/test'
import { launchApp, openFixture } from './fixtures/electron-app'

test('正式打印后数据库当前记录自动推进，画布随之显示下一条记录', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-record-advance-'))
  const path = join(dir, 'record-advance.msdx')
  const out = join(dir, 'print.prn')
  await writeFile(path, JSON.stringify({
    format: 'maxlabel-msdx',
    version: 2,
    app: 'MaxLabel',
    doc: {
      version: 2,
      name: '记录推进',
      widthMm: 60,
      heightMm: 40,
      printer: {
        driver: 'tspl', dpi: 203, speed: 4, density: 8, printMode: 'thermal', labelType: 'gap',
        topOffsetMm: 0, mediaHandle: 'tear', backfeedMm: 0, port: { type: 'file', encoding: 'utf8' }
      },
      datasets: {
        数据: { name: '数据', columns: ['名称'], rows: [['甲'], ['乙'], ['丙'], ['丁']] }
      },
      objects: [{
        id: 'text-1', type: 'text', x: 4, y: 4, w: 40, h: 6, rotation: 0,
        fontFamily: 'Arial', fontSize: 4, bold: false, align: 'left', color: '#000000',
        source: { kind: 'database', dataset: '数据', field: '名称', recordOffset: 0 }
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
    await w.locator('[data-testid="print-dock"]').waitFor({ timeout: 15_000 })
    const position = w.locator('[data-testid="print-record-position"]')
    await expect(position).toHaveText('[ 1 / 4 ]')
    const canvasBefore = await w.locator('canvas.lower-canvas').evaluate((canvas) => (canvas as HTMLCanvasElement).toDataURL())

    await w.locator('[data-testid="toolbar"] [title="打印"]').click()
    await w.locator('[data-testid="print-dialog-count"]').fill('2')
    await w.locator('[data-testid="print-dialog-submit"]').click()

    // 打印 2 条后光标推进到第 3 条，画布上的数据库内容也随之切换。
    await expect(position).toHaveText('[ 3 / 4 ]', { timeout: 15_000 })
    await expect.poll(async () =>
      w.locator('canvas.lower-canvas').evaluate((canvas) => (canvas as HTMLCanvasElement).toDataURL())
    ).not.toBe(canvasBefore)

    // 下一次打印对话框的起始记录也跟随到第 3 条。
    await w.locator('[data-testid="toolbar"] [title="打印"]').click()
    await expect(w.locator('[data-testid="print-dialog-start-record"]')).toHaveValue('3')
  } finally {
    await launched.close()
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
})

test('导入/替换数据库后标签序号和记录定位回到第一条', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-record-reset-'))
  const path = join(dir, 'record-reset.msdx')
  const csv = join(dir, 'replace.csv')
  await writeFile(path, JSON.stringify({
    format: 'maxlabel-msdx',
    version: 2,
    app: 'MaxLabel',
    doc: {
      version: 2,
      name: '记录重置',
      widthMm: 60,
      heightMm: 40,
      datasets: {
        数据: { name: '数据', columns: ['名称'], rows: [['甲'], ['乙'], ['丙'], ['丁']] }
      },
      objects: [{
        id: 'text-1', type: 'text', x: 4, y: 4, w: 40, h: 6, rotation: 0,
        fontFamily: 'Arial', fontSize: 4, bold: false, align: 'left', color: '#000000',
        source: { kind: 'database', dataset: '数据', field: '名称', recordOffset: 0 }
      }]
    }
  }), 'utf8')
  await writeFile(csv, '名称\n新一\n新二\n', 'utf8')
  const launched = await launchApp({ MAXLABEL_OPEN_PATH: path })
  const w = launched.window
  try {
    await openFixture(w)
    const position = w.locator('[data-testid="print-record-position"]')
    await w.locator('[data-testid="print-record-next"]').click()
    await w.locator('[data-testid="print-record-next"]').click()
    await expect(position).toHaveText('[ 3 / 4 ]')

    // 导入/替换数据集后，序号和定位回到新数据集的第一条（手动「更新数据库」刷新则保持不变）。
    await w.locator('[data-menu-title="数据库(D)"]').click()
    await w.locator('[data-menu-item="设置数据库(D)..."]').click()
    await w.locator('[data-testid="database-import-select"]').click()
    await w.locator('input[type="file"][accept*=".csv"]').setInputFiles(csv)
    await w.locator('[data-testid="database-import-confirmation"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="database-import-confirm"]').click()
    await w.getByRole('button', { name: '关闭' }).last().click()

    await expect(position).toHaveText('[ 1 / 2 ]')
  } finally {
    await launched.close()
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
})

test('右侧打印面板显示数据库位置，并可前后浏览和直接跳转', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-record-nav-'))
  const path = join(dir, 'record-nav.msdx')
  await writeFile(path, JSON.stringify({
    format: 'maxlabel-msdx',
    version: 2,
    app: 'MaxLabel',
    doc: {
      version: 2,
      name: '数据库导航',
      widthMm: 60,
      heightMm: 40,
      datasets: {
        数据: { name: '数据', columns: ['名称'], rows: [['甲'], ['乙'], ['丙'], ['丁']] }
      },
      objects: [{
        id: 'text-1', type: 'text', x: 4, y: 4, w: 40, h: 6, rotation: 0,
        fontFamily: 'Arial', fontSize: 4, bold: false, align: 'left', color: '#000000',
        source: { kind: 'database', dataset: '数据', field: '名称', recordOffset: 0 }
      }]
    }
  }), 'utf8')
  const launched = await launchApp({ MAXLABEL_OPEN_PATH: path })
  const w = launched.window
  try {
    await openFixture(w)
    const position = w.locator('[data-testid="print-record-position"]')
    await expect(position).toHaveText('[ 1 / 4 ]')

    // 导航按钮/输入框在同一行，位置单独一行，避免窄面板里换行。
    const navBoxes = await Promise.all(
      ['first', 'prev', 'input', 'goto', 'next', 'last']
        .map((name) => w.locator(`[data-testid="print-record-${name}"]`).boundingBox())
    )
    const top = navBoxes.map((box) => Math.round(box?.y ?? -1))
    expect(new Set(top).size).toBe(1)
    const positionBox = await position.boundingBox()
    expect(positionBox!.y).toBeLessThan(navBoxes[0]!.y)

    await w.locator('[data-testid="print-record-next"]').click()
    await expect(position).toHaveText('[ 2 / 4 ]')
    await w.locator('[data-testid="print-record-last"]').click()
    await expect(position).toHaveText('[ 4 / 4 ]')
    await w.locator('[data-testid="print-record-prev"]').click()
    await expect(position).toHaveText('[ 3 / 4 ]')
    await w.locator('[data-testid="print-record-first"]').click()
    await expect(position).toHaveText('[ 1 / 4 ]')

    const input = w.locator('[data-testid="print-record-input"]')
    await input.fill('3')
    await input.press('Enter')
    await expect(position).toHaveText('[ 3 / 4 ]')
  } finally {
    await launched.close()
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
})

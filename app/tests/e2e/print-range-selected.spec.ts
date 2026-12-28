import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, expect } from '@playwright/test'
import { launchApp, openFixture } from './fixtures/electron-app'

for (const previewFirst of [false, true]) test((previewFirst ? '预览转打印 ' : '直接打印 ') + '打印对话框选择已选记录范围，按逗号和区间只打印选中的数据库行', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-print-range-'))
  const path = join(dir, 'print-range.msdx')
  const out = join(dir, 'selected.prn')
  await writeFile(path, JSON.stringify({
    format: 'maxlabel-msdx',
    version: 2,
    app: 'MaxLabel',
    doc: {
      version: 2,
      name: '打印范围',
      widthMm: 60,
      heightMm: 40,
      printer: {
        driver: 'tspl', dpi: 203, speed: 4, density: 8, printMode: 'thermal', labelType: 'gap',
        topOffsetMm: 0, mediaHandle: 'tear', backfeedMm: 0, port: { type: 'file', encoding: 'utf8' }
      },
      datasets: {
        数据: { name: '数据', columns: ['名称'], rows: [['A'], ['B'], ['C'], ['D'], ['E']] }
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
    await w.locator('[data-testid="toolbar"] [title="打印"]').click()
    await expect(w.locator('[data-testid="print-dialog"]')).toBeVisible()
    await expect(w.locator('[data-testid="print-dialog-range"]')).toBeVisible()
    await w.locator('[data-testid="print-dialog-range"]').selectOption('selected')
    await expect(w.locator('[data-testid="print-dialog-start-record"]')).toHaveCount(0)
    await w.locator('[data-testid="print-dialog-selected-records"]').fill('2,4-5')
    if (previewFirst) {
      const opening = launched.app.waitForEvent('window')
      await w.getByTestId('print-dialog-preview').click()
      const preview = await opening
      await expect(preview.locator('#ppage')).toHaveText('1/3')
      await preview.locator('#pprint').click()
    } else {
      await w.getByTestId('print-dialog-submit').click()
    }

    await expect.poll(async () => readFile(out, 'latin1').catch(() => ''), { timeout: 15_000 }).toContain('BITMAP')
    const output = await readFile(out, 'latin1')
    // 2,4-5 共 3 条记录 → 只输出 3 枚标签；末条为第 5 条，光标推进到最后一条。
    expect((output.match(/PRINT 1,1/g) ?? []).length).toBe(3)
    await expect(w.locator('[data-testid="print-record-position"]')).toHaveText('[ 5 / 5 ]')
  } finally {
    await launched.close()
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
})

import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, expect } from '@playwright/test'
import { launchApp, openFixture } from './fixtures/electron-app'

test('按字段内容查找 3 能定位到对应记录', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-locate-'))
  const path = join(dir, 'locate.msdx')
  await writeFile(path, JSON.stringify({
    format: 'maxlabel-msdx',
    version: 2,
    app: 'MaxLabel',
    doc: {
      version: 2,
      name: '定位记录',
      widthMm: 60,
      heightMm: 40,
      datasets: {
        'test.txt': { name: 'test.txt', columns: ['1'], rows: [['2'], ['3'], ['4'], ['5']] }
      },
      objects: [{
        id: 'text-1', type: 'text', x: 4, y: 4, w: 40, h: 6, rotation: 0,
        fontFamily: 'Arial', fontSize: 4, bold: false, align: 'left', color: '#000000',
        source: { kind: 'database', dataset: 'test.txt', field: '1', recordOffset: 0 }
      }]
    }
  }), 'utf8')
  const launched = await launchApp({ MAXLABEL_OPEN_PATH: path })
  const w = launched.window
  try {
    await openFixture(w)
    await w.keyboard.press('Control+F')
    await w.locator('[data-testid="locate-mode-field"]').check()
    await w.locator('[data-testid="locate-field-content"]').fill('3')
    await w.locator('[data-testid="locate-submit"]').click()
    await expect(w.locator('[data-testid="print-record-position"]')).toHaveText('[ 2 / 4 ]')

    // 当前记录走到最后一条后，再按内容查 3 仍应循环找到，而不是“未找到”。
    await w.locator('[data-testid="print-record-last"]').click()
    await expect(w.locator('[data-testid="print-record-position"]')).toHaveText('[ 4 / 4 ]')
    await w.keyboard.press('Control+F')
    await w.locator('[data-testid="locate-mode-field"]').check()
    await w.locator('[data-testid="locate-field-content"]').fill('3')
    await w.locator('[data-testid="locate-submit"]').click()
    await expect(w.locator('[data-testid="print-record-position"]')).toHaveText('[ 2 / 4 ]')

    // 「从头查找」忽略当前记录，从第一条开始向下找。
    await w.locator('[data-testid="print-record-last"]').click()
    await w.keyboard.press('Control+F')
    await w.locator('[data-testid="locate-mode-field"]').check()
    await w.locator('[data-testid="locate-direction"]').selectOption('from-start')
    await w.locator('[data-testid="locate-field-content"]').fill('3')
    await w.locator('[data-testid="locate-submit"]').click()
    await expect(w.locator('[data-testid="print-record-position"]')).toHaveText('[ 2 / 4 ]')
  } finally {
    await launched.close()
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
})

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

test('右侧快捷搜索框定位记录，并与定位记录对话框共享搜索条件', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-quick-locate-'))
  const path = join(dir, 'quick-locate.msdx')
  await writeFile(path, JSON.stringify({
    format: 'maxlabel-msdx',
    version: 2,
    app: 'MaxLabel',
    doc: {
      version: 2,
      name: '快捷定位',
      widthMm: 60,
      heightMm: 40,
      datasets: {
        'test.txt': { name: 'test.txt', columns: ['customer_saas_id'], rows: [['A'], ['B'], ['C'], ['D']] }
      },
      objects: [{
        id: 'text-1', type: 'text', x: 4, y: 4, w: 40, h: 6, rotation: 0,
        fontFamily: 'Arial', fontSize: 4, bold: false, align: 'left', color: '#000000',
        source: { kind: 'database', dataset: 'test.txt', field: 'customer_saas_id', recordOffset: 0 }
      }]
    }
  }), 'utf8')
  const launched = await launchApp({ MAXLABEL_OPEN_PATH: path })
  const w = launched.window
  try {
    await openFixture(w)
    const quick = w.locator('[data-testid="print-db-quick-search"]')
    await expect(quick).toBeVisible()
    await expect(quick).toContainText('customer_saas_id')
    const input = w.locator('[data-testid="print-db-search-input"]')
    await input.fill('D')
    await w.locator('[data-testid="print-db-search-submit"]').click()
    await expect(w.locator('[data-testid="print-record-position"]')).toHaveText('[ 4 / 4 ]')

    // 定位记录默认按字段内容查找，并回显右侧输入的内容。
    await w.keyboard.press('Control+F')
    await expect(w.locator('[data-testid="locate-mode-field"]')).toBeChecked()
    await expect(w.locator('[data-testid="locate-field-content"]')).toHaveValue('D')
    // 对话框里修改查找方向和内容后，右侧快捷搜索框同步。
    await w.locator('[data-testid="locate-direction"]').selectOption('from-start')
    await w.locator('[data-testid="locate-field-content"]').fill('B')
    await w.locator('[data-testid="locate-cancel"]').click()
    await expect(input).toHaveValue('B')
    await w.locator('[data-testid="print-db-search-submit"]').click()
    await expect(w.locator('[data-testid="print-record-position"]')).toHaveText('[ 2 / 4 ]')
  } finally {
    await launched.close()
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
})

test('右侧三个区域右上角的齿轮与数据库定位图标打开对应窗口', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-dock-icons-'))
  const path = join(dir, 'dock-icons.msdx')
  await writeFile(path, JSON.stringify({
    format: 'maxlabel-msdx',
    version: 2,
    app: 'MaxLabel',
    doc: {
      version: 2,
      name: '面板图标',
      widthMm: 60,
      heightMm: 40,
      datasets: {
        'test.txt': { name: 'test.txt', columns: ['name'], rows: [['A'], ['B']] }
      },
      objects: [{
        id: 'text-1', type: 'text', x: 4, y: 4, w: 40, h: 6, rotation: 0,
        fontFamily: 'Arial', fontSize: 4, bold: false, align: 'left', color: '#000000',
        source: { kind: 'database', dataset: 'test.txt', field: 'name', recordOffset: 0 }
      }]
    }
  }), 'utf8')
  const launched = await launchApp({ MAXLABEL_OPEN_PATH: path })
  const w = launched.window
  try {
    await openFixture(w)
    await w.locator('[data-testid="print-db-settings"]').click()
    await expect(w.locator('[data-testid="database-import-types"]')).toBeVisible()
    await w.keyboard.press('Escape')
    await expect(w.locator('[data-testid="database-import-types"]')).toHaveCount(0)

    await w.locator('[data-testid="print-db-locate"]').click()
    await expect(w.locator('[data-testid="locate-submit"]')).toBeVisible()
    await w.keyboard.press('Escape')
    await expect(w.locator('[data-testid="locate-submit"]')).toHaveCount(0)

    // 输入数据区域现在只管理键盘输入数据，齿轮置灰不再打开数据库设置。
    await expect(w.locator('[data-testid="print-input-settings"]')).toBeDisabled()
    await expect(w.locator('[data-testid="print-input-data"]')).toContainText('键盘输入数据')
    await expect(w.locator('[data-testid="print-input-data"]')).not.toContainText('test.txt')

    await w.locator('[data-testid="print-action-settings"]').click()
    await expect(w.locator('[data-testid="print-dialog"]')).toBeVisible()
  } finally {
    await launched.close()
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
})

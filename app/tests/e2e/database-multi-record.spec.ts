import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, expect } from '@playwright/test'
import { launchApp, openFixture } from './fixtures/electron-app'

test('导入数据库时设置单个标签上使用数据条数，数据源可选同一标签中的第几条记录', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-db-multi-'))
  const path = join(dir, 'multi-db.msdx')
  const csv = join(dir, 'multi.csv')
  await writeFile(csv, '名称\n甲\n乙\n丙\n丁\n', 'utf8')
  await writeFile(path, JSON.stringify({
    format: 'maxlabel-msdx', version: 3, app: 'MaxLabel',
    doc: {
      version: 3, name: '单标签多记录', widthMm: 60, heightMm: 40,
      objects: [{
        id: 'text-1', type: 'text', x: 4, y: 4, w: 40, h: 8, rotation: 0,
        fontFamily: 'Arial', fontSize: 5, bold: false, align: 'left', color: '#000000',
        source: { kind: 'database', dataset: 'multi', field: '名称', recordOffset: 0, sampleValue: '占位' }
      }]
    }
  }), 'utf8')
  const launched = await launchApp({ MAXLABEL_OPEN_PATH: path })
  const w = launched.window
  try {
    await openFixture(w)
    await w.locator('[data-menu-title="数据库(D)"]').click()
    await w.locator('[data-menu-item="设置数据库(D)..."]').click()
    await w.locator('[data-testid="database-import-types"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="database-import-select"]').click()
    await w.locator('input[type="file"][accept*=".csv"]').setInputFiles(csv)
    await w.locator('[data-testid="database-import-confirmation"]').waitFor({ timeout: 10_000 })

    // 导入数据库时可填写「单个标签上使用数据条数」，默认 1。
    const perLabel = w.locator('[data-testid="database-import-records-per-label"]')
    await expect(perLabel).toHaveValue('1')
    await expect(w.locator('[data-testid="database-import-confirmation"]')).toContainText('单个标签上使用数据条数')
    await perLabel.fill('2')
    await w.locator('[data-testid="database-import-confirm"]').click()
    await w.getByRole('button', { name: '关闭' }).last().click()

    await w.locator('[data-testid="template-edit-area"]').click({ position: { x: 60, y: 40 } })
    await w.keyboard.press('Control+A')
    await w.locator('[data-testid="format-props"]').click()
    await w.locator('[data-testid="object-props-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="object-props-tab-datasource"]').click()

    // 每标签 2 条记录：字段后面的下拉可选 1/2，写回 recordOffset。
    const offset = w.locator('[data-testid="database-record-offset"]')
    await expect(offset).toBeVisible()
    expect(await offset.locator('option').allTextContents()).toEqual(['1', '2'])
    await expect(offset).toHaveValue('1')
    await offset.selectOption('2')
    await expect(offset).toHaveValue('2')

    // 关闭再打开仍保留选择。
    await w.locator('[data-testid="object-props-ok"]').click()
    await w.locator('[data-testid="object-props-dialog"]').waitFor({ state: 'hidden', timeout: 10_000 })
    await w.locator('[data-testid="format-props"]').click()
    await w.locator('[data-testid="object-props-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="object-props-tab-datasource"]').click()
    await expect(w.locator('[data-testid="database-record-offset"]')).toHaveValue('2')
  } finally {
    await launched.close()
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
})

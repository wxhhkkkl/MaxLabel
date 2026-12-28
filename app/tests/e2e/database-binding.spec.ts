import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, expect } from '@playwright/test'
import { launchApp, openFixture } from './fixtures/electron-app'

/** 只是一个「绑定悬空」的数据库文字对象：数据集 Database1 不在文档里。 */
function danglingDoc(name: string) {
  return {
    format: 'maxlabel-msdx',
    version: 2,
    app: 'MaxLabel',
    doc: {
      version: 2,
      name,
      widthMm: 60,
      heightMm: 40,
      objects: [{
        id: 'text-1', type: 'text', x: 4, y: 4, w: 40, h: 6, rotation: 0,
        fontFamily: 'Arial', fontSize: 4, bold: false, align: 'left', color: '#000000',
        source: { kind: 'database', dataset: 'Database1', field: '商品名称', recordOffset: 0, sampleValue: '占位值' }
      }]
    }
  }
}

const electronMajor = Number(String(JSON.parse(readFileSync(join(__dirname, '../../package.json'), 'utf8')).devDependencies?.electron ?? '0').replace(/^\D+/, '').split('.')[0])

test('SQLite auto-refresh requires local approval and preserves duplicate columns and large integers', async () => {
  // Electron 22 (Win7) 的 Node 16 没有内置 node:sqlite，该能力只在较新 Electron 运行时生效。
  test.skip(electronMajor < 35, 'Electron runtime does not include node:sqlite')
  const launched = await launchApp()
  try {
    const filePath = join(launched.userDataDir, 'sample.sqlite')
    await writeFile(filePath, '')
    const result = await launched.window.evaluate(async (filePath) => {
      const connection = {
        id: 'test-sqlite', name: 'SQLite', driver: 'sqlite', filePath, autoRefresh: true,
        sql: 'SELECT 10 AS quantity, 9007199254740993 AS quantity'
      }
      const db = window.maxlabel.db
      const beforeApproval = await db.query(connection, connection.sql, undefined, true)
      const approved = await db.saveSecret(connection)
      const afterApproval = await db.query(connection, connection.sql, undefined, true)
      const differentQuery = await db.query(connection, 'SELECT 11 AS quantity', undefined, true)
      return { beforeApproval, approved, afterApproval, differentQuery }
    }, filePath)
    expect(result.beforeApproval).toMatchObject({ ok: false, messageKey: 'error.dbAutoRefreshApproval' })
    expect(result.approved.ok).toBe(true)
    expect(result.afterApproval).toEqual({ ok: true, rows: [{ quantity: '10', quantity_2: '9007199254740993' }] })
    expect(result.differentQuery).toMatchObject({ ok: false, messageKey: 'error.dbAutoRefreshApproval' })
  } finally {
    await launched.close()
  }
})

test('单数据库模式下不再显示数据集选择，字段直接对到唯一数据集', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-db-bind-'))
  const path = join(dir, 'db-bind.msdx')
  // 模拟 lsdx 导入后的状态：数据源绑在 Database1 / 商品名称 上，但文档里没有这个数据集。
  await writeFile(path, JSON.stringify({
    format: 'maxlabel-msdx',
    version: 2,
    app: 'MaxLabel',
    doc: {
      version: 2,
      name: 'DB 绑定',
      widthMm: 60,
      heightMm: 40,
      datasets: { 数据: { name: '数据', columns: ['商品名称'], rows: [['多头仙子之吻'], ['母齐娅小姐']] } },
      objects: [{
        id: 'text-1', type: 'text', x: 4, y: 4, w: 40, h: 6, rotation: 0,
        fontFamily: 'Arial', fontSize: 4, bold: false, align: 'left', color: '#000000',
        source: { kind: 'database', dataset: 'Database1', field: '商品名称', recordOffset: 0 }
      }]
    }
  }), 'utf8')

  const launched = await launchApp({ MAXLABEL_OPEN_PATH: path })
  const w = launched.window
  try {
    await openFixture(w)
    await w.locator('[data-testid="template-edit-area"]').click({ position: { x: 60, y: 40 } })
    await w.keyboard.press('Control+A')
    await w.locator('[data-testid="format-props"]').click()
    await w.locator('[data-testid="object-props-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="object-props-tab-datasource"]').click()

    const fieldSelect = w.locator('[data-testid="database-field"]')
    // 只有一个数据库时不再需要选择数据集；源里的历史名称直接落到唯一数据集。
    await expect(w.locator('[data-testid="database-dataset"]')).toHaveCount(0)
    await expect(w.locator('[data-testid="database-single-dataset"]')).toContainText('数据')
    await expect(fieldSelect).toHaveValue('商品名称')
  } finally {
    await launched.close()
  }
})

test('新导入数据集时，悬空的字段绑定自动接上', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-db-auto-'))
  const path = join(dir, 'auto-link.msdx')
  const csv = join(dir, '价格表.csv')
  await writeFile(path, JSON.stringify(danglingDoc('自动接线')), 'utf8')
  await writeFile(csv, '商品名称,等级\n多头仙子之吻,B\n母齐娅小姐,C\n', 'utf8')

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
    await w.locator('[data-testid="database-import-confirm"]').click()
    await w.getByRole('button', { name: '关闭' }).last().click()

    await w.locator('[data-testid="template-edit-area"]').click({ position: { x: 60, y: 40 } })
    await w.keyboard.press('Control+A')
    await w.locator('[data-testid="format-props"]').click()
    await w.locator('[data-testid="object-props-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="object-props-tab-datasource"]').click()
    // 单数据库模式不再显示数据集下拉；新数据集里的同名字段已自动接上。
    await expect(w.locator('[data-testid="database-dataset"]')).toHaveCount(0)
    await expect(w.locator('[data-testid="database-field"]')).toHaveValue('商品名称')
  } finally {
    await launched.close()
  }
})

test('模版无名默认列（字段 1）在新数据集同样排除首行时按列序号绑定', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-db-unnamed-'))
  const path = join(dir, 'unnamed.msdx')
  const csv = join(dir, '无表头.csv')
  const doc = danglingDoc('无名列自动接线')
  const text = doc.doc.objects[0]
  text.source = { kind: 'database', dataset: 'Database78', field: '字段 1', recordOffset: 0, sampleValue: '旧值' } as never
  await writeFile(path, JSON.stringify(doc), 'utf8')
  await writeFile(csv, '甲,乙\n丙,丁\n', 'utf8')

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
    await w.locator('[data-testid="database-import-header"]').uncheck()
    await w.locator('[data-testid="database-import-confirm"]').click()
    await w.getByRole('button', { name: '关闭' }).last().click()

    await w.locator('[data-testid="template-edit-area"]').click({ position: { x: 60, y: 40 } })
    await w.keyboard.press('Control+A')
    await w.locator('[data-testid="format-props"]').click()
    await w.locator('[data-testid="object-props-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="object-props-tab-datasource"]').click()
    await expect(w.locator('[data-testid="database-field"]')).toHaveValue('列1')
  } finally {
    await launched.close()
  }
})

test('数据源绑定数据库字段时，示例显示当前记录的字段值并随记录指针切换', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-db-example-'))
  const path = join(dir, 'db-example.msdx')
  await writeFile(path, JSON.stringify({
    format: 'maxlabel-msdx', version: 3, app: 'MaxLabel',
    doc: {
      version: 3, name: '数据库示例', widthMm: 60, heightMm: 40,
      datasets: {
        执行结果10: { name: '执行结果10', columns: ['customer_id'], rows: [['C001'], ['C002']] }
      },
      objects: [{
        id: 'text-1', type: 'text', x: 4, y: 4, w: 40, h: 8, rotation: 0,
        fontFamily: 'Arial', fontSize: 5, bold: false, align: 'left', color: '#000000',
        source: { kind: 'database', dataset: '执行结果10', field: 'customer_id', recordOffset: 0 }
      }]
    }
  }), 'utf8')
  const launched = await launchApp({ MAXLABEL_OPEN_PATH: path })
  const w = launched.window
  try {
    await openFixture(w)
    await w.locator('[data-testid="template-edit-area"]').click({ position: { x: 60, y: 40 } })
    await w.keyboard.press('Control+A')
    await w.locator('[data-testid="format-props"]').click()
    await w.locator('[data-testid="object-props-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="object-props-tab-datasource"]').click()
    await expect(w.locator('[data-testid="source-example"]')).toContainText('C001')
    await expect(w.locator('[data-testid="source-example"]')).not.toContainText('customer_id')
    await w.locator('[data-testid="object-props-cancel"]').click()
    await w.locator('[data-testid="object-props-dialog"]').waitFor({ state: 'hidden', timeout: 10_000 })

    await w.locator('[data-testid="print-record-next"]').click()
    await expect(w.locator('[data-testid="print-record-position"]')).toHaveText('[ 2 / 2 ]')
    await w.locator('[data-testid="format-props"]').click()
    await w.locator('[data-testid="object-props-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="object-props-tab-datasource"]').click()
    await expect(w.locator('[data-testid="source-example"]')).toContainText('C002')
  } finally {
    await launched.close()
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
})

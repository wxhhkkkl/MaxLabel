import { describe, expect, it, vi } from 'vitest'
import { translate } from '@shared/i18n/translate'
import type { LabelDoc } from '@shared/domain/document'
import { normalizeDataset } from '@shared/domain/document'
import { useDataManagement } from '@/features/data/useDataManagement'
import type { DocTab } from '@/features/workspace/useDocumentWorkspace'

vi.mock('react', () => ({ useCallback: (fn: unknown) => fn }))

type QueryResolver = (result: { ok: boolean; rows: Array<Record<string, string>>; error?: string }) => void

function fixture(overrides: Partial<LabelDoc> = {}) {
  let doc: LabelDoc = {
    version: 1,
    name: 'test',
    widthMm: 50,
    heightMm: 30,
    objects: [],
    connections: { db: { id: 'db', name: 'db', driver: 'sqlite', autoRefresh: true, sql: 'select', datasetName: 'db' } },
    datasets: { db: { name: 'db', columns: ['id'], rows: [['1']] } },
    ...overrides
  }
  const requests: QueryResolver[] = []
  const readDatasetSource = vi.fn(async (): Promise<{ ok: boolean; base64?: string; fileName?: string; message?: string }> => ({ ok: false, message: '源文件不存在' }))
  ;(globalThis as { window?: unknown }).window = {
    maxlabel: {
      readDatasetSource,
      db: {
        query: () => new Promise<{ ok: boolean; rows: Array<Record<string, string>> }>((resolve) => requests.push(resolve)),
        cancel: async () => ({ ok: true })
      }
    }
  }
  const tabsRef: { current: DocTab[] } = {
    current: [{
      key: 'tab',
      title: 'test',
      doc,
      selectedId: null,
      count: 1,
      copies: 1,
      datasetName: '',
      zoom: 1,
      tool: 'select',
      recordIdx: 0,
      startLabel: 0,
      dirty: false,
      revision: 0
    }]
  }
  const statuses: string[] = []
  const saveDbSecret = vi.fn(async () => undefined)
  const resetRecord = vi.fn()
  const management = useDataManagement({
    doc,
    active: 'tab',
    tabsRef,
    dbSecretOperationsRef: { current: new Map() },
    patchDocument: (_key, patch) => {
      doc = patch(doc)
      tabsRef.current[0] = { ...tabsRef.current[0], doc, revision: tabsRef.current[0].revision + 1 }
    },
    applyDocument: (patch) => {
      doc = patch(doc)
    },
    resetMutationGrouping: () => undefined,
    saveDbSecret,
    resetRecord,
    setStatus: (status) => statuses.push(status),
    tr: (key, params) => translate('zh-CN', key, params)
  })
  return {
    management,
    requests,
    readDatasetSource,
    tabsRef,
    statuses,
    saveDbSecret,
    resetRecord,
    read: () => doc,
    edit(patch: (doc: LabelDoc) => LabelDoc) {
      doc = patch(doc)
      tabsRef.current[0] = { ...tabsRef.current[0], doc, revision: tabsRef.current[0].revision + 1 }
    }
  }
}

it('removes a connection from the template without revoking its shared local credentials', () => {
  const f = fixture()
  f.management.handleConnectionDelete('db')
  expect(f.read().connections?.db).toBeUndefined()
  expect(f.saveDbSecret).not.toHaveBeenCalled()
})

describe('record cursor after database updates', () => {
  it.each([
    ['dataset import', (f: ReturnType<typeof fixture>) => f.management.handleDataImport({ name: 'new', columns: ['id'], rows: [['1']] })],
    ['dataset replacement', (f: ReturnType<typeof fixture>) => f.management.handleImportReplace('db', { name: 'db', columns: ['id'], rows: [['2']] })],
    ['replace all datasets', (f: ReturnType<typeof fixture>) => f.management.handleDataReplaceAll({ name: 'only', columns: ['id'], rows: [['3']] })],
    ['dataset deletion', (f: ReturnType<typeof fixture>) => f.management.handleDataDelete('db')]
  ])('moves the current record back to the first row after %s', (_label, update) => {
    const f = fixture()
    update(f)
    expect(f.resetRecord).toHaveBeenCalledTimes(1)
  })

  it('keeps the current record after a manual database refresh', async () => {
    const f = fixture()
    const pending = f.management.handleDbRefresh()
    await Promise.resolve()
    f.requests[0]({ ok: true, rows: [{ id: '2' }] })
    await pending
    expect(f.resetRecord).not.toHaveBeenCalled()
  })

  it('manual refresh re-queries SQL connections even when print auto-refresh is off', async () => {
    const f = fixture({ connections: { db: { id: 'db', name: 'db', driver: 'sqlite', autoRefresh: false, sql: 'select', datasetName: 'db' } } })
    const pending = f.management.handleDbRefresh()
    await Promise.resolve()
    expect(f.requests).toHaveLength(1)
    f.requests[0]({ ok: true, rows: [{ id: '2' }] })
    await pending
    expect(f.read().datasets?.db.rows).toEqual([['2']])
    expect(f.resetRecord).not.toHaveBeenCalled()
  })

  it('reports when there is no SQL connection to refresh', async () => {
    const f = fixture({ connections: {} })
    await f.management.handleDbRefresh()
    expect(f.statuses.at(-1)).toMatch(/没有可更新的数据库连接/)
    expect(f.resetRecord).not.toHaveBeenCalled()
  })

  it('manual refresh re-reads CSV/TXT/Excel datasets from their source file', async () => {
    const f = fixture({
      connections: {},
      datasets: {
        file: {
          name: 'file',
          columns: ['old'],
          rows: [['old']],
          sourcePath: 'C:/data/items.csv',
          sourceFormat: { delimiter: ';', hasHeader: true }
        }
      }
    })
    f.readDatasetSource.mockResolvedValueOnce({
      ok: true,
      base64: Buffer.from('名称;数量\n苹果;12\n梨;8', 'utf8').toString('base64'),
      fileName: 'items.csv'
    })
    await f.management.handleDbRefresh()
    expect(f.readDatasetSource).toHaveBeenCalledWith('C:/data/items.csv')
    expect(f.read().datasets?.file.columns).toEqual(['名称', '数量'])
    expect(f.read().datasets?.file.rows).toEqual([['苹果', '12'], ['梨', '8']])
    expect(f.read().datasets?.file.name).toBe('file')
    expect(f.resetRecord).not.toHaveBeenCalled()
    expect(f.statuses.at(-1)).toMatch(/数据库已更新/)
  })

  it('reports a missing source file and keeps the existing dataset', async () => {
    const f = fixture({
      connections: {},
      datasets: { file: { name: 'file', columns: ['a'], rows: [['1']], sourcePath: 'C:/data/missing.csv' } }
    })
    await f.management.handleDbRefresh()
    expect(f.statuses.at(-1)).toMatch(/更新数据集.*失败/)
    expect(f.read().datasets?.file.rows).toEqual([['1']])
    expect(f.resetRecord).not.toHaveBeenCalled()
  })

  it('print-time auto refresh does not read file datasets', async () => {
    const f = fixture({
      connections: {},
      datasets: { file: { name: 'file', columns: ['a'], rows: [['1']], sourcePath: 'C:/data/items.csv' } }
    })
    await f.management.refreshAutoDb()
    expect(f.readDatasetSource).not.toHaveBeenCalled()
  })

  it('print-time auto refresh still skips connections without autoRefresh', async () => {
    const f = fixture({ connections: { db: { id: 'db', name: 'db', driver: 'sqlite', autoRefresh: false, sql: 'select', datasetName: 'db' } } })
    const result = await f.management.refreshAutoDb()
    expect(result.error).toBeNull()
    expect(f.requests).toHaveLength(0)
    expect(f.read().datasets?.db.rows).toEqual([['1']])
  })

  it('keeps the current record when the print-time auto-refresh runs', async () => {
    const f = fixture()
    const pending = f.management.refreshAutoDb()
    await Promise.resolve()
    f.requests[0]({ ok: true, rows: [{ id: '2' }] })
    await pending
    expect(f.resetRecord).not.toHaveBeenCalled()
  })
})

describe('database auto-refresh', () => {
  it.each([
    ['dataset import', (f: ReturnType<typeof fixture>) => f.edit((doc) => ({ ...doc, datasets: { ...doc.datasets, imported: { name: 'imported', columns: ['id'], rows: [['3']] } } }))],
    ['dataset deletion', (f: ReturnType<typeof fixture>) => f.edit((doc) => ({ ...doc, datasets: {} }))],
    ['row edit', (f: ReturnType<typeof fixture>) => f.edit((doc) => ({ ...doc, datasets: { db: { ...doc.datasets!.db, rows: [['99']] } } }))],
    ['tab close', (f: ReturnType<typeof fixture>) => { f.tabsRef.current = [] }]
  ])('cancels when the document changes (%s)', async (_label, mutate) => {
    const f = fixture()
    const pending = f.management.refreshAutoDb()
    await Promise.resolve()
    mutate(f)
    const expected = f.read()
    f.requests[0]({ ok: true, rows: [{ id: '2' }] })
    expect((await pending).error).toMatch(/取消刷新/)
    expect(f.read()).toBe(expected)
  })

  it('keeps the latest request and ignores the stale one', async () => {
    const f = fixture()
    const first = f.management.refreshAutoDb()
    const second = f.management.refreshAutoDb()
    await Promise.resolve()
    f.requests[1]({ ok: true, rows: [{ id: '3' }] })
    expect((await second).error).toBeNull()
    f.requests[0]({ ok: true, rows: [{ id: '2' }] })
    expect((await first).error).toMatch(/取消刷新/)
    expect(f.read().datasets?.db.rows).toEqual([['3']])
  })

  it('uses the print-specific cancellation message when a revision is expected', async () => {
    const f = fixture()
    const pending = f.management.refreshAutoDb(f.read(), 'tab', 0)
    await Promise.resolve()
    f.edit((doc) => ({ ...doc, name: 'edited' }))
    f.requests[0]({ ok: true, rows: [{ id: '2' }] })
    expect((await pending).error).toMatch(/取消打印/)
  })
})

describe('dataset column normalization and field rename', () => {
  it('imports a headerless dataset and binds unnamed template columns by position', () => {
    const objects = [{
      id: 't', type: 'text' as const, x: 0, y: 0, w: 10, h: 5, rotation: 0,
      fontFamily: 'Arial', fontSize: 3, bold: false, align: 'left' as const, color: '#000',
      source: { kind: 'database' as const, dataset: 'Database78', field: '字段 1', sampleValue: '旧值' }
    }]
    const headerless = { name: '新数据', columns: ['列1', '列2'], rows: [['甲', '乙']], sourceFormat: { delimiter: ',' as const, hasHeader: false } }
    const imported = fixture({ objects })
    imported.management.handleDataImport(headerless)
    expect((imported.read().objects[0] as { source: unknown }).source).toMatchObject({ dataset: '新数据', field: '列1' })

    const replaced = fixture({ objects })
    replaced.management.handleDataReplaceAll(headerless)
    expect((replaced.read().objects[0] as { source: unknown }).source).toMatchObject({ dataset: '新数据', field: '列1' })

    // 新数据集带表头（列名不同）时不能按位置硬绑。
    const headed = fixture({ objects })
    headed.management.handleDataReplaceAll({ name: '带表头', columns: ['名称', '等级'], rows: [['甲', '乙']], sourceFormat: { delimiter: ',', hasHeader: true } })
    expect((headed.read().objects[0] as { source: unknown }).source).toMatchObject({ dataset: 'Database78', field: '字段 1' })
  })

  it('guarantees globally unique, independently addressable and idempotent columns', () => {
    for (const columns of [['id', 'id', 'id_2'], ['id', 'id', 'id_2', 'id_3', 'id'], [' id ', 'id', 'id_2'], ['', '列1', '列1_2']]) {
      const dataset = normalizeDataset({ name: 'db', columns, rows: [columns.map((_, index) => String(index))] }, 'db')
      expect(new Set(dataset.columns).size).toBe(columns.length)
      for (const [index, field] of dataset.columns.entries()) {
        expect(dataset.rows[0][dataset.columns.indexOf(field)]).toBe(String(index))
      }
      expect(normalizeDataset(dataset, 'db')).toEqual(dataset)
    }
    expect(normalizeDataset({ name: 'db', columns: ['id', 'id', 'id_2'], rows: [] }, 'db').columns).toEqual(['id', 'id_3', 'id_2'])
  })

  it('rejects invalid renames and updates columns and object bindings', () => {
    let doc: LabelDoc = {
      version: 1,
      name: 'rename',
      widthMm: 50,
      heightMm: 30,
      datasets: { db: { name: 'db', columns: ['id', 'price'], rows: [['A', '100']] } },
      objects: [{ id: 'text', type: 'text', x: 0, y: 0, w: 10, h: 5, rotation: 0, fontFamily: 'Arial', fontSize: 3, bold: false, align: 'left', color: '#000', source: { kind: 'database', dataset: 'db', field: 'price' } }]
    }
    const statuses: string[] = []
    const management = useDataManagement({
      doc,
      active: 'tab',
      tabsRef: { current: [] },
      dbSecretOperationsRef: { current: new Map() },
      patchDocument: () => undefined,
      applyDocument: (patch) => {
        doc = patch(doc)
      },
      resetMutationGrouping: () => undefined,
      saveDbSecret: async () => undefined,
      resetRecord: () => undefined,
      setStatus: (status) => statuses.push(status),
      tr: (key, params) => translate('zh-CN', key, params)
    })

    const before = doc
    for (const name of ['id', ' id ', '', 'x'.repeat(4097)]) {
      management.handleRenameField('db', 'price', name)
      expect(doc).toBe(before)
      expect(statuses.at(-1)).toMatch(/失败/)
    }

    management.handleRenameField('db', 'price', ' amount ')
    expect(doc.datasets?.db.columns).toEqual(['id', 'amount'])
    expect((doc.objects[0] as { source: { field: string } }).source.field).toBe('amount')
    expect(doc.datasets?.db.rows).toEqual([['A', '100']])

    management.handleRenameField('db', 'amount', 'total')
    expect(doc.datasets?.db.columns).toEqual(['id', 'total'])
    expect((doc.objects[0] as { source: { field: string } }).source.field).toBe('total')
  })
})

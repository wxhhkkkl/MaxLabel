import { useCallback } from 'react'
import type { Dataset, DbConnectionConfig, LabelDoc } from '../../../../shared/domain'
import { normalizeDataset, uid } from '../../../../shared/domain'
import { rebindMissingSources, renameDatasetFieldReferences, replaceDatasetReferences } from '../../../../shared/domain/objects'
import type { DocTab } from '../workspace/useDocumentWorkspace'
import { reloadDatasetFromSource } from './reloadDatasetSource'

interface Deps {
  doc?: LabelDoc
  active: string
  tabsRef: { current: DocTab[] }
  dbSecretOperationsRef: { current: Map<string, Promise<void>> }
  patchDocument: (key: string, patch: (doc: LabelDoc) => LabelDoc, options?: { bypassElementRestriction?: boolean }) => void
  applyDocument: (patch: (doc: LabelDoc) => LabelDoc, options?: { coalesceKey?: string }) => void
  resetMutationGrouping: () => void
  /** 数据集内容变化后把当前标签记录/定位重置到第一条。 */
  resetRecord: () => void
  saveDbSecret: (connection: DbConnectionConfig, password?: string, remove?: boolean) => Promise<void>
  setStatus: (status: string) => void
  tr: (key: string, params?: Record<string, string | number>) => string
}

export function useDataManagement({ doc, active, tabsRef, dbSecretOperationsRef, patchDocument, applyDocument, resetMutationGrouping, resetRecord, saveDbSecret, setStatus, tr }: Deps) {
  const refreshAutoDb = useCallback(async (sourceDoc: LabelDoc | undefined = doc, tabKey: string = active, expectedRevision?: number, signal?: AbortSignal, options: { manual?: boolean; previewOnly?: boolean } = {}): Promise<{ doc: LabelDoc | undefined; error: string | null; revision?: number }> => {
    if (!sourceDoc) return { doc: sourceDoc, error: null }
    const sourceTab = tabsRef.current.find((tab) => tab.key === tabKey)
    const revision = expectedRevision ?? sourceTab?.revision
    const changed = () => revision === undefined || tabsRef.current.find((tab) => tab.key === tabKey)?.revision !== revision
    const changeError = expectedRevision === undefined ? tr('status.dbChangedRefresh') : tr('status.dbChangedPrint')
    if (changed() || (expectedRevision === undefined && sourceTab?.doc !== sourceDoc)) return { doc: sourceDoc, error: changeError }
    let nextDoc = sourceDoc
    for (const connection of Object.values(sourceDoc.connections ?? {})) {
      // 手动「更新数据库」刷新所有带 SQL 的连接；仅在打印前自动刷新时看 autoRefresh 开关。
      if (!connection.sql) continue
      if (!options.manual && !connection.autoRefresh) continue
      await dbSecretOperationsRef.current.get(connection.id)?.catch(() => {})
      const requestId = uid()
      const cancelRequest = () => { void window.maxlabel.db.cancel(requestId).catch(() => {}) }
      signal?.addEventListener('abort', cancelRequest, { once: true })
      let result: Awaited<ReturnType<typeof window.maxlabel.db.query>>
      try {
        if (signal?.aborted) return { doc: sourceDoc, error: tr('status.dbRefreshCanceled') }
        result = await window.maxlabel.db.query({ ...connection }, connection.sql, requestId, true)
      } catch (error) {
        return { doc: sourceDoc, error: tr('status.dbRefreshFailedNamed', { name: connection.name, message: error instanceof Error ? error.message : String(error) }) }
      } finally {
        signal?.removeEventListener('abort', cancelRequest)
      }
      if (signal?.aborted) return { doc: sourceDoc, error: tr('status.dbRefreshCanceled') }
      if (changed()) return { doc: sourceDoc, error: changeError }
      if (!result.ok) {
        const message = result.messageKey === 'error.dbAutoRefreshApproval' ? tr(result.messageKey) : result.error ?? tr('common.unknownError')
        return { doc: sourceDoc, error: tr('status.dbRefreshFailedNamed', { name: connection.name, message }) }
      }
      const name = connection.datasetName ?? connection.name
      const previous = nextDoc.datasets?.[name]
      const columns = result.rows.length ? Object.keys(result.rows[0]) : (previous?.columns ?? [])
      const rows = result.rows.map((row) => columns.map((column) => row[column] ?? ''))
      try {
        const dataset = normalizeDataset({
          name,
          columns,
          rows,
          recordsPerLabel: connection.recordsPerLabel ?? previous?.recordsPerLabel ?? 1
        }, name)
        nextDoc = { ...nextDoc, datasets: { ...(nextDoc.datasets ?? {}), [name]: dataset } }
      } catch (error) {
        return { doc: sourceDoc, error: tr('status.dbRefreshFailedNamed', { name: connection.name, message: error instanceof Error ? error.message : String(error) }) }
      }
    }
    // 手动「更新数据库」同时重新读取 CSV/TXT/Excel 数据集：按导入时的分隔符/编码/
    // 首行/工作表重新解析源文件。打印前的自动刷新不动文件数据集（避免打印时读盘）。
    if (options.manual) {
      for (const [name, dataset] of Object.entries(sourceDoc.datasets ?? {})) {
        if (!dataset.sourcePath) continue
        if (changed()) return { doc: sourceDoc, error: changeError }
        try {
          const reloaded = await reloadDatasetFromSource(dataset)
          nextDoc = { ...nextDoc, datasets: { ...(nextDoc.datasets ?? {}), [name]: reloaded } }
        } catch (error) {
          return {
            doc: sourceDoc,
            error: tr('status.datasetRefreshFailed', {
              name,
              message: error instanceof Error ? error.message : String(error)
            })
          }
        }
      }
    }
    if (nextDoc === sourceDoc) return { doc: nextDoc, error: null }
    if (changed()) return { doc: sourceDoc, error: changeError }
    const currentRevision = tabsRef.current.find((tab) => tab.key === tabKey)?.revision ?? expectedRevision ?? 0
    // 连接刷出来的数据集同样参与「悬空绑定自动接线」。
    const rebindAll = (current: LabelDoc): LabelDoc => {
      const datasets = nextDoc.datasets ?? {}
      const names = Object.keys(datasets)
      let objects = current.objects
      for (const [name, dataset] of Object.entries(datasets)) objects = rebindMissingSources(objects, name, dataset.columns, names, dataset.sourceFormat?.hasHeader)
      return objects === current.objects ? { ...current, datasets } : { ...current, datasets, objects }
    }
    const rebound = rebindAll(nextDoc)
    if (options.previewOnly) return { doc: rebound, error: null }
    resetMutationGrouping()
    patchDocument(tabKey, rebindAll, { bypassElementRestriction: true })
    return { doc: rebound, error: null, revision: currentRevision + 1 }
  }, [active, dbSecretOperationsRef, doc, patchDocument, resetMutationGrouping, tabsRef, tr])

  const handleDbRefresh = useCallback(async () => {
    try {
      const result = await refreshAutoDb(undefined, undefined, undefined, undefined, { manual: true })
      // 刷新数据库只重载数据，不改变当前打印到的记录序号（导入/替换/删除才回到第一条）。
      setStatus(result.error ?? (result.revision !== undefined ? tr('status.dbUpdated') : tr('status.dbNoRefreshable')))
    } catch (error) {
      setStatus(tr('status.dbRefreshFailed', { message: error instanceof Error ? error.message : String(error) }))
    }
  }, [refreshAutoDb, setStatus, tr])

  const handleDataImport = useCallback((data: Dataset) => {
    try {
      const normalized = normalizeDataset(data, data.name)
      applyDocument((previous) => {
        let name = normalized.name
        let suffix = 2
        while (previous.datasets?.[name]) name = `${normalized.name}(${suffix++})`
        const datasets = { ...(previous.datasets ?? {}), [name]: { ...normalized, name } }
        // 新数据集里有同名字段时，把导入 lsdx 留下的悬空绑定直接接上（不用逐个对象重选）。
        const objects = rebindMissingSources(previous.objects, name, normalized.columns, Object.keys(previous.datasets ?? {}), normalized.sourceFormat?.hasHeader)
        return { ...previous, datasets, objects }
      })
      resetRecord()
      setStatus(tr('status.datasetImported', { name: normalized.name, rows: normalized.rows.length }))
    } catch (error) {
      setStatus(tr('status.datasetImportFailed', { message: error instanceof Error ? error.message : String(error) }))
    }
  }, [applyDocument, resetRecord, setStatus, tr])

  const handleDataDelete = useCallback((name: string) => {
    applyDocument((previous) => {
      const datasets = { ...(previous.datasets ?? {}) }
      delete datasets[name]
      return { ...previous, datasets, objects: replaceDatasetReferences(previous.objects, name) }
    })
    resetRecord()
    setStatus(tr('status.datasetDeleted', { name }))
  }, [applyDocument, resetRecord, setStatus, tr])

  const handleImportReplace = useCallback((name: string, data: Dataset) => {
    try {
      const normalized = normalizeDataset({ ...data, name }, name)
      applyDocument((previous) => ({ ...previous, datasets: { ...(previous.datasets ?? {}), [name]: normalized } }))
      resetRecord()
    } catch (error) {
      setStatus(tr('status.datasetUpdateFailed', { message: error instanceof Error ? error.message : String(error) }))
    }
  }, [applyDocument, resetRecord, setStatus, tr])

  /**
   * 单数据库模式：导入第二个数据库时替换掉现有数据库，并使用新数据库自己的名称。
   * 旧数据集全部移除；字段同名的悬空绑定会自动改绑到新名称上。
   */
  const handleDataReplaceAll = useCallback((data: Dataset) => {
    try {
      const normalized = normalizeDataset(data, data.name)
      applyDocument((previous) => {
        const objects = rebindMissingSources(previous.objects, normalized.name, normalized.columns, [], normalized.sourceFormat?.hasHeader)
        return {
          ...previous,
          datasets: { [normalized.name]: { ...normalized } },
          objects
        }
      })
      resetRecord()
      setStatus(tr('status.datasetImported', { name: normalized.name, rows: normalized.rows.length }))
    } catch (error) {
      setStatus(tr('status.datasetImportFailed', { message: error instanceof Error ? error.message : String(error) }))
    }
  }, [applyDocument, resetRecord, setStatus, tr])

  const handleConnectionSave = useCallback((connection: DbConnectionConfig) => {
    const { password, ...safeConnection } = connection
    void saveDbSecret(safeConnection, password)
    applyDocument((previous) => ({ ...previous, connections: { ...(previous.connections ?? {}), [connection.id]: safeConnection } }), { coalesceKey: `connection:${connection.id}` })
  }, [applyDocument, saveDbSecret])

  const handleConnectionDelete = useCallback((id: string) => {
    // Local credentials are shared by copies of a template and outlive document edits.
    applyDocument((previous) => {
      const connections = { ...(previous.connections ?? {}) }
      delete connections[id]
      return { ...previous, connections }
    })
  }, [applyDocument])

  const handleRenameField = useCallback((name: string, field: string, newField: string) => {
    const nextField = newField.trim()
    if (!nextField || nextField.length > 4096) {
      setStatus(tr('status.fieldRenameEmpty'))
      return
    }
    applyDocument((previous) => {
      const dataset = previous.datasets?.[name]
      const index = dataset?.columns.indexOf(field) ?? -1
      if (!dataset || index < 0 || nextField === field) return previous
      if (dataset.columns.some((column, columnIndex) => columnIndex !== index && column === nextField)) {
        setStatus(tr('status.fieldRenameExists', { name: nextField }))
        return previous
      }
      const columns = dataset.columns.slice()
      columns[index] = nextField
      return {
        ...previous,
        datasets: { ...previous.datasets, [name]: { ...dataset, columns } },
        objects: renameDatasetFieldReferences(previous.objects, name, field, nextField)
      }
    }, { coalesceKey: `dataset:${name}` })
  }, [applyDocument, setStatus])

  return { refreshAutoDb, handleDbRefresh, handleDataImport, handleDataReplaceAll, handleDataDelete, handleImportReplace, handleConnectionSave, handleConnectionDelete, handleRenameField }
}

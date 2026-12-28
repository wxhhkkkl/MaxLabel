import { useEffect, useRef, useState } from 'react'
import { useI18n } from '../features/i18n/useI18n'
import { useEntitlements } from '../features/entitlement/useEntitlements'
import { openMembershipPurchase } from '../features/entitlement/entitlementActions'
import { localizeErrorText } from '../../../shared/i18n/errors.en-US'
import { localizeIpcMessage } from '../../../shared/i18n/translate'
import { formatNumber } from '../features/i18n/format'
import { localizePropertyLabel } from '../../../shared/i18n/property.en-US'
import LText from '../features/i18n/LText'

import type { Dataset, DbConnectionConfig, DbDriver } from '../types'
import type { ShareContentItem, ShareFolderItem } from '../../../shared/ipcContract'
import type { AppOptions } from './OptionsDialog'
import { fileToDataset, type TextEncoding } from '../editor/dataImport'
import { TEXT_ENCODINGS } from '../editor/encodingCatalog'
import { uid } from '../types'
import Modal, { TabPanel, TabPanels } from './Modal'
import { selectAllFromTable, tableNames, tablesQuery } from './dbTables'

interface Props {
  options?: Pick<AppOptions, 'mallBaseUrl' | 'mallTenantId'>
  datasets: Record<string, Dataset>
  connections: Record<string, DbConnectionConfig>
  onClose: () => void
  onImport: (d: Dataset) => void
  onImportReplace: (name: string, d: Dataset) => void
  /** 单数据库模式：导入第二个数据库时替换掉现有数据库。 */
  onImportReplaceAll?: (d: Dataset) => void
  onDelete: (name: string) => void
  onConnectionSave: (c: DbConnectionConfig) => void
  onConnectionDelete: (id: string) => void
  onRenameField: (name: string, field: string, newField: string) => void
}

type ImportType = 'file' | 'odbc' | 'cloud'
type TextDelimiter = 'auto' | ',' | '\t' | ';'
interface PendingFileImport {
  file: File
  preview: Dataset
  sheetNames: string[]
  /** Electron webUtils 取到的真实文件路径；虚拟文件（拖拽/网络）为空。 */
  sourcePath?: string
}

const inputStyle: React.CSSProperties = {
  width: '100%',
  padding: '6px 8px',
  border: '1px solid #D5D4CD',
  borderRadius: 6,
  fontSize: 13,
  boxSizing: 'border-box',
  fontFamily: 'inherit'
}

const DRIVERS: Array<{ value: DbDriver; label: string; hint: string }> = [
  { value: 'sqlserver', label: 'SQL Server (ODBC)', hint: '需要已安装 “ODBC Driver 17 for SQL Server”' },
  { value: 'mysql', label: 'MySQL', hint: '已安装 MySQL ODBC 驱动时走 ODBC，否则使用内置驱动' },
  { value: 'sqlite', label: 'SQLite', hint: '无需安装驱动，直接选择数据库文件' },
  { value: 'dsn', label: '已有 DSN', hint: '填写系统/用户 DSN 名称' }
]

function blankConn(): DbConnectionConfig {
  return { id: uid(), name: '', driver: 'sqlserver', authMode: 'windows', server: '', database: '', user: '', password: '', timeoutSec: 15, tableName: '' }
}

export default function DataPanel({ options, datasets, connections, onClose, onImport, onImportReplace, onImportReplaceAll, onDelete, onConnectionSave, onConnectionDelete, onRenameField }: Props) {
  const { t, language } = useI18n()
  const { state: entitlement } = useEntitlements()
  const databaseAllowed = entitlement.features.databaseSources && entitlement.editable
  const L = (text: string) => localizePropertyLabel(text, language)
  const ipcError = (result: { error?: string; messageKey?: string; messageParams?: Record<string, string | number> }, fallback: string) =>
    localizeIpcMessage(language, { message: result.error ?? '', messageKey: result.messageKey, messageParams: result.messageParams }) || fallback
  const fileRef = useRef<HTMLInputElement>(null)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState<DbConnectionConfig | null>(null)
  const [sql, setSql] = useState('SELECT * FROM [表名]')
  const [tables, setTables] = useState<string[]>([])
  const [tablesBusy, setTablesBusy] = useState(false)
  const [dbMsg, setDbMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const requestRef = useRef<string | null>(null)
  /** 字段映射编辑状态：{ 数据集名: { 原字段: 新字段 } } */
  const [fieldRename, setFieldRename] = useState<Record<string, Record<string, string>>>({})
  const [importType, setImportType] = useState<ImportType>('file')
  const [pendingImport, setPendingImport] = useState<PendingFileImport | null>(null)
  const [textDelimiter, setTextDelimiter] = useState<TextDelimiter>('auto')
  const [textHasHeader, setTextHasHeader] = useState(true)
  const [textEncoding, setTextEncoding] = useState<TextEncoding>('auto')
  const [excelSheet, setExcelSheet] = useState('')
  const [excelHasHeader, setExcelHasHeader] = useState(true)
  /** 原版「单个标签上使用数据条数」：每枚标签使用连续的多条数据库记录，默认 1。 */
  const [recordsPerLabel, setRecordsPerLabel] = useState(1)
  const [cloudScope, setCloudScope] = useState<'personal' | 'enterprise'>('personal')
  const [cloudFolders, setCloudFolders] = useState<ShareFolderItem[]>([])
  const [cloudFolderId, setCloudFolderId] = useState<number | null>(null)
  const [cloudFiles, setCloudFiles] = useState<ShareContentItem[]>([])
  const [cloudBusy, setCloudBusy] = useState(false)
  const clampRecordsPerLabel = (value: number) => {
    const n = Math.floor(Number.isFinite(value) ? value : 1)
    return Math.max(1, Math.min(100000, n))
  }
  const pendingFile = pendingImport?.file
  const pendingSourcePath = pendingImport?.sourcePath

  // 分隔符/字符集/首行字段名/工作页变化时重算预览；否则表格一直显示首次解析结果。
  useEffect(() => {
    if (!pendingFile) return
    let cancelled = false
    const isExcel = /\.(xlsx|xls)$/i.test(pendingFile.name)
    const options = {
      ...(!isExcel && textDelimiter !== 'auto' ? { delimiter: textDelimiter } : {}),
      ...(!isExcel ? { encoding: textEncoding } : {}),
      hasHeader: isExcel ? excelHasHeader : textHasHeader,
      recordsPerLabel,
      ...(isExcel && excelSheet ? { sheetName: excelSheet } : {}),
      ...(pendingSourcePath ? { sourcePath: pendingSourcePath } : {})
    }
    void fileToDataset(pendingFile, options)
      .then((preview) => {
        if (!cancelled) {
          setPendingImport((prev) => prev && prev.file === pendingFile ? { ...prev, preview } : prev)
        }
      })
      .catch((err) => {
        if (!cancelled) setError(L('导入失败：') + localizeErrorText(language, err instanceof Error ? err.message : String(err)))
      })
    return () => { cancelled = true }
  }, [pendingFile, pendingSourcePath, textDelimiter, textEncoding, textHasHeader, excelSheet, excelHasHeader, recordsPerLabel, language])

  useEffect(() => () => {
    const requestId = requestRef.current
    if (requestId) void window.maxlabel.db.cancel(requestId).catch(() => {})
  }, [])

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f) return
    try {
      setRecordsPerLabel(1)
      const d = await fileToDataset(f, { recordsPerLabel: 1 })
      if (!d.columns.length) {
        setError(L('文件为空或格式不正确'))
        return
      }
      const fileIsExcel = /\.(xlsx|xls)$/i.test(f.name)
      let sheetNames: string[] = []
      if (fileIsExcel) {
        const XLSX = await import('@e965/xlsx')
        const wb = XLSX.read(await f.arrayBuffer(), { type: 'array', sheetRows: 1 })
        sheetNames = wb.SheetNames
        setExcelSheet(sheetNames[0] ?? '')
      }
      // 取路径只是为了「查看文件」；旧 preload / 虚拟文件拿不到路径时不能连导入一起失败。
      let sourcePath = ''
      try { sourcePath = ((f as File & { path?: string }).path ?? window.maxlabel.getPathForFile?.(f) ?? '').trim() } catch { sourcePath = '' }
      setPendingImport({ file: f, preview: d, sheetNames, ...(sourcePath ? { sourcePath } : {}) })
      setError('')
    } catch (err) {
      setError(L('导入失败：') + localizeErrorText(language, err instanceof Error ? err.message : String(err)))
    }
  }

  const chooseImportType = (next: ImportType) => {
    setImportType(next)
    setPendingImport(null)
    setError('')
  }

  const confirmFileImport = async () => {
    if (!pendingImport) return
    try {
      const isExcel = /\.(xlsx|xls)$/i.test(pendingImport.file.name)
      const d = await fileToDataset(pendingImport.file, {
        ...(!isExcel && textDelimiter !== 'auto' ? { delimiter: textDelimiter } : {}),
        ...(!isExcel ? { encoding: textEncoding } : {}),
        hasHeader: isExcel ? excelHasHeader : textHasHeader,
        recordsPerLabel: clampRecordsPerLabel(recordsPerLabel),
        ...(isExcel && excelSheet ? { sheetName: excelSheet } : {}),
        ...(pendingImport.sourcePath ? { sourcePath: pendingImport.sourcePath } : {})
      })
      if (!d.columns.length) throw new Error(L('文件为空或格式不正确'))
      const existing = Object.keys(datasets)
      if (existing.length > 0 && onImportReplaceAll) {
        onImportReplaceAll(d)
      } else {
        onImport(d)
      }
      setPendingImport(null)
      setError('')
    } catch (err) {
      setError(L('导入失败：') + localizeErrorText(language, err instanceof Error ? err.message : String(err)))
    }
  }

  /** 「查看文件」：用系统默认程序打开导入时的源文件（文件被移动/删除时给出明确提示）。 */
  const openDatasetSource = async (sourcePath: string) => {
    setError('')
    try {
      const result = await window.maxlabel.openDatasetSource(sourcePath)
      if (result.ok) return
      const reason = localizeIpcMessage(language, { message: result.message ?? '', messageKey: result.messageKey, messageParams: result.messageParams }) || L('未知错误')
      setError(L('无法打开源文件：') + reason + L('。文件可能已被移动或删除，请重新导入。'))
    } catch (error) {
      setError(L('无法打开源文件：') + (error instanceof Error ? error.message : String(error)))
    }
  }

  const names = Object.keys(datasets)
  const total = names.reduce((s, n) => s + (datasets[n]?.rows.length ?? 0), 0)
  const connList = Object.values(connections)

  const patch = (p: Partial<DbConnectionConfig>) => setEditing((e) => (e ? { ...e, ...p } : e))

  const cancelPending = () => {
    const requestId = requestRef.current
    requestRef.current = null
    if (requestId) void window.maxlabel.db.cancel(requestId).catch(() => {})
    setBusy(false)
  }

  const closePanel = () => {
    cancelPending()
    onClose()
  }

  /** 连接成功后把可用的表读出来，让用户直接选表，而不是手写表名。 */
  const loadTables = async (conn: DbConnectionConfig) => {
    const query = tablesQuery(conn.driver)
    if (!query) return
    setTablesBusy(true)
    try {
      const r = await window.maxlabel.db.query({ ...conn }, query)
      if (r.ok) setTables(tableNames(r.rows))
    } finally {
      setTablesBusy(false)
    }
  }

  const doTest = async () => {
    if (!editing) return
    cancelPending()
    const requestId = uid()
    requestRef.current = requestId
    setBusy(true)
    setDbMsg('')
    setTables([])
    try {
      const r = await window.maxlabel.db.test({ ...editing }, requestId)
      if (requestRef.current !== requestId) return
      setDbMsg(r.ok ? '✓ ' + (r.message ?? L('连接成功')) : '✗ ' + ipcError(r, L('连接失败')))
      if (r.ok) void loadTables(editing)
    } catch (error) {
      if (requestRef.current !== requestId) return
      setDbMsg(L('✗ 连接失败：') + (error instanceof Error ? error.message : String(error)))
    } finally {
      if (requestRef.current === requestId) {
        requestRef.current = null
        setBusy(false)
      }
    }
  }

  /** SQLite 库文件走系统「打开」对话框，省得让用户手打路径。 */
  const selectSqliteFile = async () => {
    const picked = await window.maxlabel.pickFile({
      filters: [
        { name: L('SQLite 数据库'), extensions: ['sqlite', 'sqlite3', 'db'] },
        { name: L('所有文件'), extensions: ['*'] }
      ]
    })
    if (picked.ok && picked.path) patch({ filePath: picked.path })
  }

  const doQueryImport = async (conn: DbConnectionConfig, targetSql: string, targetName?: string) => {
    cancelPending()
    const requestId = uid()
    requestRef.current = requestId
    setBusy(true)
    setDbMsg('')
    try {
      const r = await window.maxlabel.db.query({ ...conn }, targetSql, requestId)
      if (requestRef.current !== requestId) return
      if (!r.ok) {
        setDbMsg('✗ ' + ipcError(r, L('查询失败')))
        return
      }
      const name = (targetName ?? conn.datasetName ?? conn.name) || 'dbdata'
      const perLabel = clampRecordsPerLabel(conn.recordsPerLabel ?? datasets[name]?.recordsPerLabel ?? 1)
      if (!r.rows.length) {
        const empty = { name, columns: datasets[name]?.columns ?? [], rows: [], recordsPerLabel: perLabel }
        if (Object.keys(datasets).length > 0 && onImportReplaceAll) onImportReplaceAll(empty)
        else onImportReplace(name, empty)
        setDbMsg(L('查询成功，但返回 0 行'))
        return name
      }
      const columns = Object.keys(r.rows[0])
      const rows = r.rows.map((row) => columns.map((c) => row[c] ?? ''))
      const imported = { name, columns, rows, recordsPerLabel: perLabel }
      if (Object.keys(datasets).length > 0 && onImportReplaceAll) onImportReplaceAll(imported)
      else onImportReplace(name, imported)
      setDbMsg(L('✓ 已导入数据集“') + name + L('”（') + rows.length + L(' 行）'))
      return name
    } catch (error) {
      if (requestRef.current !== requestId) return
      setDbMsg(L('✗ 查询失败：') + (error instanceof Error ? error.message : String(error)))
    } finally {
      if (requestRef.current === requestId) {
        requestRef.current = null
        setBusy(false)
      }
    }
  }

  const cloudContext = { baseUrl: options?.mallBaseUrl ?? '', tenantId: options?.mallTenantId ?? 0 }
  const loadCloudFiles = async (scope: 'personal' | 'enterprise', folderId: number | null) => {
    setCloudBusy(true)
    setError('')
    try {
      if (!cloudContext.baseUrl) throw new Error(L('请先在「系统设置 → 商城地址」配置商城地址'))
      let targetFolder = folderId
      if (scope === 'enterprise') {
        const foldersResult = await window.maxlabel.share.folders.list(cloudContext)
        if (!foldersResult.ok) throw new Error(foldersResult.error || L('读取企业模板库失败'))
        const folders = foldersResult.items ?? []
        setCloudFolders(folders)
        if (!folders.length) {
          setCloudFiles([])
          throw new Error(L('企业模板库暂无文件夹'))
        }
        if (targetFolder == null || !folders.some((f) => f.id === targetFolder)) {
          targetFolder = folders[0].id
          setCloudFolderId(targetFolder)
        }
      } else {
        setCloudFolders([])
        setCloudFolderId(null)
      }
      const page = await window.maxlabel.share.content.page(cloudContext, {
        scope: scope === 'enterprise' ? 2 : 1,
        ...(scope === 'enterprise' && targetFolder != null ? { folderId: targetFolder } : {}),
        pageNo: 1,
        pageSize: 200
      })
      if (!page.ok) throw new Error(page.error || L('读取云数据源失败'))
      const files = (page.items ?? []).filter((item) => item.contentType === 2 || item.contentType === 3 || item.contentType === 4)
      // 若模板库里存在「数据源」分类，则只展示该分类下的数据文件。
      const hasDataSourceCategory = files.some((item) => item.category === '数据源')
      setCloudFiles(hasDataSourceCategory ? files.filter((item) => item.category === '数据源') : files)
    } catch (error) {
      setCloudFiles([])
      setError(L('✗ ') + (error instanceof Error ? error.message : String(error)))
    } finally {
      setCloudBusy(false)
    }
  }

  useEffect(() => {
    if (importType !== 'cloud') return
    void loadCloudFiles(cloudScope, cloudFolderId)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [importType, cloudScope])

  const prepareCloudFile = async (item: ShareContentItem) => {
    setCloudBusy(true)
    setError('')
    try {
      const detail = await window.maxlabel.share.content.get(cloudContext, item.id)
      if (!detail.ok || !detail.item) throw new Error(detail.error || L('读取云文件失败'))
      let file: File
      if (detail.item.storageType === 1 && detail.item.content) {
        file = new File([detail.item.content], detail.item.name || item.name, { type: 'text/plain;charset=utf-8' })
      } else if (detail.item.downloadUrl) {
        const downloaded = await window.maxlabel.downloadShareFile(detail.item.downloadUrl)
        if (!downloaded.ok || !downloaded.base64) throw new Error(downloaded.error || L('下载云文件失败'))
        const binary = atob(downloaded.base64)
        const bytes = new Uint8Array(binary.length)
        for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
        file = new File([bytes], detail.item.name || item.name)
      } else {
        throw new Error(L('该云文件没有可导入的数据'))
      }
      const preview = await fileToDataset(file, { recordsPerLabel: 1 })
      if (!preview.columns.length) throw new Error(L('文件为空或格式不正确'))
      let sheetNames: string[] = []
      if (/\.(xlsx|xls)$/i.test(file.name)) {
        const XLSX = await import('@e965/xlsx')
        const wb = XLSX.read(await file.arrayBuffer(), { type: 'array', sheetRows: 1 })
        sheetNames = wb.SheetNames
      }
      setRecordsPerLabel(1)
      setTextDelimiter('auto')
      setTextHasHeader(true)
      setExcelHasHeader(true)
      setExcelSheet(sheetNames[0] ?? '')
      setPendingImport({ file, preview, sheetNames })
      setError('')
    } catch (error) {
      setError(L('✗ 导入失败：') + localizeErrorText(language, error instanceof Error ? error.message : String(error)))
    } finally {
      setCloudBusy(false)
    }
  }

  if (!databaseAllowed) {
    return (
      <Modal title={L('数据管理（数据源）')} onClose={closePanel} width={520} footer={
        <button type="button" onClick={closePanel} style={{ padding: '7px 16px', borderRadius: 8, border: '1px solid #D5D4CD', background: '#fff', cursor: 'pointer', fontSize: 13 }}><LText text="关闭"/></button>
      }>
        <div data-testid="data-panel-locked" style={{ padding: '24px 8px', textAlign: 'center', color: '#6B7280', fontSize: 13 }}>
          <div>{t(entitlement.editable ? 'entitlement.featureLocked' : 'entitlement.readOnly')}</div>
          <button
            type="button"
            onClick={() => void openMembershipPurchase()}
            style={{ marginTop: 12, padding: '6px 14px', borderRadius: 6, border: '1px solid #2E6E93', background: '#2E6E93', color: '#fff', cursor: 'pointer', fontSize: 12.5, fontFamily: 'inherit' }}
          >
            {t('entitlement.upgrade')}
          </button>
        </div>
      </Modal>
    )
  }

  return (
    <Modal
      title={L('数据管理（数据源）')}
      onClose={closePanel}
      width={680}
      footer={
        <button type="button" onClick={closePanel} style={{ padding: '7px 16px', borderRadius: 8, border: '1px solid #D5D4CD', background: '#fff', cursor: 'pointer', fontSize: 13 }}>
          关闭
        </button>
      }
    >
        <div data-testid="database-import-types" style={{ border: '1px solid #E4E3DD', borderRadius: 8, padding: 10, marginBottom: 12 }}>
          <div style={{ fontSize: 12, color: '#6B7280', marginBottom: 7 }}><LText text="类型"/></div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {([
              ['file', '文本 / EXCEL 文件'],
              ['odbc', 'ODBC 数据源'],
              ['cloud', '云数据源'],
            ] as Array<[ImportType, string]>).map(([value, label]) => (
              <button
                key={value}
                type="button"
                data-testid={`database-import-type-${value}`}
                onClick={() => chooseImportType(value)}
                style={{ padding: '6px 12px', borderRadius: 6, border: importType === value ? '1px solid #2E6E93' : '1px solid #D5D4CD', background: importType === value ? '#E8F1F6' : '#fff', color: importType === value ? '#2E6E93' : '#4B5563', cursor: 'pointer', fontSize: 12.5, fontFamily: 'inherit' }}
              >
                <LText text={label}/>
              </button>
            ))}
          </div>
        </div>

      <TabPanels>
      <TabPanel active={importType !== 'odbc'}>
        <>
          {importType === 'cloud' && !pendingImport && (
            <>
              <div style={{ fontSize: 12, color: '#6B7280', lineHeight: 1.6, marginBottom: 12 }}>
                <LText text="从个人模板库或企业模板库的「数据源」分类中选择数据文件（TXT / CSV / Excel）导入为数据集。"/>
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 10 }}>
                {([
                  ['personal', '个人模板库'],
                  ['enterprise', '企业模板库']
                ] as Array<['personal' | 'enterprise', string]>).map(([value, label]) => (
                  <button key={value} type="button" data-testid={`cloud-data-scope-${value}`} onClick={() => { setPendingImport(null); setCloudScope(value); setCloudFolderId(null) }} style={{ padding: '6px 12px', borderRadius: 6, border: cloudScope === value ? '1px solid #2E6E93' : '1px solid #D5D4CD', background: cloudScope === value ? '#E8F1F6' : '#fff', color: cloudScope === value ? '#2E6E93' : '#4B5563', cursor: 'pointer', fontSize: 12.5, fontFamily: 'inherit' }}>
                    <LText text={label}/>
                  </button>
                ))}
                {cloudScope === 'enterprise' && cloudFolders.length > 0 && (
                  <select data-testid="cloud-data-folder" value={cloudFolderId ?? ''} onChange={(e) => { const id = Number(e.target.value); setCloudFolderId(id); void loadCloudFiles('enterprise', id) }} style={{ ...inputStyle, width: 180 }}>
                    {cloudFolders.map((folder) => <option key={folder.id} value={folder.id}>{folder.name}</option>)}
                  </select>
                )}
                <button type="button" data-testid="cloud-data-refresh" onClick={() => void loadCloudFiles(cloudScope, cloudFolderId)} disabled={cloudBusy} style={{ padding: '6px 12px', borderRadius: 6, border: '1px solid #D5D4CD', background: '#fff', cursor: 'pointer', fontSize: 12.5 }}>
                  <LText text="刷新"/>
                </button>
              </div>
              {cloudBusy && <div style={{ fontSize: 12, color: '#6B7280', padding: '12px 0' }}><LText text="正在加载云数据源…"/></div>}
              {!cloudBusy && cloudFiles.length === 0 && <div style={{ fontSize: 12.5, color: '#9CA3AF', padding: '12px 0' }}><LText text="暂无云数据源文件"/></div>}
              {cloudFiles.length > 0 && (
                <div data-testid="cloud-data-file-list" style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 10 }}>
                  {cloudFiles.map((item) => (
                    <div key={item.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, border: '1px solid #E4E3DD', borderRadius: 6, padding: '7px 9px', background: '#fff' }}>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.name}</div>
                        <div style={{ fontSize: 11, color: '#6B7280' }}>{item.contentType === 3 ? 'Excel' : item.contentType === 4 ? 'CSV' : 'TXT'} · {item.category || '未分类'}</div>
                      </div>
                      <button type="button" data-testid={`cloud-data-import-${item.id}`} disabled={cloudBusy} onClick={() => void prepareCloudFile(item)} style={{ padding: '5px 12px', borderRadius: 6, border: '1px solid #2E6E93', background: '#2E6E93', color: '#fff', cursor: 'pointer', fontSize: 12.5, whiteSpace: 'nowrap' }}>
                        <LText text="选择"/>
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
          {importType === 'file' && <input ref={fileRef} type="file" accept=".csv,.txt,.tsv,.tab,.xlsx,.xls" style={{ display: 'none' }} onChange={handleFile} />}
          {(importType === 'file' || pendingImport) && <div data-testid="database-import-workflow" style={{ marginBottom: 10 }}>
            <div data-testid="database-import-step" style={{ fontSize: 12, color: '#6B7280', marginBottom: 7 }}>
              {pendingImport
                ? (/\.(xlsx|xls)$/i.test(pendingImport.file.name) ? L('步骤 3/4：选择数据页并设置首行字段名') : L('步骤 3/4：选择符号类型并设置首行字段名'))
                : L('步骤 1/4：选择数据库类型 → 步骤 2/4：选择文件 → 步骤 3/4：设置字段 → 步骤 4/4：确定')}
            </div>
            {pendingImport && (
              <div data-testid="database-import-confirmation" style={{ border: '1px solid #BFD7E5', borderRadius: 8, padding: 10, background: '#F7FBFD' }}>
                <div style={{ fontSize: 12.5, marginBottom: 7 }}>{L('已选择：')}{pendingImport.file.name}{L('（预览 ')}{formatNumber(pendingImport.preview.rows.length, language)}{L(' 行）')}</div>
                {!/\.(xlsx|xls)$/i.test(pendingImport.file.name) ? (
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                    <label style={{ fontSize: 12, color: '#4B5563' }}><LText text="符号类型"/>
                      <select data-testid="database-import-delimiter" value={textDelimiter} onChange={(e) => setTextDelimiter(e.target.value as TextDelimiter)} style={{ ...inputStyle, marginTop: 4 }}>
                        <option value="auto"><LText text="自动识别"/></option>
                        <option value=","><LText text="逗号"/></option>
                        <option value="\t"><LText text="制表符"/></option>
                        <option value=";"><LText text="分号"/></option>
                      </select>
                    </label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12, color: '#4B5563', paddingTop: 19 }}>
                      <input data-testid="database-import-header" type="checkbox" checked={textHasHeader} onChange={(e) => setTextHasHeader(e.target.checked)} />
                      <LText text="首行包含字段名称"/>
                    </label>
                    <label style={{ fontSize: 12, color: '#4B5563' }}><LText text="字符集"/>
                      <select
                        data-testid="database-import-encoding"
                        value={typeof textEncoding === 'number' ? String(textEncoding) : textEncoding}
                        onChange={(e) => {
                          const value = e.target.value
                          setTextEncoding(value === 'auto' || value === 'local' ? value : Number(value))
                        }}
                        style={{ ...inputStyle, marginTop: 4 }}
                      >
                        <option value="auto"><LText text="自动检测"/></option>
                        <option value="local"><LText text="本机默认"/></option>
                        {TEXT_ENCODINGS.map((encoding) => (
                          <option key={encoding.code} value={encoding.code}>{encoding.code} ({encoding.label})</option>
                        ))}
                      </select>
                    </label>
                    <div />
                  </div>
                ) : (
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                    <label style={{ fontSize: 12, color: '#4B5563' }}><LText text="可使用的表（数据页）"/>
                      <select data-testid="database-import-sheet" value={excelSheet} onChange={(e) => setExcelSheet(e.target.value)} style={{ ...inputStyle, marginTop: 4 }}>
                        {pendingImport.sheetNames.map((sheet) => <option key={sheet} value={sheet}>{sheet}</option>)}
                      </select>
                    </label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12, color: '#4B5563', paddingTop: 19 }}>
                      <input data-testid="database-import-excel-header" type="checkbox" checked={excelHasHeader} onChange={(e) => setExcelHasHeader(e.target.checked)} />
                      <LText text="首行包含字段名称"/>
                    </label>
                  </div>
                )}
                <div style={{ marginTop: 10 }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 12, color: '#4B5563' }}>
                    <span style={{ whiteSpace: 'nowrap' }}><LText text="单个标签上使用数据条数"/></span>
                    <input
                      data-testid="database-import-records-per-label"
                      type="number"
                      min={1}
                      step={1}
                      value={recordsPerLabel}
                      onChange={(e) => setRecordsPerLabel(clampRecordsPerLabel(parseInt(e.target.value, 10) || 1))}
                      style={{ ...inputStyle, width: 90, marginTop: 0 }}
                    />
                  </label>
                  <div style={{ fontSize: 11, color: '#9CA3AF', marginTop: 4, lineHeight: 1.5 }}>
                    <LText text="当需要在同一个标签上打印多条记录的数据时，可以将这个数值设置成需要打印的记录的数量。如果设置了单个标签上打印多条记录，在数据源选项中，可以选择使用同一个标签中的第几条记录的数值。"/>
                  </div>
                </div>
                {/* 表格数据预览（原版「数据库访问」对话框的「表格数据」区） */}
                <div data-testid="database-import-preview" style={{ marginTop: 10, border: '1px solid #D5D4CD', borderRadius: 4, background: '#fff', maxHeight: 168, overflow: 'auto' }}>
                  <table style={{ borderCollapse: 'collapse', width: '100%', fontSize: 11.5 }}>
                    <thead>
                      <tr>
                        <th style={{ position: 'sticky', top: 0, background: '#F2F2F2', border: '1px solid #E0E0E0', padding: '2px 6px', textAlign: 'left', color: '#4B5563', fontWeight: 600 }}>#</th>
                        {pendingImport.preview.columns.map((column) => (
                          <th key={column} style={{ position: 'sticky', top: 0, background: '#F2F2F2', border: '1px solid #E0E0E0', padding: '2px 6px', textAlign: 'left', color: '#4B5563', fontWeight: 600, whiteSpace: 'nowrap' }}>{column}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {pendingImport.preview.rows.slice(0, 20).map((row, index) => (
                        <tr key={index} style={{ background: index % 2 ? '#FAFAF8' : '#fff' }}>
                          <td style={{ border: '1px solid #EFEFEF', padding: '2px 6px', color: '#9CA3AF' }}>{index + 1}</td>
                          {pendingImport.preview.columns.map((_, columnIndex) => (
                            <td key={columnIndex} style={{ border: '1px solid #EFEFEF', padding: '2px 6px', color: '#1A1B1C', whiteSpace: 'nowrap' }}>{row[columnIndex] ?? ''}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {names.length > 0 && (
                  <div data-testid="database-import-replace-warning" style={{ marginTop: 10, padding: '7px 9px', borderRadius: 6, border: '1px solid #E8C48A', background: '#FFF8EC', color: '#8A5A12', fontSize: 12, lineHeight: 1.6 }}>
                    <LText text="已有数据库："/>{names.join(L('、'))}<LText text="。确定后会替换（顶掉）现有数据库，只保留本次导入的数据库。"/><br/>
                    <LText text="本次导入名称："/>{pendingImport.preview.name}<br/>
                    <LText text="原数据库中同名绑定会自动接到新数据上；字段名不同的话需要在对象属性里重新选择。"/>
                  </div>
                )}
                <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                  <button type="button" data-testid="database-import-confirm" onClick={() => void confirmFileImport()} style={{ padding: '6px 14px', borderRadius: 6, border: '1px solid #2E6E93', background: '#2E6E93', color: '#fff', cursor: 'pointer', fontSize: 12.5 }}>{names.length > 0 ? <LText text="替换并导入"/> : <LText text="确定"/>}</button>
                  <button type="button" data-testid="database-import-cancel" onClick={() => { setPendingImport(null); setError('') }} style={{ padding: '6px 14px', borderRadius: 6, border: '1px solid #D5D4CD', background: '#fff', cursor: 'pointer', fontSize: 12.5 }}><LText text="取消"/></button>
                </div>
              </div>
            )}
          </div>}
          {importType === 'file' && (
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 14 }}>
              <button
                type="button"
                data-testid="database-import-select"
              onClick={() => fileRef.current?.click()}
              style={{ padding: '7px 14px', borderRadius: 8, border: '1px solid #2E6E93', background: '#2E6E93', color: '#fff', cursor: 'pointer', fontSize: 13, fontWeight: 600 }}
            >
              {L('选择文件（文本 / EXCEL）')}
            </button>
              <span style={{ fontSize: 12, color: '#6B7280' }}><LText text="支持逗号/制表符分隔文本、Excel 工作表，首行为列名。导入的数据集随模板保存。"/></span>
            </div>
          )}
          {error && <div style={{ fontSize: 12, color: '#C0392B', marginBottom: 10 }}>{error}</div>}

          {names.length === 0 ? (
            <div style={{ fontSize: 13, color: '#9CA3AF', padding: '24px 0', textAlign: 'center' }}><LText text="尚未导入任何数据集"/></div>
          ) : (
            <>
              <div style={{ borderTop: '1px solid #E4E3DD', margin: '14px 0 10px', paddingTop: 10, display: 'flex', alignItems: 'baseline', justifyContent: 'space-between' }}>
                <span data-testid="dataset-list-title" style={{ fontSize: 13, fontWeight: 600, color: '#1A1B1C' }}><LText text="已导入的数据集"/></span>
                <span style={{ fontSize: 12, color: '#6B7280' }}>{L('共 ')}{formatNumber(names.length, language)}{L(' 个数据集，')}{formatNumber(total, language)}{L(' 行记录')}</span>
              </div>
              {names.map((n) => {
                const d = datasets[n]
                return (
                  <div key={n} style={{ border: '1px solid #E4E3DD', borderRadius: 10, padding: 10, marginBottom: 10 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                      <div style={{ fontSize: 13, fontWeight: 600 }}>
                        {n}
                        <span style={{ color: '#6B7280', fontWeight: 400, marginLeft: 8 }}>
                          {formatNumber(d.rows.length, language)}{L(' 行')}{' · '}
                          {L('每标签 ')}{formatNumber(d.recordsPerLabel ?? 1, language)}{L(' 条记录')}{' · '}
                          {d.columns.slice(0, 6).join(' / ')}
                          {d.columns.length > 6 ? ` … ${L('共 ')}${formatNumber(d.columns.length, language)}${L(' 列')}` : ''}
                        </span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                        {d.sourcePath && (
                          <button
                            type="button"
                            data-testid={`dataset-view-${n}`}
                            title={d.sourcePath}
                            onClick={() => void openDatasetSource(d.sourcePath!)}
                            style={{ fontSize: 12, color: '#2E6E93', background: 'none', border: 'none', cursor: 'pointer' }}
                          >
                            <LText text="查看文件"/>
                          </button>
                        )}
                        <button type="button" onClick={() => onDelete(n)} style={{ fontSize: 12, color: '#C0392B', background: 'none', border: 'none', cursor: 'pointer' }}>
                          <LText text="删除"/>
                        </button>
                      </div>
                    </div>
                    {d.rows.length > 0 && (
                      <div style={{ fontSize: 11, color: '#6B7280', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {L('首行：')}{d.columns.slice(0, 6).map((c, i) => `${c}=${d.rows[0][i] ?? ''}`).join(L('，'))}
                        {d.columns.length > 6 ? ` …` : ''}
                      </div>
                    )}
                    {/* 字段映射：重命名字段（别名） */}
                    <div style={{ marginTop: 8, borderTop: '1px dashed #E4E3DD', paddingTop: 8 }}>
                      <div style={{ fontSize: 11, color: '#6B7280', marginBottom: 4 }}><LText text="字段映射（重命名后，数据源下拉显示别名）"/></div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                        {d.columns.map((c) => {
                          const map = fieldRename[n] ?? {}
                          const val = map[c] ?? ''
                          return (
                            <label key={c} style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 11, color: '#4B5563', border: '1px solid #E4E3DD', borderRadius: 6, padding: '3px 8px', background: '#FAFAF8' }}>
                              <span style={{ color: '#6B7280' }}>{c} →</span>
                              <input
                                value={val}
                                placeholder={L('同字段名')}
                                style={{ width: 90, border: 'none', background: 'transparent', fontSize: 11, outline: 'none', color: '#1A1B1C' }}
                                onChange={(e) => {
                                  const v = e.target.value.trim()
                                  setFieldRename((prev) => {
                                    const m = { ...(prev[n] ?? {}) }
                                    if (v) m[c] = v
                                    else delete m[c]
                                    return { ...prev, [n]: m }
                                  })
                                  if (v && v !== c) onRenameField(n, c, v)
                                  else if (!v && c) onRenameField(n, c, c)
                                }}
                              />
                            </label>
                          )
                        })}
                      </div>
                    </div>
                  </div>
                )
              })}
            </>
          )}
          <div style={{ marginTop: 8, fontSize: 12, color: '#6B7280' }}>
            <LText text="使用：在对象的属性面板把数据源改为“数据库字段”，选择数据集与字段。打印时按“打印数量”逐条取记录（每记录一签）。"/>
          </div>
        </>
      </TabPanel>

      <TabPanel active={importType === 'odbc'}>
        <>
          <div style={{ fontSize: 12, color: '#6B7280', lineHeight: 1.6, marginBottom: 12 }}>
            <LText text="配置 ODBC / SQL 连接，查询结果导入为数据集供“数据库字段”数据源使用。勾选“打印前自动刷新”后，正式打印前会自动重新查询数据库（数据库直连模式）。"/>
          </div>

          <div data-testid="database-odbc-workflow" style={{ border: '1px solid #E4E3DD', borderRadius: 8, padding: 10, marginBottom: 12, background: '#FAFAF8' }}>
            <div data-testid="database-odbc-step" style={{ fontSize: 12, color: '#4B5563', marginBottom: 6 }}><LText text="ODBC 连接步骤：1/4 新建机器数据源 → 2/4 选择驱动程序 → 3/4 配置并测试连接 → 4/4 选表/查询并导入"/></div>
            <div style={{ fontSize: 11, color: '#6B7280', lineHeight: 1.6 }}><LText text="SQL Server 默认使用 Windows 身份验证；也可切换 SQL Server 身份验证。查询结果会作为数据库数据集供对象字段绑定。"/></div>
          </div>

          {!editing ? (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <span data-testid="database-connection-count" style={{ fontSize: 12, color: '#6B7280' }}>{L('数据库连接（')}{connList.length}{L('）')}</span>
                <button
                  type="button"
                  data-testid="database-connection-new"
                  onClick={() => {
                    setEditing(blankConn())
                    setTables([])
                    setDbMsg('')
                  }}
                  style={{ padding: '6px 12px', borderRadius: 8, border: '1px solid #2E6E93', background: '#2E6E93', color: '#fff', cursor: 'pointer', fontSize: 12, fontWeight: 600 }}
                >
                  <LText text="+ 新建连接"/>
                </button>
              </div>
              {connList.length === 0 && <div style={{ fontSize: 13, color: '#9CA3AF', padding: '20px 0', textAlign: 'center' }}><LText text="暂无数据库连接"/></div>}
              {connList.map((c) => (
                <div key={c.id} style={{ border: '1px solid #E4E3DD', borderRadius: 10, padding: 10, marginBottom: 10 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                    <div style={{ fontSize: 13, fontWeight: 600 }}>
                      {c.name}
                      <span style={{ color: '#6B7280', fontWeight: 400, marginLeft: 8 }}>
                        {DRIVERS.find((d) => d.value === c.driver)?.label} {c.autoRefresh ? L('· 打印前自动刷新') : ''}
                      </span>
                    </div>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button type="button" data-testid={`database-connection-edit-${c.id}`} onClick={() => { setEditing({ ...c }); setSql(c.sql ?? 'SELECT * FROM [表名]'); setTables([]); setDbMsg('') }} style={{ fontSize: 12, color: '#2E6E93', background: 'none', border: 'none', cursor: 'pointer' }}>
                        <LText text="编辑"/>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const name = c.datasetName ?? c.name
                          doQueryImport(c, c.tableName?.trim() ? selectAllFromTable(c.driver, c.tableName) : 'SELECT * FROM [表名]', name)
                        }}
                        disabled={busy}
                        style={{ fontSize: 12, color: '#2E6E93', background: 'none', border: 'none', cursor: 'pointer' }}
                      >
                        <LText text="查询并导入"/>
                      </button>
                      <button type="button" onClick={() => onConnectionDelete(c.id)} style={{ fontSize: 12, color: '#C0392B', background: 'none', border: 'none', cursor: 'pointer' }}>
                        <LText text="删除"/>
                      </button>
                    </div>
                  </div>
                  <div style={{ fontSize: 11, color: '#6B7280' }}>
                    {L('目标数据集：')}{c.datasetName ?? c.name} {c.autoRefresh ? L('（打印前自动刷新）') : ''}
                  </div>
                </div>
              ))}
            </>
          ) : (
            <>
              <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 10 }}><LText text="编辑数据库连接"/></div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div>
                  <div style={{ fontSize: 12, color: '#6B7280', marginBottom: 4 }}><LText text="连接名称 *"/></div>
                  <input data-testid="database-connection-name" value={editing.name} onChange={(e) => patch({ name: e.target.value })} style={inputStyle} placeholder={L('如：生产系统')} />
                </div>
                <div>
                  <div style={{ fontSize: 12, color: '#6B7280', marginBottom: 4 }}><LText text="驱动类型"/></div>
                  <select data-testid="database-connection-driver" value={editing.driver} onChange={(e) => { patch({ driver: e.target.value as DbDriver }); setTables([]) }} style={inputStyle}>
                    {DRIVERS.map((d) => (
                      <option key={d.value} value={d.value}>
                        {d.label}
                      </option>
                    ))}
                  </select>
                </div>
                {editing.driver === 'dsn' ? (
                  <div style={{ gridColumn: '1 / -1' }}>
                    <div style={{ fontSize: 12, color: '#6B7280', marginBottom: 4 }}><LText text="DSN 名称 *"/></div>
                    <input data-testid="database-connection-dsn" value={editing.dsn ?? ''} onChange={(e) => patch({ dsn: e.target.value })} style={inputStyle} placeholder={L('系统/用户 DSN')} />
                  </div>
                ) : editing.driver === 'sqlite' ? (
                  <div style={{ gridColumn: '1 / -1' }}>
                    <div style={{ fontSize: 12, color: '#6B7280', marginBottom: 4 }}><LText text="数据库文件路径 *"/></div>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <input data-testid="database-connection-file" value={editing.filePath ?? ''} onChange={(e) => patch({ filePath: e.target.value })} style={{ ...inputStyle, flex: 1 }} placeholder="C:\data\db.sqlite" />
                      <button type="button" data-testid="database-connection-file-pick" onClick={() => void selectSqliteFile()} disabled={busy} style={{ padding: '0 12px', borderRadius: 8, border: '1px solid #D5D4CD', background: '#fff', cursor: 'pointer', fontSize: 13, whiteSpace: 'nowrap' }}>
                        <LText text="浏览…"/>
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    {editing.driver === 'sqlserver' && (
                      <div style={{ gridColumn: '1 / -1' }}>
                        <div style={{ fontSize: 12, color: '#6B7280', marginBottom: 4 }}><LText text="身份验证"/></div>
                        <select data-testid="database-connection-auth-mode" value={editing.authMode ?? 'windows'} onChange={(e) => patch({ authMode: e.target.value as DbConnectionConfig['authMode'] })} style={inputStyle}>
                          <option value="windows"><LText text="Windows 身份验证"/></option>
                          <option value="sql"><LText text="SQL Server 身份验证"/></option>
                        </select>
                      </div>
                    )}
                    <div>
                      <div style={{ fontSize: 12, color: '#6B7280', marginBottom: 4 }}><LText text="服务器"/></div>
                      <input data-testid="database-connection-server" value={editing.server ?? ''} onChange={(e) => patch({ server: e.target.value })} style={inputStyle} placeholder={L('localhost\\\\SQLEXPRESS 或 IP')} />
                    </div>
                    <div>
                      <div style={{ fontSize: 12, color: '#6B7280', marginBottom: 4 }}><LText text="数据库"/></div>
                      <input data-testid="database-connection-database" value={editing.database ?? ''} onChange={(e) => patch({ database: e.target.value })} style={inputStyle} placeholder={L('数据库名')} />
                    </div>
                    <div style={{ opacity: editing.driver === 'sqlserver' && (editing.authMode ?? 'windows') === 'windows' ? 0.55 : 1 }}>
                      <div style={{ fontSize: 12, color: '#6B7280', marginBottom: 4 }}><LText text="用户名"/></div>
                      <input data-testid="database-connection-user" disabled={editing.driver === 'sqlserver' && (editing.authMode ?? 'windows') === 'windows'} value={editing.user ?? ''} onChange={(e) => patch({ user: e.target.value })} style={inputStyle} placeholder="sa / root" />
                    </div>
                    <div style={{ opacity: editing.driver === 'sqlserver' && (editing.authMode ?? 'windows') === 'windows' ? 0.55 : 1 }}>
                      <div style={{ fontSize: 12, color: '#6B7280', marginBottom: 4 }}><LText text="密码"/></div>
                      <input data-testid="database-connection-password" disabled={editing.driver === 'sqlserver' && (editing.authMode ?? 'windows') === 'windows'} type="password" value={editing.password ?? ''} onChange={(e) => patch({ password: e.target.value })} style={inputStyle} />
                    </div>
                  </>
                )}
                {editing.driver !== 'dsn' && (
                  <div style={{ gridColumn: '1 / -1' }}>
                    <div style={{ fontSize: 12, color: '#6B7280', marginBottom: 4 }}><LText text="可使用的表"/></div>
                    <select
                      data-testid="database-connection-table"
                      value={editing.tableName ?? ''}
                      onChange={(e) => {
                        const table = e.target.value
                        patch({ tableName: table })
                        if (table) setSql(selectAllFromTable(editing.driver, table))
                      }}
                      style={inputStyle}
                    >
                      <option value="">{tablesBusy ? L('正在读取表名…') : tables.length ? L('请选择表') : L('先测试连接以读取表名')}</option>
                      {tables.map((name) => <option key={name} value={name}>{name}</option>)}
                    </select>
                  </div>
                )}
                <div style={{ gridColumn: '1 / -1' }}>
                  <div style={{ fontSize: 12, color: '#6B7280', marginBottom: 4 }}><LText text="查询 SQL（用于导入数据集）"/></div>
                  <textarea data-testid="database-connection-sql" value={sql} onChange={(e) => { setSql(e.target.value); if (editing.tableName) patch({ tableName: '' }) }} rows={3} style={{ ...inputStyle, resize: 'vertical', fontFamily: 'Consolas, monospace' }} />
                </div>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: '#1A1B1C' }}>
                  <input data-testid="database-connection-auto-refresh" type="checkbox" checked={!!editing.autoRefresh} onChange={(e) => patch({ autoRefresh: e.target.checked })} />
                  每次打印前自动刷新（数据库直连）
                </label>
                <div>
                  <div style={{ fontSize: 12, color: '#6B7280', marginBottom: 4 }}><LText text="导入的目标数据集名"/></div>
                  <input data-testid="database-connection-dataset" value={editing.datasetName ?? ''} onChange={(e) => patch({ datasetName: e.target.value })} style={inputStyle} placeholder={L('默认 = 连接名')} />
                </div>
                <div>
                  <div style={{ fontSize: 12, color: '#6B7280', marginBottom: 4 }}><LText text="单个标签上使用数据条数"/></div>
                  <input
                    data-testid="database-connection-records-per-label"
                    type="number"
                    min={1}
                    step={1}
                    value={editing.recordsPerLabel ?? 1}
                    onChange={(e) => patch({ recordsPerLabel: clampRecordsPerLabel(parseInt(e.target.value, 10) || 1) })}
                    style={inputStyle}
                  />
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
                <button type="button" data-testid="database-connection-test" onClick={doTest} disabled={busy} style={{ padding: '7px 14px', borderRadius: 8, border: '1px solid #D5D4CD', background: '#fff', cursor: 'pointer', fontSize: 13 }}>
                  <LText text="测试连接"/>
                </button>
                <button
                  type="button"
                  data-testid="database-connection-save-query"
                          onClick={() => {
                            const conn = { ...editing, datasetName: editing.datasetName || editing.name, sql: editing.tableName?.trim() ? selectAllFromTable(editing.driver, editing.tableName) : sql }
                            void doQueryImport(conn, conn.sql ?? sql, conn.datasetName).then((name) => {
                              if (!name) return
                              onConnectionSave(conn)
                              setEditing(null)
                              setDbMsg(L('✓ 已导入数据集“') + name + L('”并保存连接'))
                            }).catch((error) => {
                              setDbMsg(L('✗ 查询失败：') + (error instanceof Error ? error.message : String(error)))
                            })
                          }}
                  disabled={busy}
                  style={{ padding: '7px 14px', borderRadius: 8, border: '1px solid #2E6E93', background: '#2E6E93', color: '#fff', cursor: 'pointer', fontSize: 13, fontWeight: 600 }}
                >
                  <LText text="保存并查询导入"/>
                </button>
                <button type="button" onClick={() => setEditing(null)} style={{ padding: '7px 14px', borderRadius: 8, border: '1px solid #D5D4CD', background: '#fff', cursor: 'pointer', fontSize: 13 }}>
                  <LText text="取消"/>
                </button>
              </div>
              <div style={{ fontSize: 11, color: '#6B7280', marginTop: 8 }}>{L(DRIVERS.find((d) => d.value === editing.driver)?.hint ?? '')}{L('。SQLite 与 MySQL 使用内置驱动，其余通过本机 ODBC 执行；密码不写入命令行。')}</div>
            </>
          )}
          {dbMsg && <div style={{ marginTop: 10, fontSize: 12, color: dbMsg.startsWith('✓') ? '#2E7D32' : '#C0392B', whiteSpace: 'pre-wrap' }}>{dbMsg}</div>}
        </>
      </TabPanel>
      </TabPanels>
    </Modal>
  )
}

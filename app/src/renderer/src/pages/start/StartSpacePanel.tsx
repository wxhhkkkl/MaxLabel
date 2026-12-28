import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type {
  MallMember,
  PlatformContentItem,
  ShareContentItem,
  ShareFolderItem,
  ShareSpaceOverview
} from '../../../../shared/ipcContract'
import type { AppOptions } from '../../dialogs/OptionsDialog'
import Modal from '../../dialogs/Modal'
import { usePromptDialog } from '../../dialogs/PromptDialog'
import ShareFolderMembersDialog from '../../dialogs/ShareFolderMembersDialog'
import TemplateUploadProgressDialog from '../../dialogs/TemplateUploadProgressDialog'
import { useI18n } from '../../features/i18n/useI18n'
import SpacePagination, { hasNextSharePage, SHARE_PAGE_SIZE } from '../../features/cloud/SpacePagination'
import { cloudContentCanEdit } from '../../features/cloud/shareLibrary'
import { fromDocJson } from '../../io/msdx'
import { renderLabelDataUrl } from '../../print/renderLabel'
import type { CloudOrigin } from '../../features/workspace/useDocumentWorkspace'
import { cloudSectionState } from './profile'
import { runTemplateLibraryUpload } from '../../features/cloud/runTemplateLibraryUpload'
import type { BatchTemplateUploadItem, BatchTemplateUploadResult } from '../../features/cloud/templateUploadBatch'

export type StartSpace = 'platform' | 'personal' | 'enterprise'
type SpaceCategory = 'template' | 'image' | 'data'

const CATEGORY_TYPES: Record<SpaceCategory, number[]> = {
  template: [1],
  image: [5],
  data: [2, 3, 4]
}

const CATEGORY_EXTENSIONS: Record<SpaceCategory, string[]> = {
  template: ['msdx'],
  image: ['png', 'jpg', 'jpeg', 'gif', 'bmp', 'webp'],
  data: ['txt', 'xls', 'xlsx', 'csv']
}

/** 个人/企业空间没有后端小图时，最多生成这么多张本地预览，避免一次拉取/渲染过多。 */
const MAX_GENERATED_PREVIEWS = 24

/** 文件夹文件数超过该值时默认使用列表视图。 */
const LIST_VIEW_THRESHOLD = 30

function safePreviewUrl(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const text = value.trim()
  if (!text) return undefined
  if (text.startsWith('data:image/')) return text.length <= 1024 * 1024 ? text : undefined
  try {
    const url = new URL(text)
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : undefined
  } catch {
    return undefined
  }
}

function sizeText(bytes?: number): string {
  if (!bytes) return '0 B'
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${bytes} B`
}

function contentTypeOf(filePath: string): number {
  const ext = filePath.toLowerCase().substring(filePath.lastIndexOf('.') + 1)
  if (ext === 'msdx') return 1
  if (ext === 'txt') return 2
  if (ext === 'xls' || ext === 'xlsx') return 3
  if (ext === 'csv') return 4
  return 5
}

function fileNameOf(filePath: string): string {
  const index = Math.max(filePath.lastIndexOf('\\'), filePath.lastIndexOf('/'))
  return index >= 0 ? filePath.slice(index + 1) : filePath
}

const dialogButton = (primary = false): React.CSSProperties => ({
  padding: '7px 14px',
  borderRadius: 6,
  border: primary ? '1px solid #2E6E93' : '1px solid #D5D4CD',
  background: primary ? '#2E6E93' : '#fff',
  color: primary ? '#fff' : '#1A1B1C',
  cursor: 'pointer',
  fontSize: 13,
  fontFamily: 'inherit'
})

interface SpaceCardItem {
  id: number
  name: string
  contentType: number
  widthMm?: number
  heightMm?: number
  category?: string
  uploaderNickname?: string
  sizeBytes?: number
  thumb?: string | null
  canDelete?: boolean
}

function TypeIcon({ contentType }: { contentType: number }) {
  const common = {
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.5,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true
  }
  if (contentType === 5) {
    return (
      <span className="start-cloud-type-icon is-image">
        <svg {...common}><rect x="3" y="5" width="18" height="14" rx="2" /><circle cx="8.5" cy="10" r="1.5" /><path d="m5 17 5-5 4 4 2-2 3 3" /></svg>
      </span>
    )
  }
  if (contentType === 2) return <span className="start-cloud-type-icon is-text">TXT</span>
  if (contentType === 3) return <span className="start-cloud-type-icon is-excel">XLS</span>
  if (contentType === 4) return <span className="start-cloud-type-icon is-csv">CSV</span>
  return (
    <span className="start-cloud-type-icon is-template">
      <svg {...common}><rect x="5" y="3" width="14" height="18" rx="2" /><path d="M8 8h8M8 11h8M8 15h3M13 15h3M8 18h3" /></svg>
    </span>
  )
}

function FolderGlyph() {
  return (
    <svg className="start-space-folder-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
    </svg>
  )
}

function UploadGlyph() {
  return (
    <svg className="start-space-folder-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="8" r="3.2" />
      <path d="M5 20a7 7 0 0 1 14 0" />
    </svg>
  )
}

function PlusGlyph() {
  return (
    <svg className="start-space-folder-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 5v14M5 12h14" />
    </svg>
  )
}

function ContentThumb({ item }: { item: SpaceCardItem }) {
  const [failed, setFailed] = useState(false)
  useEffect(() => { setFailed(false) }, [item.thumb])
  const thumb = failed ? undefined : safePreviewUrl(item.thumb)
  if (thumb) {
    return <img src={thumb} alt={item.name} loading="lazy" onError={() => setFailed(true)} />
  }
  return <TypeIcon contentType={item.contentType} />
}

function SpaceCard({ item, deleteLabel, onOpen, onDelete }: {
  item: SpaceCardItem
  deleteLabel: string
  onOpen: () => void
  onDelete?: () => void
}) {
  const meta = [
    typeof item.sizeBytes === 'number' ? sizeText(item.sizeBytes) : '',
    typeof item.widthMm === 'number' && typeof item.heightMm === 'number' ? `${item.widthMm} × ${item.heightMm} mm` : '',
    item.category || '',
    item.uploaderNickname || ''
  ].filter(Boolean)
  return (
    <div
      className="start-cloud-card"
      role="button"
      tabIndex={0}
      data-testid="start-space-item"
      onClick={onOpen}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return
        if (event.key !== 'Enter' && event.key !== ' ') return
        event.preventDefault()
        onOpen()
      }}
    >
      <span className="start-cloud-thumb"><ContentThumb item={item} /></span>
      <span className="start-cloud-info">
        <span className="start-cloud-name">{item.name}</span>
        {meta.length > 0 && <span className="start-cloud-meta">{meta.join(' · ')}</span>}
      </span>
      {onDelete && (
        <button
          type="button"
          className="start-cloud-delete"
          data-testid="start-space-delete"
          aria-label={deleteLabel}
          title={deleteLabel}
          onClick={(event) => { event.stopPropagation(); onDelete() }}
        >
          <span aria-hidden="true">×</span>
        </button>
      )}
    </div>
  )
}

function SpaceRow({ item, typeLabel, deleteLabel, onOpen, onDelete }: {
  item: SpaceCardItem
  typeLabel: string
  deleteLabel: string
  onOpen: () => void
  onDelete?: () => void
}) {
  const meta = [
    typeof item.sizeBytes === 'number' ? sizeText(item.sizeBytes) : '',
    typeof item.widthMm === 'number' && typeof item.heightMm === 'number' ? `${item.widthMm} × ${item.heightMm} mm` : '',
    item.category || '',
    item.uploaderNickname || ''
  ].filter(Boolean)
  return (
    <div
      className="start-cloud-row"
      role="button"
      tabIndex={0}
      data-testid="start-space-row"
      onClick={onOpen}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return
        if (event.key !== 'Enter' && event.key !== ' ') return
        event.preventDefault()
        onOpen()
      }}
    >
      <span className="start-cloud-row-icon"><ContentThumb item={item} /></span>
      <span className="start-cloud-row-name">{item.name}</span>
      <span className="start-cloud-row-type">{typeLabel}</span>
      {meta.length > 0 && <span className="start-cloud-row-meta">{meta.join(' · ')}</span>}
      {onDelete && (
        <button
          type="button"
          className="start-cloud-delete"
          data-testid="start-space-delete"
          aria-label={deleteLabel}
          title={deleteLabel}
          onClick={(event) => { event.stopPropagation(); onDelete() }}
        >
          <span aria-hidden="true">×</span>
        </button>
      )}
    </div>
  )
}

interface Props {
  options: AppOptions
  member: MallMember | null
  space: StartSpace
  onLoad: (content: string, name?: string, origin?: CloudOrigin) => void
  onLogin: () => void
}

/** 起始页右栏：平台 / 个人 / 企业共享空间的内容浏览与上传。 */
export default function StartSpacePanel({ options, member, space, onLoad, onLogin }: Props) {
  const { t } = useI18n()
  const { prompt: ask, dialog: promptDialog } = usePromptDialog()
  const context = useMemo(
    () => ({ baseUrl: options.mallBaseUrl, tenantId: options.mallTenantId }),
    [options.mallBaseUrl, options.mallTenantId]
  )
  const [category, setCategory] = useState<SpaceCategory>('template')
  const [search, setSearch] = useState('')
  const [listingKeyword, setListingKeyword] = useState('')
  const [platformCategory, setPlatformCategory] = useState('')
  const [overview, setOverview] = useState<ShareSpaceOverview | null>(null)
  const [items, setItems] = useState<ShareContentItem[]>([])
  const [platformCategoryNames, setPlatformCategoryNames] = useState<string[]>([])
  const [platformItems, setPlatformItems] = useState<PlatformContentItem[]>([])
  const [folders, setFolders] = useState<ShareFolderItem[]>([])
  const [folderId, setFolderId] = useState<number | null>(null)
  const [personalFolders, setPersonalFolders] = useState<ShareFolderItem[]>([])
  /** null = 全部内容，0 = 根目录，>0 = 指定文件夹。 */
  const [personalFolderId, setPersonalFolderId] = useState<number | null>(null)
  /** 用户手动选择的视图；null = 按文件数自动决定。 */
  const [viewOverride, setViewOverride] = useState<'icon' | 'list' | null>(null)
  const [mineView, setMineView] = useState(false)
  const [metaReady, setMetaReady] = useState(false)
  const [working, setBusy] = useState(false)
  const [listingBusy, setListingBusy] = useState(false)
  const [listingRevision, setListingRevision] = useState(0)
  const [requestedPage, setRequestedPage] = useState({ key: '', number: 1 })
  const [loadedPage, setLoadedPage] = useState({ key: '', number: 1, hasNext: false })
  const listingKey = JSON.stringify([context, member?.userId, space, category, personalFolderId, folderId, mineView, platformCategory, listingKeyword, listingRevision])
  const pageNo = requestedPage.key === listingKey ? requestedPage.number : 1
  const hasNextPage = loadedPage.key === listingKey && loadedPage.number === pageNo && loadedPage.hasNext
  const busy = working || listingBusy
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [batchItems, setBatchItems] = useState<BatchTemplateUploadItem[]>([])
  const [batchResult, setBatchResult] = useState<BatchTemplateUploadResult | null>(null)
  const [batchOpen, setBatchOpen] = useState(false)
  const cancelBatch = useRef(false)
  const [permissionsFolder, setPermissionsFolder] = useState<ShareFolderItem | null>(null)
  const [folderDialogOpen, setFolderDialogOpen] = useState(false)
  const [folderName, setFolderName] = useState('')
  const [deleteTarget, setDeleteTarget] = useState<ShareContentItem | null>(null)
  const [previews, setPreviews] = useState<Record<number, string>>({})
  const previewAttempted = useRef<Set<number>>(new Set())

  const loadMeta = useCallback(async (): Promise<boolean> => {
    if (!options.mallBaseUrl || !member) {
      setMetaReady(false)
      return false
    }
    setBusy(true)
    setError('')
    try {
      if (space === 'platform') {
        const all = await window.maxlabel.share.platform.page(context, { pageNo: 1, pageSize: SHARE_PAGE_SIZE })
        if (!all.ok) {
          setError(all.error || t('start.spaceError'))
          return false
        }
        setPlatformCategoryNames([...new Set((all.items ?? []).map((item) => item.category).filter((name): name is string => !!name))])
        setMetaReady(true)
        return true
      }
      const summary = await window.maxlabel.share.overview(context)
      if (!summary.ok || !summary.overview) {
        setError(summary.error || t('start.spaceError'))
        return false
      }
      setOverview(summary.overview)
      if (space === 'personal') {
        const folderResult = await window.maxlabel.share.personalFolders.list(context)
        if (!folderResult.ok) {
          setError(folderResult.error || t('start.spaceError'))
          return false
        }
        setPersonalFolders(folderResult.items ?? [])
      }
      if (space === 'enterprise') {
        if (!summary.overview.enterprise?.seatActive) {
          setFolders([])
          setFolderId(null)
          setMineView(false)
          setMetaReady(true)
          return true
        }
        const folderResult = await window.maxlabel.share.folders.list(context)
        if (!folderResult.ok) {
          setError(folderResult.error || t('start.spaceError'))
          return false
        }
        const list = folderResult.items ?? []
        setFolders(list)
        if (list.length > 0) {
          setFolderId(list[0].id)
          setMineView(false)
        } else {
          setFolderId(null)
          setMineView(true)
        }
      }
      setMetaReady(true)
      return true
    } catch (reason) {
      setError((reason as { message?: string })?.message || t('start.spaceError'))
      return false
    } finally {
      setBusy(false)
    }
  }, [context, member, options.mallBaseUrl, space, t])

  useEffect(() => { void loadMeta() }, [loadMeta])
  useEffect(() => {
    const timer = window.setTimeout(() => setListingKeyword(search.trim()), 200)
    return () => window.clearTimeout(timer)
  }, [search])

  // 清理旧查询并在绘制前进入加载状态，避免新目录短暂显示可操作的旧卡片。
  useLayoutEffect(() => {
    if (!member || !options.mallBaseUrl || !metaReady) {
      setListingBusy(false)
      return
    }
    let current = true
    const load = async () => {
      const types = CATEGORY_TYPES[category]
      const page = { pageNo, pageSize: SHARE_PAGE_SIZE, ...(listingKeyword ? { keyword: listingKeyword } : {}) }
      const recordPage = (results: ReadonlyArray<{ items?: ReadonlyArray<unknown>; total?: number }>) => {
        setLoadedPage({
          key: listingKey,
          number: pageNo,
          hasNext: results.some((result) => hasNextSharePage(pageNo, result.items?.length ?? 0, result.total))
        })
      }
      setListingBusy(true)
      setError('')
      try {
        if (space === 'platform') {
          const results = await Promise.all(types.map((contentType) =>
            window.maxlabel.share.platform.page(context, {
              contentType,
              ...(platformCategory ? { category: platformCategory } : {}),
              ...page
            })))
          if (!current) return
          const failed = results.find((result) => !result.ok)
          if (failed) {
            setError(failed.error || t('start.spaceError'))
            return
          }
          const loaded = results.flatMap((result) => result.items ?? [])
          setPlatformItems(loaded)
          setPlatformCategoryNames((known) => {
            const names = new Set(known)
            for (const item of loaded) if (item.category) names.add(item.category)
            return names.size === known.length ? known : [...names]
          })
          recordPage(results)
          return
        }
        if (space === 'personal') {
          const folder = personalFolderId === null ? undefined : personalFolderId
          const results = await Promise.all(types.map((contentType) =>
            window.maxlabel.share.content.page(context, {
              scope: 1,
              ...(folder === undefined ? {} : { folderId: folder }),
              contentType,
              ...page
            })))
          if (!current) return
          const failed = results.find((result) => !result.ok)
          if (failed) {
            setError(failed.error || t('start.spaceError'))
            return
          }
          setItems(results.flatMap((result) => result.items ?? []))
          recordPage(results)
          return
        }
        // 企业空间
        if (!overview?.enterprise?.seatActive) {
          setItems([])
          recordPage([])
          return
        }
        if (mineView) {
          const mine = await window.maxlabel.share.content.mine(context, pageNo, SHARE_PAGE_SIZE)
          if (!current) return
          if (!mine.ok) {
            setError(mine.error || t('start.spaceError'))
            return
          }
          setItems((mine.items ?? []).filter((item) => types.includes(item.contentType)))
          recordPage([mine])
          return
        }
        if (folderId == null) {
          setItems([])
          recordPage([])
          return
        }
        const results = await Promise.all(types.map((contentType) =>
          window.maxlabel.share.content.page(context, {
            scope: 2, folderId, contentType, ...page
          })))
        if (!current) return
        const failed = results.find((result) => !result.ok)
        if (failed) {
          setError(failed.error || t('start.spaceError'))
          return
        }
        setItems(results.flatMap((result) => result.items ?? []))
        recordPage(results)
      } catch (reason) {
        if (current) setError((reason as { message?: string })?.message || t('start.spaceError'))
      } finally {
        if (current) setListingBusy(false)
      }
    }
    void load()
    return () => { current = false }
  }, [category, context, folderId, listingKey, listingKeyword, member, metaReady, mineView, options.mallBaseUrl, overview?.enterprise?.seatActive, pageNo, personalFolderId, platformCategory, space, t])
  // 切换文件夹时恢复“按文件数自动选择视图”，用户的手动选择只对当前文件夹生效。
  useEffect(() => {
    setViewOverride(null)
  }, [space, personalFolderId, folderId, mineView])

  const refreshAll = async () => {
    if (await loadMeta()) setListingRevision((revision) => revision + 1)
  }

  const platformCategories = useMemo(
    () => [...platformCategoryNames].sort((a, b) => a.localeCompare(b, 'zh-CN')),
    [platformCategoryNames]
  )

  const enterpriseSeatActive = overview?.enterprise?.seatActive === true
  const canUpload = space === 'personal'
    ? overview?.personal.canUpload === true
    : space === 'enterprise'
      ? enterpriseSeatActive
        && overview?.enterprise?.canUpload === true
        && overview.enterprise.readOnly !== true
        && !mineView
        && folderId != null
      : false

  const upload = async () => {
    if (!canUpload) return
    setError('')
    setNotice('')

    // 模板分类：多选 .msdx/.lsdx，逐个转换/上传；其它分类保持原单文件上传。
    if (category === 'template' && space !== 'platform') {
      const picked = await window.maxlabel.pickFiles({
        filters: [{ name: t('start.spaceUpload'), extensions: ['msdx', 'lsdx'] }]
      })
      if (!picked.ok || !picked.paths?.length) {
        if (picked.failures?.length) setError(picked.failures.map((failure) => failure.message).join('；'))
        return
      }
      const scope = space === 'enterprise' ? 2 : 1
      const targetFolderId = scope === 2
        ? folderId
        : personalFolderId != null && personalFolderId > 0 ? personalFolderId : null
      if (scope === 2 && targetFolderId == null) {
        setError(t('start.spaceUploadNoFolder'))
        return
      }
      setBusy(true)
      setBatchItems([])
      setBatchResult(null)
      setBatchOpen(true)
      cancelBatch.current = false
      try {
        const result = await runTemplateLibraryUpload({
          context,
          scope,
          folderId: targetFolderId,
          paths: picked.paths,
          isCanceled: () => cancelBatch.current,
          onUpdate: (items) => setBatchItems([...items]),
          askConflict: async ({ name }) => {
            const answer = await ask({ title: t('templateLibrary.batch.conflictPrompt', { name }), defaultValue: '2' })
            if (answer === '1') return 'overwrite'
            if (answer === '3') return 'rename'
            return 'skip'
          },
          askRename: async () => await ask({ title: t('templateLibrary.batch.renamePrompt') }) ?? undefined
        })
        setBatchItems(result.items)
        setBatchResult(result)
        setNotice(t('templateLibrary.batch.complete', { success: result.successCount, failure: result.failureCount, skipped: result.skippedCount }))
        const summary = await window.maxlabel.share.overview(context)
        if (summary.ok && summary.overview) setOverview(summary.overview)
        setListingRevision((revision) => revision + 1)
      } catch (reason) {
        setError((reason as { message?: string })?.message || t('start.spaceUploadFailed'))
      } finally {
        setBusy(false)
      }
      return
    }

    const picked = await window.maxlabel.pickFile({
      filters: [{ name: t('start.spaceUpload'), extensions: CATEGORY_EXTENSIONS[category] }]
    })
    if (!picked.ok || !picked.path) return
    const contentType = contentTypeOf(picked.path)
    if (!CATEGORY_TYPES[category].includes(contentType)) {
      setError(t('start.spaceUploadWrongType'))
      return
    }
    setBusy(true)
    try {
      const result = await window.maxlabel.share.content.upload(context, {
        scope: space === 'enterprise' ? 2 : 1,
        folderId: space === 'enterprise'
          ? folderId ?? undefined
          : personalFolderId != null && personalFolderId > 0 ? personalFolderId : undefined,
        contentType,
        name: fileNameOf(picked.path)
      }, picked.path)
      if (!result.ok) {
        setError(result.error || t('start.spaceUploadFailed'))
        return
      }
      setNotice(t('start.spaceUploaded'))
      const summary = await window.maxlabel.share.overview(context)
      if (summary.ok && summary.overview) setOverview(summary.overview)
      setListingRevision((revision) => revision + 1)
    } catch (reason) {
      setError((reason as { message?: string })?.message || t('start.spaceUploadFailed'))
    } finally {
      setBusy(false)
    }
  }

  const loadFolder = async (id: number) => {
    setFolderId(id)
    setMineView(false)
    setNotice('')
  }

  const loadMine = async () => {
    setMineView(true)
    setNotice('')
  }

  const selectPersonalFolder = (id: number | null) => {
    setPersonalFolderId(id)
    setNotice('')
  }

  const renderPersonalTree = (parentId: number | null, depth: number): ReactNode[] =>
    personalFolders
      .filter((folder) => (folder.parentId ?? null) === parentId)
      .sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))
      .flatMap((folder) => [
        <div key={folder.id} className="start-folder-tile-wrap" style={{ paddingLeft: depth * 12 }}>
          <button
            type="button"
            className="start-folder-tile"
            data-testid="start-space-personal-folder"
            data-depth={depth}
            data-active={personalFolderId === folder.id ? 'true' : 'false'}
            title={folder.name}
            onClick={() => selectPersonalFolder(folder.id)}
          >
            <span className="start-folder-tile-icon"><FolderGlyph /></span>
            <span className="start-folder-name">{folder.name}</span>
          </button>
        </div>,
        ...renderPersonalTree(folder.id, depth + 1)
      ])

  const refreshFolders = async () => {
    const result = await window.maxlabel.share.folders.list(context)
    if (result.ok) setFolders(result.items ?? [])
  }

  const createFolder = async () => {
    const name = folderName.trim()
    if (!name) return
    setFolderDialogOpen(false)
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const result = await window.maxlabel.share.folders.create(context, name)
      if (!result.ok) {
        setError(result.error || t('start.folderCreateFailed'))
        return
      }
      const listResult = await window.maxlabel.share.folders.list(context)
      if (listResult.ok) {
        const list = listResult.items ?? []
        setFolders(list)
        const createdId = result.id != null && result.id > 0
          ? result.id
          : list.find((folder) => folder.name === name)?.id ?? null
        if (createdId != null) {
          setFolderId(createdId)
          setMineView(false)
        }
      } else if (result.id != null && result.id > 0) {
        setFolderId(result.id)
        setMineView(false)
      }
      setNotice(t('start.folderCreated'))
    } catch (reason) {
      setError((reason as { message?: string })?.message || t('start.folderCreateFailed'))
    } finally {
      setBusy(false)
    }
  }

  const openContent = async (item: ShareContentItem) => {
    setBusy(true)
    setError('')
    try {
      const result = await window.maxlabel.share.content.get(context, item.id)
      if (!result.ok || !result.item) {
        setError(result.error || t('start.spaceError'))
        return
      }
      if (result.item.storageType === 1 && result.item.content) {
        onLoad(result.item.content, result.item.name, {
          id: item.id, scope: item.scope, folderId: item.folderId ?? null, name: item.name, context,
          canEdit: cloudContentCanEdit(result.item)
        })
      } else if (result.item.downloadUrl) window.open(result.item.downloadUrl, '_blank')
      else setError(t('start.spaceNoData'))
    } catch (reason) {
      setError((reason as { message?: string })?.message || t('start.spaceError'))
    } finally {
      setBusy(false)
    }
  }

  const openPlatform = async (item: PlatformContentItem) => {
    setBusy(true)
    setError('')
    try {
      const result = await window.maxlabel.share.platform.get(context, item.id)
      if (!result.ok || !result.item) {
        setError(result.error || t('start.spaceError'))
        return
      }
      if (result.item.storageType === 1 && result.item.content) onLoad(result.item.content, result.item.name)
      else if (result.item.downloadUrl) window.open(result.item.downloadUrl, '_blank')
      else setError(t('start.spaceNoData'))
    } catch (reason) {
      setError((reason as { message?: string })?.message || t('start.spaceError'))
    } finally {
      setBusy(false)
    }
  }

  const confirmDelete = async () => {
    if (!deleteTarget) return
    const target = deleteTarget
    setDeleteTarget(null)
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const result = await window.maxlabel.share.content.delete(context, target.id)
      if (!result.ok) {
        setError(result.error || t('start.deleteFailed'))
        return
      }
      setNotice(t('start.deleted'))
      const summary = await window.maxlabel.share.overview(context)
      if (summary.ok && summary.overview) setOverview(summary.overview)
      setListingRevision((revision) => revision + 1)
    } catch (reason) {
      setError((reason as { message?: string })?.message || t('start.deleteFailed'))
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    if (!member || !options.mallBaseUrl) return
    if (space === 'platform') return
    if (category !== 'template' && category !== 'image') return
    const relevant = items.filter((item) => category === 'template' ? item.contentType === 1 : item.contentType === 5)
    const remaining = MAX_GENERATED_PREVIEWS - relevant.filter((item) => previews[item.id]).length
    if (remaining <= 0) return
    const targets = relevant
      .filter((item) => !safePreviewUrl(item.thumb) && !previewAttempted.current.has(item.id))
      .slice(0, remaining)
    if (targets.length === 0) return
    let live = true
    const generate = async () => {
      for (const item of targets) {
        previewAttempted.current.add(item.id)
        try {
          const result = await window.maxlabel.share.content.get(context, item.id)
          if (!live || !result.ok || !result.item) continue
          if (category === 'template' && result.item.storageType === 1 && result.item.content) {
            const doc = fromDocJson(result.item.content)
            const url = await renderLabelDataUrl(doc, { dpi: 36 })
            if (live) setPreviews((current) => ({ ...current, [item.id]: url }))
          } else if (category === 'image') {
            const url = safePreviewUrl(result.item.downloadUrl) ?? safePreviewUrl(result.item.content)
            if (url && live) setPreviews((current) => ({ ...current, [item.id]: url }))
          }
        } catch {
          // 预览是增强信息；失败时保留类型图标。
        }
      }
    }
    void generate()
    return () => { live = false }
  }, [items, category, space, member, options.mallBaseUrl, context, previews])

  const cards: SpaceCardItem[] = space === 'platform'
    ? platformItems
    : items.map((item) => ({ ...item, thumb: item.thumb ?? previews[item.id] }))
  const visibleCards = cards.filter((item) => item.name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()))
  const section = cloudSectionState(
    busy || (!metaReady && !error),
    error,
    cards.length
  )
  const title = space === 'platform' ? t('start.platformSpace') : space === 'personal' ? t('start.personalSpace') : t('start.enterpriseSpace')
  const enterpriseUnavailable = space === 'enterprise' && overview !== null && !enterpriseSeatActive
  // 「文件夹的文件数量」优先取后端统计值；没有统计时退回当前分类已加载的文件数。
  const folderFileCount = space === 'personal'
    ? personalFolders.find((folder) => folder.id === personalFolderId)?.contentCount
    : space === 'enterprise' && !mineView
      ? folders.find((folder) => folder.id === folderId)?.contentCount
      : undefined
  const largeFileSet = (typeof folderFileCount === 'number' && folderFileCount > LIST_VIEW_THRESHOLD)
    || cards.length > LIST_VIEW_THRESHOLD
  const viewMode = viewOverride ?? (largeFileSet ? 'list' : 'icon')
  const listMode = viewMode === 'list' && space !== 'platform'
  const openSpaceItem = (item: SpaceCardItem) => {
    if (space === 'platform') void openPlatform(item as PlatformContentItem)
    else void openContent(item as ShareContentItem)
  }
  const canDeleteItem = (item: SpaceCardItem) =>
    space !== 'platform' && (space === 'personal' ? item.canDelete !== false : item.canDelete === true)
  const typeLabelOf = (contentType: number) =>
    contentType === 1 ? t('start.categoryTemplate')
      : contentType === 5 ? t('start.categoryImage')
        : t('start.categoryDataSource')

  return (
    <section className="start-space" data-testid="start-space" data-space={space}>
      <div className="start-space-heading">
        <div><h3>{title}</h3><p className="start-space-description">{t(space === 'enterprise' ? 'start.enterpriseDescription' : space === 'personal' ? 'start.personalDescription' : 'start.platformDescription')}</p></div>
        <div className="start-space-heading-actions">
          <button type="button" className={`start-space-refresh${busy ? ' is-refreshing' : ''}`} data-testid="start-space-refresh" aria-label={t('start.refreshFiles')} title={t('start.refreshFiles')} onClick={() => void refreshAll()} disabled={busy}>
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.34 6.66" /><path d="M20 4v7h-7" /></svg>
          </button>
        </div>
      </div>

      {!options.mallBaseUrl && (
        <div className="start-empty" data-testid="start-space-config">{t('start.spaceConfig')}</div>
      )}

      {options.mallBaseUrl && !member && (
        <div className="start-empty" data-testid="start-space-login">
          <div>{t('start.spaceLogin')}</div>
          <button type="button" className="start-link-button" onClick={onLogin}>{t('entitlement.login')}</button>
        </div>
      )}

      {options.mallBaseUrl && member && (
        <div className={`start-space-browser${space === 'personal' || (space === 'enterprise' && enterpriseSeatActive) ? ' has-folders' : ''}`}>
          {space === 'personal' && (
            <aside className="start-folder-sidebar">
              <div className="start-folder-sidebar-title">{t('start.personalFolders')}</div>
              <div className="start-folder-grid" data-testid="start-space-personal-folders">
                <div className="start-folder-tile-wrap">
                  <button
                    type="button"
                    className="start-folder-tile"
                    data-testid="start-space-personal-all"
                    data-active={personalFolderId === null ? 'true' : 'false'}
                    onClick={() => selectPersonalFolder(null)}
                  >
                    <span className="start-folder-tile-icon"><FolderGlyph /></span>
                    <span className="start-folder-name">{t('start.allContent')}</span>
                  </button>
                </div>
                <div className="start-folder-tile-wrap">
                  <button
                    type="button"
                    className="start-folder-tile"
                    data-testid="start-space-personal-root"
                    data-active={personalFolderId === 0 ? 'true' : 'false'}
                    onClick={() => selectPersonalFolder(0)}
                  >
                    <span className="start-folder-tile-icon"><FolderGlyph /></span>
                    <span className="start-folder-name">{t('start.rootFolder')}</span>
                  </button>
                </div>
                {renderPersonalTree(null, 0)}
              </div>
            </aside>
          )}
          {space === 'enterprise' && enterpriseSeatActive && (
            <aside className="start-folder-sidebar"><div className="start-folder-sidebar-title">{t('start.folders')}</div><div className="start-folder-grid" data-testid="start-space-folders">
              <div className="start-folder-tile-wrap">
                <button
                  type="button"
                  data-testid="start-space-folder-mine"
                  data-active={mineView ? 'true' : 'false'}
                  className="start-folder-tile"
                  onClick={() => void loadMine()}
                >
                  <span className="start-folder-tile-icon"><UploadGlyph /></span>
                  <span className="start-folder-name">{t('start.spaceMine')}</span>
                </button>
              </div>
              {folders.map((folder) => (
                <div key={folder.id} className="start-folder-tile-wrap">
                  <button
                    type="button"
                    data-testid="start-space-folder"
                    data-active={!mineView && folderId === folder.id ? 'true' : 'false'}
                    className="start-folder-tile"
                    title={folder.name}
                    onClick={() => void loadFolder(folder.id)}
                  >
                    <span className="start-folder-tile-icon"><FolderGlyph /></span>
                    <span className="start-folder-name">{folder.name}</span>
                  </button>
                  {(overview?.enterprise?.isAdmin || folder.canManage) && (
                    <button
                      type="button"
                      className="start-folder-perm"
                      data-testid="start-space-folder-permissions"
                      title={t('start.folderPermissions')}
                      onClick={() => setPermissionsFolder(folder)}
                    >
                      {t('start.folderPermissions')}
                    </button>
                  )}
                </div>
              ))}
              {overview?.enterprise?.isAdmin === true && overview.enterprise.readOnly !== true && (
                <div className="start-folder-tile-wrap">
                  <button
                    type="button"
                    className="start-folder-tile start-folder-add"
                    data-testid="start-space-new-folder"
                    onClick={() => { setFolderName(''); setFolderDialogOpen(true) }}
                    disabled={busy}
                  >
                    <span className="start-folder-tile-icon"><PlusGlyph /></span>
                    <span className="start-folder-name">{t('start.newFolder')}</span>
                  </button>
                </div>
              )}
            </div></aside>
          )}

          <div className="start-space-content">
          <div className="start-space-categories" data-testid="start-space-categories">
            {(['template', 'image', 'data'] as SpaceCategory[]).map((kind) => (
              <button
                key={kind}
                type="button"
                className="start-space-category"
                data-testid={`start-space-category-${kind}`}
                data-active={category === kind ? 'true' : 'false'}
                onClick={() => { setCategory(kind); setNotice('') }}
              >
                {kind === 'template' ? t('start.categoryTemplate') : kind === 'image' ? t('start.categoryImage') : t('start.categoryDataSource')}
              </button>
            ))}
          </div>

          {space === 'platform' && (
            <div className="start-space-platform-categories" data-testid="start-space-platform-category">
              <button
                type="button"
                className="start-space-platform-category"
                data-active={platformCategory === '' ? 'true' : 'false'}
                onClick={() => { setPlatformCategory(''); setNotice('') }}
              >
                {t('start.allCategories')}
              </button>
              {platformCategories.map((value) => (
                <button
                  key={value}
                  type="button"
                  className="start-space-platform-category"
                  data-active={platformCategory === value ? 'true' : 'false'}
                  onClick={() => { setPlatformCategory(value); setNotice('') }}
                >
                  {value}
                </button>
              ))}
            </div>
          )}

          {space === 'enterprise' && overview?.enterprise && (
            <div className="start-space-meta">
              {overview.enterprise.orgName}
              {overview.enterprise.readOnly ? ` · ${t('entitlement.readOnlyShort')}` : ''}
            </div>
          )}

          {!enterpriseUnavailable && (
            <div className="start-file-toolbar">
              <div className="start-file-location"><FolderGlyph /><span>{space === 'enterprise' ? (mineView ? t('start.spaceMine') : folders.find((folder) => folder.id === folderId)?.name || title) : title}</span><span className="start-file-count">{t('start.fileCount', { count: visibleCards.length })}</span></div>
              <div className="start-file-toolbar-actions">
                <input type="search" className="start-file-search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder={t('start.searchFiles')} aria-label={t('start.searchFiles')} />
                {space !== 'platform' && (
                  <div className="start-file-view-toggle" data-testid="start-space-view" role="group" aria-label={t('start.viewMode')}>
                    <button
                      type="button"
                      data-testid="start-space-view-icon"
                      data-active={viewMode === 'icon' ? 'true' : 'false'}
                      title={t('start.viewIcons')}
                      aria-label={t('start.viewIcons')}
                      onClick={() => setViewOverride('icon')}
                    >
                      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <rect x="4" y="4" width="6.5" height="6.5" rx="1" /><rect x="13.5" y="4" width="6.5" height="6.5" rx="1" /><rect x="4" y="13.5" width="6.5" height="6.5" rx="1" /><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1" />
                      </svg>
                    </button>
                    <button
                      type="button"
                      data-testid="start-space-view-list"
                      data-active={viewMode === 'list' ? 'true' : 'false'}
                      title={t('start.viewList')}
                      aria-label={t('start.viewList')}
                      onClick={() => setViewOverride('list')}
                    >
                      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M5 7h14M5 12h14M5 17h14" />
                      </svg>
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {enterpriseUnavailable && (
            <div className="start-empty" data-testid="start-space-empty">{t('start.enterpriseSeatRequired')}</div>
          )}

          {!enterpriseUnavailable && section === 'loading' && <div className="start-empty" data-testid="start-space-loading">{t('start.spaceLoading')}</div>}
          {!enterpriseUnavailable && section === 'error' && (
            <div className="start-empty" data-testid="start-space-error">
              <div>{error || t('start.spaceError')}</div>
              <button type="button" className="start-link-button" onClick={() => void refreshAll()}>{t('start.cloudRetry')}</button>
            </div>
          )}
          {!enterpriseUnavailable && section === 'empty' && !canUpload && (
            <div className="start-empty" data-testid="start-space-empty">
              {space === 'enterprise' && enterpriseSeatActive && folders.length === 0
                ? t('start.spaceFoldersEmpty')
                : t('start.spaceEmpty')}
            </div>
          )}

          {notice && <div className="start-space-notice" data-testid="start-space-notice">{notice}</div>}

          {!enterpriseUnavailable && section === 'list' && visibleCards.length === 0 && <div className="start-empty">{t('start.noSearchResults')}</div>}
          {!enterpriseUnavailable && ((section === 'list' && (visibleCards.length > 0 || canUpload)) || (section === 'empty' && canUpload)) && (
            listMode ? (
              <ul className="start-cloud-rows" data-testid="start-space-rows">
                {visibleCards.map((item) => (
                  <li key={item.id}>
                    <SpaceRow
                      item={item}
                      typeLabel={typeLabelOf(item.contentType)}
                      deleteLabel={t('start.spaceDelete')}
                      onOpen={() => openSpaceItem(item)}
                      {...(canDeleteItem(item) ? { onDelete: () => setDeleteTarget(item as ShareContentItem) } : {})}
                    />
                  </li>
                ))}
                {canUpload && (
                  <li>
                    <button type="button" className="start-cloud-row start-cloud-row-upload" data-testid="start-space-upload" onClick={() => void upload()} disabled={busy}>
                      <PlusGlyph />
                      {t('start.spaceUpload')}
                    </button>
                  </li>
                )}
              </ul>
            ) : (
              <ul className="start-cloud-list" data-testid="start-space-list">
                {visibleCards.map((item) => (
                  <li key={item.id}>
                    <SpaceCard
                      item={item}
                      deleteLabel={t('start.spaceDelete')}
                      onOpen={() => openSpaceItem(item)}
                      {...(canDeleteItem(item) ? { onDelete: () => setDeleteTarget(item as ShareContentItem) } : {})}
                    />
                  </li>
                ))}
                {canUpload && (
                  <li className="start-upload-cell">
                    <button type="button" className="start-upload-tile" data-testid="start-space-upload" aria-label={t('start.spaceUpload')} title={t('start.spaceUpload')} onClick={() => void upload()} disabled={busy}>
                      <PlusGlyph />
                    </button>
                  </li>
                )}
              </ul>
            )
          )}
          {!enterpriseUnavailable && (
            <SpacePagination page={pageNo} hasNext={hasNextPage} busy={busy}
              onPage={(number) => setRequestedPage({ key: listingKey, number })} />
          )}
          </div>
        </div>
      )}

      {deleteTarget && (
        <Modal title={t('start.deleteContentTitle')} onClose={() => setDeleteTarget(null)} width={380} testId="start-delete-content-dialog">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div>{t('start.deleteContentMessage', { name: deleteTarget.name })}</div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" style={dialogButton()} onClick={() => setDeleteTarget(null)}>
                {t('common.cancel')}
              </button>
              <button
                type="button"
                data-testid="start-delete-content-confirm"
                style={{ ...dialogButton(true), background: '#B3261E', borderColor: '#B3261E' }}
                onClick={() => void confirmDelete()}
              >
                {t('start.spaceDelete')}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {folderDialogOpen && (
        <Modal title={t('start.newFolder')} onClose={() => setFolderDialogOpen(false)} width={380} testId="start-new-folder-dialog">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <input
              autoFocus
              data-testid="start-new-folder-name"
              value={folderName}
              onChange={(event) => setFolderName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && folderName.trim()) void createFolder()
              }}
              placeholder={t('start.folderName')}
              style={{
                padding: '8px 10px',
                border: '1px solid #D5D4CD',
                borderRadius: 6,
                fontSize: 13,
                fontFamily: 'inherit'
              }}
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" style={dialogButton()} onClick={() => setFolderDialogOpen(false)}>
                {t('common.cancel')}
              </button>
              <button
                type="button"
                data-testid="start-new-folder-confirm"
                style={dialogButton(true)}
                disabled={!folderName.trim()}
                onClick={() => void createFolder()}
              >
                {t('common.ok')}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {permissionsFolder && (
        <ShareFolderMembersDialog
          options={options}
          folder={permissionsFolder}
          onClose={() => setPermissionsFolder(null)}
          onSaved={() => { setPermissionsFolder(null); void refreshFolders() }}
        />
      )}

      {batchOpen && (
        <TemplateUploadProgressDialog
          items={batchItems}
          result={batchResult}
          onCancel={() => { cancelBatch.current = true }}
          onClose={() => { setBatchOpen(false); setBatchResult(null) }}
        />
      )}

      {promptDialog}
    </section>
  )
}

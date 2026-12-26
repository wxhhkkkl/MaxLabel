import { useEffect, useState } from 'react'
import Modal from './Modal'
import { IData, INew, INext, IOpen, IRecord, IRefresh } from '../editor/icons'
import './open-template-dialog.css'
import LText from '../features/i18n/LText'
import type { AppOptions } from './OptionsDialog'
import type { MallMember, ShareContentItem } from '../../../shared/ipcContract'
import { useI18n } from '../features/i18n/useI18n'
import { useShareLibrary } from '../features/cloud/useShareLibrary'
import { cloudContentCanEdit, shareContext } from '../features/cloud/shareLibrary'
import { libraryAccessState, normalizeOpenTemplateSource, type OpenTemplateSource } from '../features/cloud/openTemplateState'
import type { CloudOrigin } from '../features/workspace/useDocumentWorkspace'

export interface RecentTemplateItem {
  name: string
  path?: string
}

interface Props {
  options: AppOptions
  member: MallMember | null
  recents: RecentTemplateItem[]
  onClose: () => void
  onOpenLocal: () => void
  onOpenRecent: (item: RecentTemplateItem) => void
  onOpenCloud: (content: string, name: string, origin: CloudOrigin) => void
  onSourceChange: (source: OpenTemplateSource) => void
  onLogin: () => void
}

const sources = [
  { id: 'local', label: '本机文件', icon: IOpen },
  { id: 'personal', label: '个人模板库', icon: IRecord },
  { id: 'enterprise', label: '企业模板库', icon: IData }
] as const

function formatTime(value: string | undefined, language: string): string {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString(language === 'en-US' ? 'en-US' : 'zh-CN')
}

export default function OpenTemplateDialog({
  options, member, recents, onClose, onOpenLocal, onOpenRecent, onOpenCloud,
  onSourceChange, onLogin
}: Props) {
  const { t, language } = useI18n()
  const [source, setSource] = useState<OpenTemplateSource>(() => normalizeOpenTemplateSource(options.lastOpenTemplateSource))
  const [personalFolderId, setPersonalFolderId] = useState<number | null>(null)
  const [enterpriseFolderId, setEnterpriseFolderId] = useState<number | null>(null)
  const personal = useShareLibrary({ options, member, scope: 1, folderId: personalFolderId })
  const enterprise = useShareLibrary({ options, member, scope: 2, folderId: enterpriseFolderId })
  const personalAccess = libraryAccessState('personal', member, personal.overview)
  const enterpriseAccess = libraryAccessState('enterprise', member, enterprise.overview)
  const [opening, setOpening] = useState<number | null>(null)
  const [openError, setOpenError] = useState('')

  useEffect(() => {
    if (enterpriseFolderId != null && enterprise.folders.some((folder) => folder.id === enterpriseFolderId)) return
    const first = enterprise.folders[0]
    if (first) setEnterpriseFolderId(first.id)
  }, [enterpriseFolderId, enterprise.folders])

  const changeSource = (next: OpenTemplateSource) => {
    setOpenError('')
    setSource(next)
    onSourceChange(next)
  }

  const collect = async (item: ShareContentItem) => {
    setOpening(item.id)
    setOpenError('')
    try {
      const context = shareContext(options)
      const result = await window.maxlabel.share.content.get(context, item.id)
      if (result.ok && result.item?.content) {
        onOpenCloud(result.item.content, result.item.name || item.name, {
          id: item.id,
          scope: item.scope,
          folderId: item.folderId ?? null,
          name: item.name,
          context,
          canEdit: cloudContentCanEdit(result.item)
        })
      } else {
        setOpenError(result.error || t('templateLibrary.open.failed'))
      }
    } catch (error) {
      setOpenError(error instanceof Error ? error.message : t('templateLibrary.open.failed'))
    } finally {
      setOpening(null)
    }
  }

  const library = source === 'personal' ? personal : enterprise
  const access = source === 'personal' ? personalAccess : enterpriseAccess
  const folderId = source === 'personal' ? personalFolderId : enterpriseFolderId
  const folder = library.folders.find((item) => item.id === folderId)
  const showFolders = source !== 'local' && !!library.overview && access.canBrowse && !!options.mallBaseUrl
  const activeLabel = sources.find((item) => item.id === source)!.label

  const selectFolder = (id: number | null) => {
    setOpenError('')
    if (source === 'personal') setPersonalFolderId(id)
    else setEnterpriseFolderId(id)
  }

  const folderButton = (id: number | null, label: React.ReactNode, depth = 0, testId?: string) => (
    <button
      key={String(id)}
      type="button"
      data-testid={testId}
      className="open-picker-folder"
      aria-pressed={id === folderId}
      style={{ paddingInlineStart: 10 + Math.min(depth, 4) * 12 }}
      onClick={() => selectFolder(id)}
    ><span aria-hidden="true"><IOpen /></span><span>{label}</span></button>
  )

  const renderPersonalTree = (parentId: number | null, depth: number, ancestors = new Set<number>()): React.ReactNode[] =>
    personal.folders
      .filter((item) => (item.parentId ?? null) === parentId && !ancestors.has(item.id))
      .sort((a, b) => a.name.localeCompare(b.name, language))
      .flatMap((item) => [
        folderButton(item.id, item.name, depth, 'open-template-personal-folder'),
        ...renderPersonalTree(item.id, depth + 1, new Set([...ancestors, item.id]))
      ])

  const renderLibraryContent = () => {
    if (!member) return (
      <div className="open-picker-empty">
        <span className="open-picker-empty-icon" aria-hidden="true"><IOpen /></span>
        <span>{t('templateLibrary.access.loginRequired')}</span>
        <button type="button" data-testid="open-template-login" className="open-picker-action is-primary" onClick={onLogin}><LText text="登录" /></button>
      </div>
    )
    if (!options.mallBaseUrl) return (
      <div data-testid="open-template-library-error" className="open-picker-empty is-error" role="alert">{t('templateLibrary.access.mallNotConfigured')}</div>
    )
    const libraryError = (className: string) => (
      <div data-testid="open-template-library-error" className={className} role="alert">
        <span>{library.error}</span>
        <button type="button" data-testid="open-template-library-retry" className="open-picker-action" onClick={library.reload}>
          <IRefresh />{t('templateLibrary.access.retry')}
        </button>
      </div>
    )
    if (library.error && (!library.overview || !access.canBrowse || !library.items.length)) {
      return libraryError('open-picker-empty is-error')
    }
    if (library.loading || !library.overview) return (
      <div data-testid="open-template-library-loading" className="open-picker-empty" role="status">{t('common.loading')}</div>
    )
    if (!access.canBrowse) return (
      <div className="open-picker-empty" role="status">{access.message ? t(access.message) : t('templateLibrary.open.unavailable')}</div>
    )
    if (!library.items.length) return (
      <div className="open-picker-empty"><span aria-hidden="true" className="open-picker-empty-icon"><INew /></span><LText text="暂无模板" /></div>
    )
    return (
      <>
        {library.error && libraryError('open-picker-error is-inline')}
        {openError && <div className="open-picker-error" role="alert">{openError}</div>}
        <ul className="open-picker-list">
          {library.items.map((item) => (
            <li key={item.id} className="open-picker-row" data-testid="open-template-library-item">
              <span className="open-picker-thumb" aria-hidden="true">
                {item.thumb ? <img src={item.thumb} alt="" loading="lazy" /> : <INew />}
              </span>
              <div className="open-picker-item">
                <div className="open-picker-name" title={item.name}>{item.name}</div>
                <div className="open-picker-meta">
                  {item.createTime && <span>{formatTime(item.createTime, language)}</span>}
                  {!!item.sizeBytes && <span>{Math.ceil(item.sizeBytes / 1024)} KB</span>}
                </div>
              </div>
              <button type="button" className="open-picker-action" disabled={opening !== null} onClick={() => void collect(item)}>
                {opening === item.id ? <LText text="打开中…" /> : <LText text="打开" />}
              </button>
            </li>
          ))}
        </ul>
      </>
    )
  }

  return (
    <Modal title={t('templateLibrary.open.title')} onClose={onClose} width={920} stableContentHeight={560}>
      <div data-testid="open-template-dialog" className="open-picker">
        <aside className="open-picker-sidebar">
          <div className="open-picker-sources">
            {sources.map(({ id, label, icon: SourceIcon }) => (
              <button key={id} type="button" data-testid={'open-template-tab-' + id}
                className="open-picker-source" aria-pressed={source === id} onClick={() => changeSource(id)}>
                <span aria-hidden="true"><SourceIcon /></span><span><LText text={label} /></span>
              </button>
            ))}
          </div>
          {showFolders && (
            <div className="open-picker-folders" data-testid={source === 'enterprise' ? 'open-template-enterprise-folder' : undefined}>
              <h3>{t('start.personalFolders')}</h3>
              {source === 'personal' ? (
                <>
                  {folderButton(null, t('start.allContent'))}
                  {folderButton(0, t('start.rootFolder'))}
                  {renderPersonalTree(null, 0)}
                </>
              ) : (
                library.folders.length ? library.folders.map((item) => folderButton(item.id, item.name, 0, 'open-template-enterprise-folder-item'))
                  : <div className="open-picker-no-folders"><LText text="暂无可用文件夹" /></div>
              )}
            </div>
          )}
        </aside>

        <main className="open-picker-main">
          <header className="open-picker-header">
            <div className="open-picker-heading">
              <h2>{source === 'local' ? <LText text="最近使用" /> : <LText text={activeLabel} />}</h2>
              {source !== 'local' && showFolders && (
                <div className="open-picker-location" title={folder?.name}>
                  {folder?.name ?? (folderId === 0 ? t('start.rootFolder') : t('start.allContent'))}
                </div>
              )}
            </div>
            {source === 'local' ? (
              <button type="button" data-testid="open-template-local-browse" className="open-picker-action is-primary" onClick={onOpenLocal}>
                <IOpen /><LText text="浏览本机文件…" />
              </button>
            ) : showFolders && (
              <button type="button" className="open-picker-action is-icon" title={t('start.refreshFiles')} aria-label={t('start.refreshFiles')}
                disabled={library.loading} onClick={library.reload}><IRefresh /></button>
            )}
          </header>
          <div key={source + ':' + (source === 'local' ? '' : folderId)} className="open-picker-content">
            {source === 'local' ? (
              recents.length ? (
                <ul className="open-picker-list">
                  {recents.map((item, index) => (
                    <li key={(item.path ?? item.name) + '-' + index}>
                      <button type="button" className="open-picker-row is-clickable" onClick={() => onOpenRecent(item)}>
                        <span className="open-picker-file-icon" aria-hidden="true"><INew /></span>
                        <span className="open-picker-item">
                          <span className="open-picker-name" title={item.name}>{item.name}</span>
                          <span className="open-picker-path" title={item.path}>{item.path || t('templateLibrary.open.relocate')}</span>
                        </span>
                        <span className="open-picker-chevron" aria-hidden="true"><INext /></span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : <div className="open-picker-empty"><span className="open-picker-empty-icon" aria-hidden="true"><IRecord /></span><LText text="暂无最近文件" /></div>
            ) : renderLibraryContent()}
          </div>
        </main>
      </div>
    </Modal>
  )
}

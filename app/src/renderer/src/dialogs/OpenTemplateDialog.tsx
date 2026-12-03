import { useEffect, useState } from 'react'
import Modal from './Modal'
import LText from '../features/i18n/LText'
import type { AppOptions } from './OptionsDialog'
import type { MallMember, ShareContentItem } from '../../../shared/ipcContract'
import { useI18n } from '../features/i18n/useI18n'
import { useShareLibrary, type ShareLibraryState } from '../features/cloud/useShareLibrary'
import { shareContext } from '../features/cloud/shareLibrary'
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

const button: React.CSSProperties = {
  padding: '5px 12px', borderRadius: 6, border: '1px solid #D5D4CD', background: '#fff',
  cursor: 'pointer', fontSize: 12.5, fontFamily: 'inherit', color: '#2E6E93'
}
const rowStyle: React.CSSProperties = {
  border: '1px solid #E4E3DD', borderRadius: 8, padding: '8px 10px', display: 'flex',
  alignItems: 'center', justifyContent: 'space-between', gap: 10, background: '#fff'
}
const thumbStyle: React.CSSProperties = {
  width: 56, height: 40, objectFit: 'contain', border: '1px solid #E8E7E2', borderRadius: 4, background: '#fff'
}
const treeNodeStyle = (active: boolean, depth = 0): React.CSSProperties => ({
  display: 'block', width: '100%', textAlign: 'left', border: 0, borderRadius: 6,
  padding: `7px 8px 7px ${10 + depth * 14}px`, margin: '1px 0', cursor: 'pointer',
  fontFamily: 'inherit', fontSize: 12.5, color: active ? '#1A4F6E' : '#374151',
  background: active ? '#EAF1FF' : 'transparent', fontWeight: active ? 600 : 400
})
const treeHeading: React.CSSProperties = {
  margin: '14px 8px 5px', fontSize: 11, color: '#9CA3AF', letterSpacing: 0.3
}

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
          context
        })
      } else {
        setOpenError(result.error || t('templateLibrary.open.failed'))
      }
    } finally {
      setOpening(null)
    }
  }

  const renderPersonalTree = (parentId: number | null, depth: number): React.ReactNode[] =>
    personal.folders
      .filter((folder) => (folder.parentId ?? null) === parentId)
      .sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))
      .flatMap((folder) => [
        <button
          key={folder.id}
          type="button"
          data-testid="open-template-personal-folder"
          style={treeNodeStyle(source === 'personal' && personalFolderId === folder.id, depth)}
          onClick={() => { setPersonalFolderId(folder.id); changeSource('personal') }}
        >{folder.name}</button>,
        ...renderPersonalTree(folder.id, depth + 1)
      ])

  const renderLibraryContent = (
    library: ShareLibraryState,
    access: ReturnType<typeof libraryAccessState>
  ) => {
    if (!member) {
      return (
        <div style={{ padding: '48px 0', textAlign: 'center', fontSize: 13, color: '#6B7280' }}>
          <div style={{ marginBottom: 10 }}>{t('templateLibrary.access.loginRequired')}</div>
          <button type="button" data-testid="open-template-login" style={button} onClick={onLogin}><LText text="登录"/></button>
        </div>
      )
    }
    if (!options.mallBaseUrl) {
      return <div data-testid="open-template-library-error" style={{ padding: '48px 0', textAlign: 'center', fontSize: 13, color: '#B3261E' }}>{t('templateLibrary.access.mallNotConfigured')}</div>
    }
    if (!library.overview && !library.error) {
      return <div data-testid="open-template-library-loading" style={{ padding: '48px 0', textAlign: 'center', fontSize: 13, color: '#6B7280' }}><LText text="加载中…"/></div>
    }
    if (library.error && !library.overview) {
      return (
        <div data-testid="open-template-library-error" style={{ padding: '48px 0', textAlign: 'center', fontSize: 13, color: '#B3261E' }}>
          <div style={{ marginBottom: 10 }}>{library.error}</div>
          <button type="button" data-testid="open-template-library-retry" style={button} onClick={library.reload}>{t('templateLibrary.access.retry')}</button>
        </div>
      )
    }
    if (!access.canBrowse) {
      return <div style={{ padding: '48px 0', textAlign: 'center', fontSize: 13, color: '#B3261E' }}>{access.message ? t(access.message) : t('templateLibrary.open.unavailable')}</div>
    }
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {library.error && <div style={{ fontSize: 12, color: '#B3261E' }}>{library.error}</div>}
        {openError && <div style={{ fontSize: 12, color: '#B3261E' }}>{openError}</div>}
        {library.loading && <div style={{ fontSize: 12, color: '#6B7280' }}><LText text="加载中…"/></div>}
        {!library.loading && !library.error && library.items.length === 0 && (
          <div style={{ padding: '48px 0', textAlign: 'center', fontSize: 13, color: '#9CA3AF' }}><LText text="暂无模板"/></div>
        )}
        <div style={{ maxHeight: 380, overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
          {library.items.map((item) => (
            <div key={item.id} style={rowStyle} data-testid="open-template-library-item">
              <div style={{ display: 'flex', gap: 10, alignItems: 'center', minWidth: 0 }}>
                {item.thumb ? <img src={item.thumb} alt={item.name} style={thumbStyle} /> : <span style={{ ...thumbStyle, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: '#9CA3AF' }}>—</span>}
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: 600 }}>{item.name}</div>
                  <div style={{ fontSize: 11, color: '#6B7280', marginTop: 2 }}>
                    {formatTime(item.createTime, language)} · {Math.ceil((item.sizeBytes ?? 0) / 1024)} KB
                  </div>
                </div>
              </div>
              <button type="button" style={button} disabled={opening === item.id} onClick={() => void collect(item)}>
                {opening === item.id ? <LText text="打开中…"/> : <LText text="打开"/>}
              </button>
            </div>
          ))}
        </div>
      </div>
    )
  }

  const activeTitle = source === 'local'
    ? t('start.localFiles')
    : source === 'personal'
      ? t('start.personalSpace')
      : t('start.enterpriseSpace')

  return (
    <Modal title={t('templateLibrary.open.title')} onClose={onClose} width={860}>
      <div data-testid="open-template-dialog" style={{ display: 'flex', minHeight: 480, border: '1px solid #ECEBE6', borderRadius: 10, overflow: 'hidden' }}>
        <aside style={{ width: 228, flexShrink: 0, borderRight: '1px solid #ECEBE6', background: '#FAFAF8', padding: '8px 8px 12px', overflow: 'auto' }}>
          <button
            type="button"
            data-testid="open-template-tab-local"
            style={treeNodeStyle(source === 'local')}
            onClick={() => changeSource('local')}
          ><LText text="本机文件"/></button>

          <div style={treeHeading}><LText text="个人模板库"/></div>
          <button
            type="button"
            data-testid="open-template-tab-personal"
            style={treeNodeStyle(source === 'personal')}
            onClick={() => changeSource('personal')}
          ><LText text="全部内容"/></button>
          <button
            type="button"
            style={treeNodeStyle(source === 'personal' && personalFolderId === 0)}
            onClick={() => { setPersonalFolderId(0); changeSource('personal') }}
          ><LText text="根目录"/></button>
          {renderPersonalTree(null, 0)}

          <div style={treeHeading}><LText text="企业模板库"/></div>
          <button
            type="button"
            data-testid="open-template-tab-enterprise"
            style={treeNodeStyle(source === 'enterprise')}
            onClick={() => changeSource('enterprise')}
          ><LText text="全部内容"/></button>
          <div data-testid="open-template-enterprise-folder">
            {enterprise.folders.map((folder) => (
              <button
                key={folder.id}
                type="button"
                data-testid="open-template-enterprise-folder-item"
                style={treeNodeStyle(source === 'enterprise' && enterpriseFolderId === folder.id, 1)}
                onClick={() => { setEnterpriseFolderId(folder.id); changeSource('enterprise') }}
              >{folder.name}</button>
            ))}
            {enterprise.folders.length === 0 && <div style={{ ...treeNodeStyle(false, 1), color: '#9CA3AF', cursor: 'default' }}><LText text="暂无可用文件夹"/></div>}
          </div>
        </aside>

        <main style={{ flex: 1, minWidth: 0, padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', borderBottom: '1px solid #F0F0EC', paddingBottom: 8 }}>
            <div style={{ fontSize: 14, fontWeight: 600 }}>{activeTitle}</div>
            {source === 'personal' && <div style={{ fontSize: 11, color: '#6B7280' }}>{personalFolderId === null ? t('start.allContent') : personalFolderId === 0 ? t('start.rootFolder') : ''}</div>}
            {source === 'enterprise' && <div style={{ fontSize: 11, color: '#6B7280' }}>{enterprise.folders.find((folder) => folder.id === enterpriseFolderId)?.name ?? ''}</div>}
          </div>

          {source === 'local' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div>
                <button type="button" data-testid="open-template-local-browse" style={{ ...button, background: '#2E6E93', color: '#fff', borderColor: '#2E6E93' }} onClick={onOpenLocal}><LText text="浏览本机文件…"/></button>
              </div>
              <div style={{ fontSize: 12, color: '#6B7280' }}><LText text="最近使用"/></div>
              <div style={{ maxHeight: 360, overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
                {recents.length === 0 && <div style={{ fontSize: 13, color: '#9CA3AF', padding: '48px 0', textAlign: 'center' }}><LText text="暂无最近文件"/></div>}
                {recents.map((item, index) => (
                  <button key={`${item.path ?? item.name}-${index}`} type="button" onClick={() => onOpenRecent(item)} style={{ ...rowStyle, cursor: 'pointer', textAlign: 'left' }}>
                    <span style={{ fontSize: 13 }}>{item.name}</span>
                    <span style={{ fontSize: 11, color: '#6B7280' }}>{item.path || t('templateLibrary.open.relocate')}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
          {source === 'personal' && renderLibraryContent(personal, personalAccess)}
          {source === 'enterprise' && renderLibraryContent(enterprise, enterpriseAccess)}
        </main>
      </div>
    </Modal>
  )
}

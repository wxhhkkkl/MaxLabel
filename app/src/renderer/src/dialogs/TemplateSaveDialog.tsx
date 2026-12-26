import { useState } from 'react'
import type { MallMember } from '../../../shared/ipcContract'
import { Icon, IOpen, IRefresh } from '../editor/icons'
import { cloudTemplateName, createTemplateDestination, validateTemplateDestination, type TemplateLibraryDestination } from '../features/cloud/templateDestination'
import { useShareLibrary } from '../features/cloud/useShareLibrary'
import LText from '../features/i18n/LText'
import { useI18n } from '../features/i18n/useI18n'
import type { CloudOrigin } from '../features/workspace/useDocumentWorkspace'
import Modal from './Modal'
import type { AppOptions } from './OptionsDialog'
import './template-destination-dialog.css'

export type TemplateSaveChoice =
  | { kind: 'local'; choosePath: boolean }
  | { kind: 'update-cloud' }
  | { kind: 'new-cloud'; destination: TemplateLibraryDestination; name: string }

interface Props {
  options: AppOptions
  member: MallMember | null
  name: string
  localPath?: string
  origin?: CloudOrigin
  startInCloud: boolean
  /** 元素级受限模板只能本地另存，不允许写回云端。 */
  localOnly?: boolean
  saveAs: boolean
  loginOpen: boolean
  onLogin: () => void
  onClose: () => void
  onCommit: (choice: TemplateSaveChoice) => Promise<boolean>
}

export default function TemplateSaveDialog({
  options, member, name, localPath, origin, startInCloud, localOnly = false, saveAs, loginOpen, onLogin, onClose, onCommit
}: Props) {
  const { t, language } = useI18n()
  const [cloud, setCloud] = useState(localOnly ? false : startInCloud)
  const canUpdate = Boolean(origin) && !saveAs
  const [updateOriginal, setUpdateOriginal] = useState(canUpdate)
  const [scope, setScope] = useState<1 | 2>(origin?.scope === 2 ? 2 : 1)
  const [foldersByScope, setFoldersByScope] = useState<{ 1: number | null; 2: number | null }>({
    1: origin?.scope === 1 ? origin.folderId || null : null,
    2: origin?.scope === 2 ? origin.folderId ?? null : null
  })
  const [query, setQuery] = useState('')
  const copyName = cloudTemplateName(t('templateLibrary.save.copyName', { name: name.replace(/\.msdx$/i, '') }))
  const [fileName, setFileName] = useState(saveAs && origin ? copyName : name)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const overwrite = cloud && canUpdate && updateOriginal
  const browse = cloud && !overwrite && !loginOpen
  const personal = useShareLibrary({ options, member, scope: 1, enabled: browse && scope === 1, includeContents: false })
  const enterprise = useShareLibrary({ options, member, scope: 2, enabled: browse && scope === 2, includeContents: false })
  const library = scope === 1 ? personal : enterprise
  const scopeLabel = (value: 1 | 2) => t(value === 1 ? 'start.personalSpace' : 'start.enterpriseSpace')
  const byId = new Map(library.folders.map((folder) => [folder.id, folder]))
  const folders = library.folders.map((folder) => {
    const parts = [folder.name]
    const seen = new Set([folder.id])
    let parent = scope === 1 && folder.parentId != null ? byId.get(folder.parentId) : undefined
    while (parent && !seen.has(parent.id)) {
      seen.add(parent.id)
      parts.unshift(parent.name)
      parent = parent.parentId == null ? undefined : byId.get(parent.parentId)
    }
    return { id: folder.id, path: parts.join(' / ') }
  }).sort((a, b) => a.path.localeCompare(b.path, language))
  const matches = (path: string) => path.toLocaleLowerCase(language).includes(query.trim().toLocaleLowerCase(language))
  const root = t('start.rootFolder')
  const visibleFolders = folders.filter((folder) => matches(folder.path))
  const folderId = foldersByScope[scope]
  const selectedFolder = folders.find((folder) => folder.id === folderId)
  const destination = createTemplateDestination(scope, selectedFolder?.id, scopeLabel(scope))
  const invalid = validateTemplateDestination(destination, library.overview)
  const locationValid = !library.loading && !library.error && Boolean(library.overview) && !invalid &&
    (folderId === null || Boolean(selectedFolder))
  const trimmedName = fileName.trim()
  const validName = trimmedName.replace(/\.(msdx|lsdx|json)$/i, '').trim().length > 0 &&
    !/[\\/<>:"|?*\u0000-\u001f]/.test(trimmedName)

  const save = async (choice: TemplateSaveChoice) => {
    if (busy) return
    setError('')
    setBusy(true)
    try {
      await onCommit(choice)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('templateLibrary.save.failed'))
    } finally {
      setBusy(false)
    }
  }

  const cloudChoice: TemplateSaveChoice = overwrite
    ? { kind: 'update-cloud' }
    : { kind: 'new-cloud', destination, name: cloudTemplateName(trimmedName) }

  const selectFolder = (id: number | null) => {
    setFoldersByScope((current) => ({ ...current, [scope]: id }))
    setError('')
  }

  if (loginOpen) return null

  return (
    <Modal
      title={t('templateLibrary.save.title')}
      testId="template-save-dialog"
      width={680}
      trapFocus
      onClose={() => { if (!busy) onClose() }}
      footer={(
        <>
          <button type="button" className="template-dialog-button" disabled={busy} onClick={onClose}>
            {t('common.cancel')}
          </button>
          {!cloud ? (
            <button type="button" data-testid="template-save-local" className="template-dialog-button is-primary"
              disabled={busy} onClick={() => void save({ kind: 'local', choosePath: !localPath })}>
              {t(busy ? 'templateLibrary.save.saving' : localPath ? 'common.save' : 'templateLibrary.save.chooseLocal')}
            </button>
          ) : !member ? (
            <button type="button" className="template-dialog-button is-primary" onClick={onLogin}><LText text="登录" /></button>
          ) : (
            <button type="button" data-testid="template-save-cloud" className="template-dialog-button is-primary"
              disabled={busy || (!overwrite && (!locationValid || !validName))}
              onClick={() => void save(cloudChoice)}>
              {t(busy ? 'templateLibrary.save.saving' : overwrite ? 'templateLibrary.save.update' : 'common.save')}
            </button>
          )}
        </>
      )}
    >
      <div className="template-dialog" aria-busy={busy}>
        <div className="template-dialog-file" title={name}>
          <Icon><path d="M6 3h8l4 4v14H6z M14 3v5h4 M9 12h6 M9 16h6" /></Icon>
          <span>{name}</span>
        </div>
        <div className="template-save-sources" role="group" aria-label={t('templateLibrary.save.title')}>
          <button type="button" data-testid="template-save-source-local" aria-pressed={!cloud} disabled={busy}
            onClick={() => { setCloud(false); setError('') }}>
            <IOpen /><span>{t('templateLibrary.save.local')}</span>
          </button>
          {!localOnly && (
            <button type="button" data-testid="template-save-source-cloud" aria-pressed={cloud} disabled={busy}
              onClick={() => { setCloud(true); setError('') }}>
              <Icon><path d="M7 18a4.5 4.5 0 0 1-.5-9 5.5 5.5 0 0 1 10.5 1.5h.5a3.75 3.75 0 0 1 0 7.5H7z" /></Icon>
              <span>{t('templateLibrary.save.cloud')}</span>
            </button>
          )}
        </div>
        {!cloud ? (
          <div className="template-save-local">
            {localPath ? (
              <>
                <span className="template-save-path" title={localPath}>{localPath}</span>
                <button type="button" className="template-dialog-button" disabled={busy}
                  onClick={() => void save({ kind: 'local', choosePath: true })}>{t('templateLibrary.save.anotherLocal')}</button>
              </>
            ) : <span>{t('templateLibrary.save.localDetail')}</span>}
          </div>
        ) : !member ? (
          <p className="template-dialog-login">{t('templateLibrary.save.loginRequired')}</p>
        ) : (
          <>
            {canUpdate && (
              <div className="template-save-scopes" role="group" aria-label={t('templateLibrary.save.cloud')}>
                <button type="button" className="template-dialog-button" aria-pressed={overwrite} disabled={busy}
                  onClick={() => { setUpdateOriginal(true); setError('') }}>{t('templateLibrary.save.update')}</button>
                <button type="button" className="template-dialog-button" aria-pressed={!overwrite} disabled={busy}
                  onClick={() => { setUpdateOriginal(false); if (fileName === name) setFileName(copyName); setError('') }}>
                  {t('templateLibrary.save.copy')}
                </button>
              </div>
            )}
            {overwrite && origin ? (
              <div className="template-save-local">
                <span>{scopeLabel(origin.scope === 2 ? 2 : 1)} / {origin.name}</span>
                {/\.lsdx$/i.test(origin.name) && <span>{t('templateLibrary.save.replaceLegacy')}</span>}
              </div>
            ) : (
              <div className="template-save-browser">
                <div className="template-save-scopes" role="group" aria-label={t('templateLibrary.destination.library')}>
                  {([1, 2] as const).map((value) => (
                    <button key={value} type="button" data-testid={`template-save-scope-${value}`} className="template-dialog-button"
                      aria-pressed={scope === value} disabled={busy} onClick={() => { setScope(value); setQuery(''); setError('') }}>
                      {scopeLabel(value)}
                    </button>
                  ))}
                </div>
                <input type="search" aria-label={t('templateLibrary.save.searchFolders')} placeholder={t('templateLibrary.save.searchFolders')}
                  value={query} disabled={busy} onChange={(event) => setQuery(event.target.value)} />
                <div className="template-save-folder-list" role="group" aria-label={t('start.personalFolders')}>
                  {library.error ? (
                    <div className="template-save-list-state" role="alert">
                      <span>{library.error}</span>
                      <button type="button" aria-label={t('common.retry')} className="template-dialog-button" onClick={library.reload}><IRefresh /></button>
                    </div>
                  ) : !options.mallBaseUrl ? (
                    <p className="template-save-list-state">{t('templateLibrary.access.mallNotConfigured')}</p>
                  ) : library.loading || !library.overview ? (
                    <p className="template-save-list-state" role="status">{t('common.loading')}</p>
                  ) : invalid && invalid !== 'templateLibrary.destination.selectFolder' ? (
                    <p className="template-save-list-state">{t(invalid)}</p>
                  ) : (
                    <>
                      {scope === 1 && matches(root) && (
                        <button type="button" data-testid="template-save-folder-root" aria-pressed={folderId === null} disabled={busy} onClick={() => selectFolder(null)}>
                          <IOpen /><span>{root}</span>
                        </button>
                      )}
                      {visibleFolders.map((folder) => (
                        <button key={folder.id} type="button" data-testid={`template-save-folder-${folder.id}`} title={folder.path}
                          aria-pressed={folderId === folder.id} disabled={busy} onClick={() => selectFolder(folder.id)}>
                          <IOpen /><span>{folder.path}</span>
                        </button>
                      ))}
                      {!visibleFolders.length && (scope === 2 || !matches(root)) &&
                        <p className="template-save-list-state">{t(query.trim() ? 'templateLibrary.save.noMatches' : 'templateLibrary.save.noFolders')}</p>}
                    </>
                  )}
                </div>
                <div className="template-save-current" title={selectedFolder?.path}>
                  {selectedFolder || (scope === 1 && folderId === null)
                    ? `${scopeLabel(scope)} / ${selectedFolder?.path ?? root}`
                    : t('templateLibrary.save.selectFolder')}
                </div>
                <label className="template-save-name">
                  <span>{t('templateLibrary.save.filename')}</span>
                  <input value={fileName} disabled={busy} onChange={(event) => { setFileName(event.target.value); setError('') }}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' && !event.nativeEvent.isComposing && locationValid && validName) void save(cloudChoice)
                    }} />
                </label>
                {!validName && <span className="template-save-current">{t('templateLibrary.save.invalidName')}</span>}
              </div>
            )}
          </>
        )}
        {error && <p className="template-dialog-error" role="alert">{error}</p>}
      </div>
    </Modal>
  )
}

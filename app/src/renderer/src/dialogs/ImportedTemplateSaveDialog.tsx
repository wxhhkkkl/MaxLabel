import { useState } from 'react'
import Modal from './Modal'
import LText from '../features/i18n/LText'
import type { AppOptions } from './OptionsDialog'
import type { MallMember } from '../../../shared/ipcContract'
import { useI18n } from '../features/i18n/useI18n'
import { shareContext } from '../features/cloud/shareLibrary'
import TemplateLibraryDestinationPicker from '../features/cloud/TemplateLibraryDestinationPicker'
import { validateTemplateDestination, type TemplateLibraryDestination } from '../features/cloud/templateDestination'
import type { CloudOrigin } from '../features/workspace/useDocumentWorkspace'

interface Props {
  options: AppOptions
  member: MallMember | null
  docName: string
  content: string
  widthMm: number
  heightMm: number
  onLocalSave: () => void
  onCloudSaved: (origin: CloudOrigin) => void
  onCancel: () => void
  onLogin?: () => void
}

const button = (primary = false): React.CSSProperties => ({
  padding: '7px 16px', borderRadius: 8, cursor: 'pointer', fontSize: 13, fontFamily: 'inherit',
  border: primary ? '1px solid #2E6E93' : '1px solid #D5D4CD',
  background: primary ? '#2E6E93' : '#fff', color: primary ? '#fff' : '#1A1B1C'
})

/** 本机导入的 .lsdx 首次保存：选择保存到云模板库或另存为本机文件。 */
export default function ImportedTemplateSaveDialog({
  options, member, docName, content, widthMm, heightMm, onLocalSave, onCloudSaved, onCancel, onLogin
}: Props) {
  const { t } = useI18n()
  const [destination, setDestination] = useState<TemplateLibraryDestination | undefined>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const cloudSave = async () => {
    if (!member) {
      setError(t('templateLibrary.access.loginRequired'))
      return
    }
    if (!destination) {
      setError(t('templateLibrary.uploadPrompt.chooseDestination'))
      return
    }
    setBusy(true)
    setError('')
    try {
      const context = shareContext(options)
      const overview = await window.maxlabel.share.overview(context)
      const invalid = validateTemplateDestination(destination, overview.overview)
      if (invalid) {
        setError(t(invalid))
        return
      }
      const result = await window.maxlabel.share.content.create(context, {
        scope: destination.scope,
        folderId: destination.folderId ?? undefined,
        contentType: 1,
        name: docName,
        content,
        widthMm,
        heightMm
      })
      if (!result.ok || typeof result.id !== 'number') {
        setError(result.error || t('templateLibrary.importedSave.failed'))
        return
      }
      onCloudSaved({
        id: result.id,
        scope: destination.scope,
        folderId: destination.folderId,
        name: docName,
        context
      })
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title={t('templateLibrary.importedSave.title')} onClose={onCancel} width={600}>
      <div data-testid="imported-save-dialog" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ fontSize: 13, color: '#4B5563' }}>{t('templateLibrary.importedSave.message')}</div>
        {!member && (
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, color: '#B3261E' }}>
            {t('templateLibrary.importedSave.loginRequired')}
            {onLogin && <button type="button" style={button()} onClick={onLogin}><LText text="登录"/></button>}
          </div>
        )}
        {member && (
          <TemplateLibraryDestinationPicker options={options} member={member} value={destination} onChange={setDestination} disabled={busy} />
        )}
        {error && <div style={{ fontSize: 12, color: '#B3261E' }}>{error}</div>}
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
          <button type="button" data-testid="imported-save-cancel" style={button()} disabled={busy} onClick={onCancel}>
            {t('templateLibrary.importedSave.cancel')}
          </button>
          <button type="button" data-testid="imported-save-local" style={button()} disabled={busy} onClick={onLocalSave}>
            {t('templateLibrary.importedSave.local')}
          </button>
          <button type="button" data-testid="imported-save-cloud" style={button(true)} disabled={busy || !member} onClick={() => void cloudSave()}>
            {busy ? t('templateLibrary.importedSave.saving') : t('templateLibrary.importedSave.cloud')}
          </button>
        </div>
      </div>
    </Modal>
  )
}

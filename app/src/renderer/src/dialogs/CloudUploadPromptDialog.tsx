import { useState } from 'react'
import Modal from './Modal'
import { useI18n } from '../features/i18n/useI18n'
import LText from '../features/i18n/LText'
import type { AppOptions } from './OptionsDialog'
import type { MallMember } from '../../../shared/ipcContract'
import { shareContext } from '../features/cloud/shareLibrary'
import TemplateLibraryDestinationPicker from '../features/cloud/TemplateLibraryDestinationPicker'
import { validateTemplateDestination, type TemplateLibraryDestination } from '../features/cloud/templateDestination'

interface Props {
  options: AppOptions
  member: MallMember | null
  docName: string
  content: string
  widthMm: number
  heightMm: number
  onClose: () => void
  onDisablePrompt: () => void
  onUploaded?: (name: string) => void
  onLogin?: () => void
}

const button = (primary = false): React.CSSProperties => ({
  padding: '7px 16px', borderRadius: 8, cursor: 'pointer', fontSize: 13, fontFamily: 'inherit',
  border: primary ? '1px solid #2E6E93' : '1px solid #D5D4CD',
  background: primary ? '#2E6E93' : '#fff', color: primary ? '#fff' : '#1A1B1C'
})

export default function CloudUploadPromptDialog({
  options, member, docName, content, widthMm, heightMm, onClose, onDisablePrompt, onUploaded, onLogin
}: Props) {
  const { t } = useI18n()
  const [destination, setDestination] = useState<TemplateLibraryDestination | undefined>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const upload = async () => {
    if (!member || !destination) {
      setError(!member ? t('templateLibrary.access.loginRequired') : t('templateLibrary.uploadPrompt.chooseDestination'))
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
        folderId: destination.folderId ?? (destination.scope === 1 ? 0 : null),
        contentType: 1,
        name: docName,
        content,
        widthMm,
        heightMm
      })
      if (!result.ok) {
        setError(result.error || t('templateLibrary.uploadPrompt.failed'))
        return
      }
      onUploaded?.(docName)
      onClose()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title={t('templateLibrary.uploadPrompt.title')} onClose={onClose} width={560}>
      <div data-testid="cloud-upload-prompt" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ fontSize: 13, color: '#4B5563' }}>
          {t('templateLibrary.uploadPrompt.message', { name: docName })}
        </div>
        {!member ? (
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, color: '#B3261E' }}>
            {t('templateLibrary.uploadPrompt.login')}
            {onLogin && <button type="button" style={button()} onClick={onLogin}><LText text="登录"/></button>}
          </div>
        ) : (
          <TemplateLibraryDestinationPicker options={options} member={member} value={destination} onChange={setDestination} disabled={busy} />
        )}
        {error && <div style={{ fontSize: 12, color: '#B3261E' }}>{error}</div>}
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
          <button type="button" data-testid="cloud-upload-not-now" style={button()} disabled={busy} onClick={onClose}>{t('templateLibrary.uploadPrompt.notNow')}</button>
          <button type="button" data-testid="cloud-upload-disable" style={button()} disabled={busy} onClick={() => { onDisablePrompt(); onClose() }}>{t('templateLibrary.uploadPrompt.disable')}</button>
          <button type="button" data-testid="cloud-upload-confirm" style={button(true)} disabled={busy || !member} onClick={() => void upload()}>
            {busy ? t('templateLibrary.uploadPrompt.uploading') : t('templateLibrary.uploadPrompt.upload')}
          </button>
        </div>
      </div>
    </Modal>
  )
}

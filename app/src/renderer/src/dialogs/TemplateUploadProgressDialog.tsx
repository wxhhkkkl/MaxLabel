import Modal from './Modal'
import { useI18n } from '../features/i18n/useI18n'
import type { BatchTemplateUploadItem, BatchTemplateUploadResult } from '../features/cloud/templateUploadBatch'

interface Props {
  items: readonly BatchTemplateUploadItem[]
  result: BatchTemplateUploadResult | null
  onClose: () => void
  onCancel?: () => void
}

const statusText: Record<BatchTemplateUploadItem['status'], string> = {
  pending: 'templateLibrary.progress.pending',
  converting: 'templateLibrary.progress.converting',
  uploading: 'templateLibrary.progress.uploading',
  success: 'templateLibrary.progress.success',
  failed: 'templateLibrary.progress.failed',
  skipped: 'templateLibrary.progress.skipped'
}

const statusColor: Record<BatchTemplateUploadItem['status'], string> = {
  pending: '#6B7280',
  converting: '#2E6E93',
  uploading: '#2E6E93',
  success: '#2F6B3D',
  failed: '#B3261E',
  skipped: '#7A5200'
}

export default function TemplateUploadProgressDialog({ items, result, onClose, onCancel }: Props) {
  const { t } = useI18n()
  const close = () => { if (result) onClose(); else onCancel?.() }
  return (
    <Modal title={t('templateLibrary.progress.title')} onClose={close} width={640}>
      <div data-testid="template-upload-progress" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {result && (
          <div style={{ fontSize: 13, color: '#4B5563' }}>
            {t('templateLibrary.progress.summary', { success: result.successCount, failure: result.failureCount, skipped: result.skippedCount })}
            {result.canceled ? ` · ${t('templateLibrary.progress.canceled')}` : ''}
          </div>
        )}
        <div style={{ maxHeight: 360, overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
          {items.map((item) => (
            <div key={item.key} style={{ border: '1px solid #E4E3DD', borderRadius: 8, padding: '7px 10px', background: '#fff' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, fontSize: 13 }}>
                <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.targetName}</span>
                <span style={{ color: statusColor[item.status], whiteSpace: 'nowrap' }}>{t(statusText[item.status])}</span>
              </div>
              {item.error && <div style={{ fontSize: 11.5, color: '#B3261E', marginTop: 3 }}>{item.error}</div>}
              {item.warnings.length > 0 && <div style={{ fontSize: 11.5, color: '#7A5200', marginTop: 3 }}>{item.warnings.join('；')}</div>}
            </div>
          ))}
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          {!result && onCancel && <button type="button" data-testid="template-upload-progress-cancel" onClick={onCancel} style={{ padding: '6px 14px', borderRadius: 6, border: '1px solid #D5D4CD', background: '#fff', cursor: 'pointer' }}>{t('templateLibrary.progress.cancel')}</button>}
          <button type="button" data-testid="template-upload-progress-close" disabled={!result} onClick={onClose} style={{ padding: '6px 14px', borderRadius: 6, border: '1px solid #D5D4CD', background: '#fff', cursor: 'pointer' }}>{t('templateLibrary.progress.close')}</button>
        </div>
      </div>
    </Modal>
  )
}

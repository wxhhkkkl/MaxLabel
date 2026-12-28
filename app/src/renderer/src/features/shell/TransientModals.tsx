import { useState } from 'react'
import { useI18n } from '../i18n/useI18n'
import { parseSerialKeyboardInitial } from '../../../../shared/domain/datasource'

export function PreviewModal({ url, label, onClose }: { url: string; label: string; onClose: () => void }) {
  const { t } = useI18n()
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100 }}>
      <div style={{ background: '#fff', padding: 20, borderRadius: 12, maxWidth: '92vw', maxHeight: '92vh', overflow: 'auto', boxShadow: '0 8px 40px rgba(0,0,0,0.3)' }} onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
          <div style={{ fontSize: 14, fontWeight: 600 }}>{t('transient.previewTitle', { label })}</div>
          <button type="button" onClick={onClose} style={{ padding: '6px 14px', borderRadius: 8, border: '1px solid #D5D4CD', background: '#fff', cursor: 'pointer', fontSize: 13 }}>
            {t('common.close')}
          </button>
        </div>
        <img src={url} alt={t('transient.labelPreview')} style={{ display: 'block', maxWidth: '100%', maxHeight: '78vh', border: '1px solid #E4E3DD' }} />
      </div>
    </div>
  )
}

/** 企业版点击「购买/续费」的提示：续费由管理员办理，不进入个人购买页。 */
export function EnterpriseRenewNotice({ onClose }: { onClose: () => void }) {
  const { t } = useI18n()
  return (
    <div
      data-testid="enterprise-renew-notice"
      role="dialog"
      aria-modal="true"
      style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 120 }}
    >
      <div style={{ background: '#fff', padding: 20, borderRadius: 12, width: 380, maxWidth: '92vw', boxShadow: '0 8px 40px rgba(0,0,0,0.3)' }} onClick={(event) => event.stopPropagation()}>
        <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 12 }}>{t('start.renewEnterpriseTitle')}</div>
        <p style={{ margin: '0 0 18px', fontSize: 13, lineHeight: 1.7, color: '#333' }}>{t('start.renewEnterpriseMessage')}</p>
        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <button type="button" data-testid="enterprise-renew-ok" onClick={onClose} style={{ padding: '7px 18px', borderRadius: 4, border: '1px solid #1479D1', background: '#fff', cursor: 'pointer', fontSize: 13, fontWeight: 600 }}>{t('common.okKey')}</button>
        </div>
      </div>
    </div>
  )
}

/** 打印前提醒：有对象超出标签范围时，超出部分不会输出。 */
export function PrintOutOfBoundsNotice({ count, onCancel, onContinue }: {
  count: number
  onCancel: () => void
  onContinue: (neverRemind: boolean) => void
}) {
  const { t } = useI18n()
  const [neverRemind, setNeverRemind] = useState(false)
  return (
    <div
      data-testid="print-out-of-bounds-notice"
      role="dialog"
      aria-modal="true"
      style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 120 }}
    >
      <div style={{ background: '#fff', padding: 20, borderRadius: 12, width: 420, maxWidth: '92vw', boxShadow: '0 8px 40px rgba(0,0,0,0.3)' }} onClick={(event) => event.stopPropagation()}>
        <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 12 }}>{t('print.outOfBoundsTitle')}</div>
        <p style={{ margin: '0 0 18px', fontSize: 13, lineHeight: 1.7, color: '#333' }}>{t('print.outOfBoundsMessage', { count })}</p>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 16, fontSize: 13, color: '#333', cursor: 'pointer' }}>
          <input data-testid="print-out-of-bounds-never" type="checkbox" checked={neverRemind} onChange={(event) => setNeverRemind(event.target.checked)} style={{ width: 16, height: 16, margin: 0, cursor: 'pointer' }} />
          <span>{t('print.outOfBoundsDoNotRemind')}</span>
        </label>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" data-testid="print-out-of-bounds-cancel" onClick={onCancel} style={{ padding: '7px 16px', borderRadius: 5, border: '1px solid #D5D4CD', background: '#fff', cursor: 'pointer', fontSize: 13, fontFamily: 'inherit' }}>
            {t('common.cancel')}
          </button>
          <button type="button" data-testid="print-out-of-bounds-continue" onClick={() => onContinue(neverRemind)} style={{ padding: '7px 16px', borderRadius: 5, border: '1px solid #2E6E93', background: '#2E6E93', color: '#fff', cursor: 'pointer', fontSize: 13, fontWeight: 600, fontFamily: 'inherit' }}>
            {t('print.outOfBoundsContinue')}
          </button>
        </div>
      </div>
    </div>
  )
}

export function KeyboardInputModal({ labels, placeholders, serialCharsets, initial, onClose, onSubmit, onHelp, isTest }: { labels: string[]; placeholders?: Record<string, string>; serialCharsets?: Record<string, string>; initial: Record<string, string>; onClose: () => void; onSubmit: (vals: Record<string, string>) => void; onHelp: () => void; isTest: boolean }) {
  const { t } = useI18n()
  const [vals, setVals] = useState<Record<string, string>>(() => {
    const result: Record<string, string> = {}
    for (const label of labels) result[label] = initial[label] ?? ''
    return result
  })
  const errors: Record<string, string> = {}
  for (const label of labels) {
    const charset = serialCharsets?.[label]
    const value = vals[label] ?? ''
    if (!charset || !value.trim()) continue
    const parsed = parseSerialKeyboardInitial({ charset }, value)
    if (!parsed.ok && parsed.error) errors[label] = parsed.error
  }
  const submit = () => { if (Object.keys(errors).length) return; onSubmit(vals) }
  return (
    <div data-testid="keyboard-input-modal" role="dialog" aria-modal="true" style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 110 }}>
      <div style={{ background: '#fff', padding: 20, borderRadius: 12, width: 380, maxWidth: '92vw', boxShadow: '0 8px 40px rgba(0,0,0,0.3)' }} onClick={(e) => e.stopPropagation()}>
        <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 12 }}>{t('transient.promptTitle')}</div>
        <form onSubmit={(event) => { event.preventDefault(); submit() }}>
          <fieldset style={{ border: '1px solid #D8D6CF', padding: '12px 14px', margin: 0 }}>
            <legend>{t('transient.inputData')}</legend>
            {labels.map((label, index) => (
              <div key={label} style={{ display: 'grid', gridTemplateColumns: '70px 1fr', alignItems: 'center', gap: 8, marginBottom: index === labels.length - 1 ? 0 : 10 }}>
                <label htmlFor={`keyboard-input-${label}`}>{label}:</label>
                <div data-testid={`keyboard-input-box-${label}`} style={{ width: '100%', border: errors[label] ? '1px solid #C0392B' : '1px solid #B9B9B9', borderRadius: 2, background: '#fff', padding: '0 8px', boxSizing: 'border-box' }}>
                  <input id={`keyboard-input-${label}`} data-testid={`keyboard-input-${label}`} value={vals[label] ?? ''} placeholder={placeholders?.[label]} aria-invalid={errors[label] ? 'true' : undefined} title={errors[label]} onChange={(e) => setVals((current) => ({ ...current, [label]: e.target.value }))} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); submit() } }} style={{ width: '100%', padding: '7px 0', border: 'none', outline: 'none', background: 'transparent', fontSize: 13, boxSizing: 'border-box' }} autoFocus={index === 0} />
                  {errors[label] && <div data-testid={`keyboard-input-error-${label}`} style={{ color: '#C0392B', fontSize: 11, lineHeight: 1.4, padding: '0 0 5px' }}>{errors[label]}</div>}
                </div>
              </div>
            ))}
          </fieldset>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>
            <button type="submit" data-testid="keyboard-input-submit" style={{ padding: '8px 16px', borderRadius: 3, border: '1px solid #1479D1', background: '#fff', cursor: 'pointer', fontSize: 13, fontWeight: 600 }}>{t('common.okKey')}</button>
            <button type="button" data-testid="keyboard-input-cancel" onClick={onClose} style={{ padding: '8px 16px', borderRadius: 3, border: '1px solid #BDBBB4', background: '#F7F7F5', cursor: 'pointer', fontSize: 13 }}>{t('common.cancelKey')}</button>
            <button type="button" data-testid="keyboard-input-help" onClick={onHelp} style={{ padding: '8px 16px', borderRadius: 3, border: '1px solid #BDBBB4', background: '#F7F7F5', cursor: 'pointer', fontSize: 13 }}>{t('common.helpKey')}</button>
          </div>
        </form>
        {isTest && <div style={{ marginTop: 10, fontSize: 11, color: '#6B7280' }}>{t('transient.testNote')}</div>}
      </div>
    </div>
  )
}

import { useEffect, useRef, useState } from 'react'
import type { LabelDoc } from '../../../shared/domain'
import type { MallContext } from '../../../shared/ipcContract'
import { normalizeDocument, redactDocumentSecrets } from '../../../shared/domain'
import { toMsdx } from '../io/msdx'
import { renderLabelDataUrl } from '../print/renderLabel'
import { localizePropertyLabel } from '../../../shared/i18n/property.en-US'
import { useI18n } from '../features/i18n/useI18n'

/**
 * 文件 → 分享：生成由 maxLabelMall 托管的公开分享页地址。
 * 分享页包含模板示意图、MaxLabel 软件下载地址和 .msdx 模板下载地址。
 */
export default function ShareTemplateDialog({ doc, context, onClose }: {
  doc: LabelDoc
  context: MallContext
  onClose: () => void
}) {
  const { language } = useI18n()
  const L = (text: string) => localizePropertyLabel(text, language)
  const [busy, setBusy] = useState(true)
  const [url, setUrl] = useState('')
  const [preview, setPreview] = useState('')
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  const [expiryDays, setExpiryDays] = useState(7)
  const seqRef = useRef(0)

  const generate = async (days = expiryDays) => {
    const seq = ++seqRef.current
    setBusy(true)
    setError('')
    setCopied(false)
    try {
      let previewImage = ''
      try {
        previewImage = await renderLabelDataUrl(doc, { dpi: 120 })
      } catch { /* 示意图失败不阻止生成分享链接 */ }
      if (seq !== seqRef.current) return
      setPreview(previewImage)
      const safeDoc = redactDocumentSecrets(normalizeDocument(doc))
      const result = await window.maxlabel.mall.templates.createShare(context, {
        title: doc.name || '未命名模板',
        content: toMsdx(safeDoc),
        expiresInDays: days,
        ...(previewImage ? { previewImage } : {}),
        widthMm: doc.widthMm,
        heightMm: doc.heightMm
      })
      if (seq !== seqRef.current) return
      if (!result.ok || !result.url) throw new Error(result.error || L('生成分享地址失败'))
      setUrl(result.url)
    } catch (err) {
      if (seq === seqRef.current) setError(err instanceof Error ? err.message : String(err))
    } finally {
      if (seq === seqRef.current) setBusy(false)
    }
  }

  useEffect(() => { void generate(); return () => { seqRef.current++ } }, [])

  const copy = async () => {
    if (!url) return
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
    } catch { setError(L('复制失败，请手动选择地址复制')) }
  }

  return (
    <div data-testid="share-template-dialog" role="dialog" aria-modal="true" style={{ position: 'fixed', inset: 0, zIndex: 500, background: 'rgba(0,0,0,0.24)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 14 }}>
      <div style={{ width: 'min(560px, 94vw)', maxHeight: '88vh', overflow: 'auto', background: '#F7F7F7', border: '1px solid #D5D4CD', borderRadius: 10, boxShadow: '0 10px 36px rgba(0,0,0,0.24)', color: '#1A1B1C' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 16px', borderBottom: '1px solid #D8D6CF' }}>
          <span style={{ fontSize: 15, fontWeight: 600 }}>{L('分享模板')}</span>
          <button type="button" data-testid="share-template-close" onClick={onClose} style={{ border: 'none', background: 'none', fontSize: 18, cursor: 'pointer', color: '#6B7280' }}>×</button>
        </div>
        <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ border: '1px solid #E1E0DB', borderRadius: 8, background: '#fff', minHeight: 150, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 10 }}>
            {preview ? <img data-testid="share-template-preview" src={preview} alt={L('模板示意图')} style={{ maxWidth: '100%', maxHeight: 240, objectFit: 'contain' }} /> : <span style={{ color: '#9CA3AF', fontSize: 12 }}>{busy ? L('正在生成示意图…') : L('暂无示意图')}</span>}
          </div>
          <label style={{ fontSize: 12.5, display: 'flex', alignItems: 'center', gap: 8 }}>{L('有效期')}
            <select
              data-testid="share-template-expiry"
              value={String(expiryDays)}
              onChange={(e) => { const days = Number(e.target.value); setExpiryDays(days); void generate(days) }}
              style={{ padding: '6px 10px', border: '1px solid #C8C6BF', borderRadius: 6, fontSize: 13, background: '#fff' }}
            >
              <option value="1">{L('1天')}</option>
              <option value="7">{L('1周')}</option>
              <option value="30">{L('1个月')}</option>
            </select>
          </label>
          {error && <div data-testid="share-template-error" role="alert" style={{ color: '#C0392B', fontSize: 12.5 }}>{error}</div>}
          {url ? (
            <>
              <label style={{ fontSize: 12.5 }}>{L('分享地址')}
                <input data-testid="share-template-url" readOnly value={url} onFocus={(e) => e.currentTarget.select()} style={{ width: '100%', marginTop: 6, padding: '8px 10px', border: '1px solid #C8C6BF', borderRadius: 6, fontSize: 13, boxSizing: 'border-box' }} />
              </label>
              <div style={{ fontSize: 12, color: '#6B7280' }}>{L('分享页包含模板示意图、MaxLabel 软件下载地址和模板下载地址。')}</div>
            </>
          ) : busy && <div style={{ fontSize: 13, color: '#6B7280' }}>{L('正在生成分享地址…')}</div>}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            {error && <button type="button" data-testid="share-template-retry" onClick={() => void generate()} style={{ padding: '7px 14px', borderRadius: 6, border: '1px solid #C8C6BF', background: '#fff', cursor: 'pointer' }}>{L('重试')}</button>}
            <button type="button" data-testid="share-template-copy" onClick={() => void copy()} disabled={!url} style={{ padding: '7px 16px', borderRadius: 6, border: '1px solid #2E6E93', background: '#2E6E93', color: '#fff', cursor: url ? 'pointer' : 'not-allowed', opacity: url ? 1 : 0.5 }}>{copied ? L('已复制') : L('复制地址')}</button>
            <button type="button" data-testid="share-template-ok" onClick={onClose} style={{ padding: '7px 14px', borderRadius: 6, border: '1px solid #C8C6BF', background: '#fff', cursor: 'pointer' }}>{L('关闭')}</button>
          </div>
        </div>
      </div>
    </div>
  )
}

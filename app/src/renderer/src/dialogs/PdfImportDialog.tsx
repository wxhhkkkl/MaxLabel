import { useEffect, useState } from 'react'
import LText from '../features/i18n/LText'
import { loadPdfDocument, renderPdfPage, type LoadedPdfDocument, type RenderedPdfPage } from '../io/pdfImport'

interface Props {
  fileName: string
  data: Uint8Array
  labelWidthMm: number
  labelHeightMm: number
  printerDpi: number
  onCancel: () => void
  onImport: (result: { pageNumber: number; rendered: RenderedPdfPage }) => void
}

const buttonStyle = { padding: '8px 18px', borderRadius: 6, border: '1px solid #C8C6BF', background: '#fff', fontSize: 13, cursor: 'pointer', fontFamily: 'inherit' } as const

export default function PdfImportDialog({ fileName, data, labelWidthMm, labelHeightMm, printerDpi, onCancel, onImport }: Props) {
  const [doc, setDoc] = useState<LoadedPdfDocument | null>(null)
  const [pageNumber, setPageNumber] = useState(1)
  const [preview, setPreview] = useState('')
  const [pageSize, setPageSize] = useState<{ widthMm: number; heightMm: number } | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let canceled = false
    let opened: LoadedPdfDocument | null = null
    setDoc(null)
    setError('')
    setPageNumber(1)
    void loadPdfDocument(data).then((next) => {
      if (canceled) {
        void next.destroy()
        return
      }
      opened = next
      setDoc(next)
    }).catch((reason) => {
      if (!canceled) setError(reason instanceof Error ? reason.message : String(reason))
    })
    return () => {
      canceled = true
      if (opened) void opened.destroy()
    }
  }, [data])

  useEffect(() => {
    if (!doc) return
    let canceled = false
    setPreview('')
    setError('')
    void renderPdfPage(doc.doc, pageNumber, 96).then((rendered) => {
      if (canceled) return
      setPreview(rendered.dataUrl)
      setPageSize({ widthMm: rendered.widthMm, heightMm: rendered.heightMm })
    }).catch((reason) => {
      if (!canceled) setError(reason instanceof Error ? reason.message : String(reason))
    })
    return () => { canceled = true }
  }, [doc, pageNumber])

  const confirm = async () => {
    if (!doc || busy) return
    setBusy(true)
    setError('')
    try {
      const rendered = await renderPdfPage(doc.doc, pageNumber, Math.max(72, Math.min(1200, printerDpi || 300)))
      onImport({ pageNumber, rendered })
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
      setBusy(false)
    }
  }

  return (
    <div
      data-testid="pdf-import-dialog"
      style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.25)', zIndex: 2100, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
      onMouseDown={(event) => { if (event.target === event.currentTarget) onCancel() }}
    >
      <div style={{ width: 520, maxWidth: '94vw', maxHeight: '90vh', background: '#fff', borderRadius: 10, boxShadow: '0 10px 36px rgba(0,0,0,0.22)', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        <div style={{ padding: '12px 16px', borderBottom: '1px solid #ECEBE6', fontSize: 14, fontWeight: 600, color: '#1A1B1C' }}>
          导入 PDF
        </div>
        <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 12, minHeight: 0, overflow: 'auto' }}>
          <div style={{ fontSize: 12.5, color: '#4B5563', wordBreak: 'break-all' }}>{fileName}</div>
          {doc && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
              <span><LText text="选择页码"/></span>
              <select
                data-testid="pdf-page-select"
                value={String(pageNumber)}
                onChange={(event) => setPageNumber(Number(event.target.value) || 1)}
                style={{ padding: '6px 8px', border: '1px solid #D5D4CD', borderRadius: 6, fontSize: 13, background: '#fff' }}
              >
                {Array.from({ length: doc.doc.numPages }, (_, index) => (
                  <option key={index + 1} value={String(index + 1)}>
                    第 {index + 1} 页 / 共 {doc.doc.numPages} 页
                  </option>
                ))}
              </select>
              {pageSize && (
                <span data-testid="pdf-page-size" style={{ color: '#6B7280' }}>
                  {pageSize.widthMm.toFixed(1)} × {pageSize.heightMm.toFixed(1)} mm
                </span>
              )}
            </div>
          )}
          <div style={{ border: '1px solid #E4E3DD', background: '#F7F7F4', minHeight: 220, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 8 }}>
            {preview
              ? <img data-testid="pdf-page-preview" src={preview} alt="" style={{ maxWidth: '100%', maxHeight: 340, objectFit: 'contain', background: '#fff' }} />
              : <span style={{ color: '#8A8F98', fontSize: 13 }}>{error || '正在读取 PDF…'}</span>}
          </div>
          {error && preview && <div style={{ color: '#B3261E', fontSize: 12.5 }}>{error}</div>}
          <div style={{ fontSize: 12, color: '#6B7280' }}>
            导入后会等比缩放到当前标签 {labelWidthMm.toFixed(1)} × {labelHeightMm.toFixed(1)} mm 内，可在画布上继续缩放、移动和打印。
          </div>
        </div>
        <div style={{ padding: '10px 16px 14px', display: 'flex', justifyContent: 'flex-end', gap: 10, borderTop: '1px solid #ECEBE6' }}>
          <button type="button" onClick={onCancel} style={buttonStyle}><LText text="取消"/></button>
          <button
            type="button"
            data-testid="pdf-import-confirm"
            disabled={!doc || busy || !preview}
            onClick={() => void confirm()}
            style={{ ...buttonStyle, border: '1px solid #2E6E93', background: '#2E6E93', color: '#fff', opacity: !doc || busy || !preview ? 0.55 : 1 }}
          >
            {busy ? '导入中…' : '导入'}
          </button>
        </div>
      </div>
    </div>
  )
}

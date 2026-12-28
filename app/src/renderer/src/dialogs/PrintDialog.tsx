import { useState } from 'react'
import { useI18n } from '../features/i18n/useI18n'
import PrintAdvancedDialog from './PrintAdvancedDialog'
import { nextStartLabel } from './printStartLabel'
import { useDialogDrag } from '../features/shell/useDialogDrag'
import { parseRecordSelection, type PrintRecordRange } from '../../../shared/print/recordSelection'

import type { PrintAdvancedSettings } from '../../../shared/domain/printSettings'
import type { PageLayout } from '../../../shared/print/layout'

export type PrintAdvancedOptions = PrintAdvancedSettings

type Props = {
  title: string
  printerLabel: string
  printerPosition: string
  /** Command/file output cannot select a physical sheet start slot. */
  commandOutput: boolean
  count: number
  setCount: (value: number) => void
  copies: number
  setCopies: (value: number) => void
  /** 接入数据集时的总记录数；未接入为 undefined，不显示汇总行。 */
  recordTotal?: number
  /** 打印范围：全部记录，或按所选记录（如 1,2,5-10,30）。 */
  printRange: PrintRecordRange
  setPrintRange: (value: PrintRecordRange) => void
  selectedRecords: string
  setSelectedRecords: (value: string) => void
  startRecord: number
  setStartRecord: (value: number) => void
  startLabel: number
  setStartLabel: (value: number) => void
  /**
   * 平张拼版布局：起始标签的示意图按标签格式设置里的行列/起始角/打印顺序排版。
   * 只有平张（mediaType === 1）才显示「选取起始标签」。
   */
  labelLayout?: Pick<PageLayout, 'rows' | 'cols' | 'mediaType' | 'printOrder' | 'startPos'>
  /** 当前打印数据集的可选字段（列名），供「拷贝数量从数据库字段引入」下拉使用。 */
  datasetFields: string[]
  advanced: PrintAdvancedOptions
  setAdvanced: (patch: Partial<PrintAdvancedOptions>) => void
  onPrinterProperties: () => void
  onPreview: (recordIndices?: number[]) => void
  onTestPrint: () => void
  onHelp: () => void
  onClose: () => void
  onPrint: (count?: number, recordIndices?: number[]) => void
}

function CheckOption({ testId, checked, disabled = false, onChange, children }: { testId?: string; checked: boolean; disabled?: boolean; onChange: (value: boolean) => void; children: React.ReactNode }) {
  return (
    <label style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 30, fontSize: 13, color: disabled ? '#9CA3AF' : '#1A1B1C', cursor: disabled ? 'default' : 'pointer' }}>
      <input data-testid={testId} type="checkbox" checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} style={{ width: 16, height: 16, margin: 0 }} />
      <span>{children}</span>
    </label>
  )
}

const sectionStyle: React.CSSProperties = { border: '1px solid #D8D6CF', padding: '10px 14px 14px' }
const legendStyle: React.CSSProperties = { marginTop: -22, marginBottom: 12, width: 'fit-content', padding: '0 6px', background: '#F7F7F7', color: '#6B7280', fontSize: 13 }
const inputStyle: React.CSSProperties = { width: 76, padding: '6px 8px', border: '1px solid #C8C6BF', fontSize: 13, boxSizing: 'border-box' }

export default function PrintDialog(props: Props) {
  const drag = useDialogDrag()
  const { t } = useI18n()
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const setNumber = (value: string, fallback: number, setter: (next: number) => void) => {
    const parsed = Number.parseInt(value, 10)
    setter(Number.isFinite(parsed) ? Math.min(99999, Math.max(1, parsed)) : fallback)
  }
  const rows = Math.max(1, props.labelLayout?.rows ?? 1)
  const cols = Math.max(1, props.labelLayout?.cols ?? 1)
  /** 起始标签只属于平张纸（卷筒/条幅是连续走纸，不存在“第 N 个拼版位置”）。 */
  const flatSheet = props.labelLayout?.mediaType === 1
  const startPos = props.labelLayout?.startPos ?? 'tl'
  const printOrder = props.labelLayout?.printOrder ?? 'row'
  const hasDatabase = props.recordTotal !== undefined
  const selectedMode = hasDatabase && props.printRange === 'selected'
  const parsedSelection = selectedMode ? parseRecordSelection(props.selectedRecords, props.recordTotal ?? 0) : { indices: [] as number[] }
  const selectionError = selectedMode ? parsedSelection.error : undefined
  const selectionErrorText = selectionError === 'empty'
    ? t('print.dialog.selectionEmpty')
    : selectionError === 'invalid'
      ? t('print.dialog.selectionInvalid')
      : selectionError === 'out-of-range'
        ? t('print.dialog.selectionOutOfRange', { max: props.recordTotal ?? 0 })
        : ''
  const canPrint = !selectedMode || (!selectionError && parsedSelection.indices.length > 0)

  return (
    <>
      <div data-testid="print-dialog" role="dialog" aria-modal="true" style={{ position: 'fixed', inset: 0, zIndex: 500, background: 'rgba(0,0,0,0.24)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 14, boxSizing: 'border-box' }}>
        <div ref={drag.panelRef} data-testid="print-dialog-panel" style={{ width: 'min(880px, 94vw)', maxHeight: '88vh', background: '#F7F7F7', border: '1px solid #D5D4CD', boxShadow: '0 10px 36px rgba(0,0,0,0.24)', display: 'flex', flexDirection: 'column', color: '#1A1B1C', overflow: 'hidden', ...drag.panelStyle }} onClick={(event) => event.stopPropagation()}>
          <div
            data-testid="print-dialog-titlebar"
            {...drag.titleBarProps}
            style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 14px', borderBottom: '1px solid #D8D6CF', fontSize: 15, color: '#6B7280', ...drag.titleBarStyle }}
          >
            <span>{t('print.dialog.title')}</span>
            <button type="button" aria-label={t('print.dialog.close')} onClick={props.onClose} style={{ border: 'none', background: 'transparent', color: '#7B7E85', fontSize: 22, lineHeight: 1, cursor: 'pointer' }}>×</button>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: flatSheet ? 'minmax(0, 1fr) 270px' : 'minmax(0, 1fr)', gap: 14, padding: 14, overflow: 'auto', flex: 1, minHeight: 0 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <section data-testid="print-dialog-group-printer" style={sectionStyle}>
                <div style={legendStyle}>{t('print.dialog.printer')}</div>
                <div style={{ display: 'grid', gridTemplateColumns: '72px minmax(0, 1fr) 150px', rowGap: 12, alignItems: 'center', fontSize: 13 }}>
                  <span>{t('print.dialog.name')}</span><span data-testid="print-dialog-printer" style={{ fontWeight: 600 }}>{props.printerLabel}</span><span />
                  <span>{t('print.dialog.position')}</span><span data-testid="print-dialog-printer-position" style={{ color: '#4B5563' }}>{props.printerPosition}</span>
                  <button type="button" data-testid="print-dialog-printer-properties" onClick={props.onPrinterProperties} style={{ padding: '8px 10px', border: '1px solid #C8C6BF', background: '#fff', borderRadius: 5, fontSize: 13, cursor: 'pointer' }}>{t('print.dialog.properties')}</button>
                </div>
              </section>

              <section data-testid="print-dialog-group-range" style={sectionStyle}>
                <div style={legendStyle}>{t('print.dialog.range')}</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 18, alignItems: 'center', fontSize: 13 }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    {t('print.dialog.count')}
                    <input data-testid="print-dialog-count" type="number" min={1} max={99999} value={props.count} disabled={props.advanced.currentOnly || selectedMode} onChange={(event) => setNumber(event.target.value, props.count, props.setCount)} style={inputStyle} />
                  </label>
                  {hasDatabase && (
                    <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <select
                        data-testid="print-dialog-range"
                        aria-label={t('print.dialog.range')}
                        value={props.printRange}
                        onChange={(event) => {
                          const next = event.target.value as PrintRecordRange
                          props.setPrintRange(next)
                          if (next === 'selected' && props.advanced.currentOnly) props.setAdvanced({ currentOnly: false })
                        }}
                        style={{ ...inputStyle, width: 104 }}
                      >
                        <option value="all">{t('print.dialog.rangeAll')}</option>
                        <option value="selected">{t('print.dialog.rangeSelected')}</option>
                      </select>
                    </label>
                  )}
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    {t('print.dialog.copies')}
                    <input data-testid="print-dialog-copies" type="number" min={1} max={99999} value={props.copies} onChange={(event) => setNumber(event.target.value, props.copies, props.setCopies)} style={inputStyle} />
                  </label>
                </div>
                {props.recordTotal !== undefined && (
                  <div data-testid="print-dialog-record-total" style={{ marginTop: 10, fontSize: 13 }}>
                    {t('print.dialog.recordTotal', { count: props.recordTotal })}
                  </div>
                )}
                {selectedMode ? (
                  <>
                    <div style={{ marginTop: 10, display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
                      <span style={{ whiteSpace: 'nowrap' }}>{t('print.dialog.selectedRecords')}:</span>
                      <input
                        data-testid="print-dialog-selected-records"
                        aria-label={t('print.dialog.selectedRecords')}
                        value={props.selectedRecords}
                        onChange={(event) => props.setSelectedRecords(event.target.value)}
                        placeholder={t('print.dialog.selectedRecordsHint')}
                        style={{ flex: 1, minWidth: 0, padding: '6px 8px', border: '1px solid #C8C6BF', fontSize: 13, boxSizing: 'border-box' }}
                      />
                      <span style={{ color: '#6B7280', fontSize: 12, whiteSpace: 'nowrap' }}>{t('print.dialog.selectedRecordsHint')}</span>
                    </div>
                    {selectionErrorText && <div data-testid="print-dialog-selection-error" style={{ marginTop: 6, fontSize: 12, color: '#C0392B' }}>{selectionErrorText}</div>}
                  </>
                ) : (
                  <div style={{ marginTop: 10, display: 'flex', flexWrap: 'wrap', gap: 18, alignItems: 'center', fontSize: 13 }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      {t('print.dialog.startRecord')}
                      <input data-testid="print-dialog-start-record" aria-label={t('print.dialog.startRecord')} type="number" min={1} max={99999} value={props.startRecord} onChange={(event) => setNumber(event.target.value, props.startRecord, props.setStartRecord)} style={inputStyle} />
                    </label>
                  </div>
                )}
                <div style={{ marginTop: 10 }}>
                  <CheckOption testId="print-option-current-only" checked={props.advanced.currentOnly} disabled={selectedMode} onChange={(value) => props.setAdvanced({ currentOnly: value })}>{t('print.dialog.currentOnly')}</CheckOption>
                </div>
              </section>

              <section data-testid="print-dialog-group-settings" style={sectionStyle}>
                <div style={legendStyle}>{t('print.dialog.settings')}</div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', columnGap: 20, rowGap: 4 }}>
                  <CheckOption testId="print-option-update-vars" checked={props.advanced.updateSerial} onChange={(value) => props.setAdvanced({ updateSerial: value })}>{t('print.dialog.updateVars')}</CheckOption>
                  <CheckOption testId="print-option-rotate180" checked={props.advanced.rotate180} onChange={(value) => props.setAdvanced({ rotate180: value })}>{t('print.dialog.rotate180')}</CheckOption>
                  <CheckOption testId="print-option-border" checked={props.advanced.printBorder} onChange={(value) => props.setAdvanced({ printBorder: value })}>{t('print.dialog.border')}</CheckOption>
                  <button type="button" data-testid="print-dialog-advanced" onClick={() => setAdvancedOpen(true)} style={{ justifySelf: 'end', minWidth: 150, padding: '8px 16px', border: '1px solid #C8C6BF', background: '#fff', borderRadius: 5, fontSize: 13, cursor: 'pointer' }}>{t('print.dialog.advanced')}</button>
                </div>
              </section>
            </div>

            {flatSheet && (
              <aside data-testid="print-dialog-start-labels" data-command-output={props.commandOutput ? 'true' : 'false'} style={{ border: '1px solid #D8D6CF', padding: 12, minHeight: 240 }}>
                <div style={{ color: '#6B7280', fontSize: 13, marginBottom: 12 }}>
                  {t('print.dialog.startLabel')}
                  <span style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>{t('print.dialog.startLabel')}</span>
                </div>
                <div data-testid="print-start-label-grid" style={{ display: 'grid', gridTemplateColumns: `repeat(${cols}, 1fr)`, gap: 4, border: '1px solid #1A1B1C', padding: 5 }}>
                    {Array.from({ length: rows * cols }, (_, visualIndex) => {
                      // 与「标签格式设置」预览同一套编号：起始角决定从哪个角落起排，
                      // 打印顺序决定按行还是按列递增；格子的序号就是拼版槽位号。
                      const visualRow = Math.floor(visualIndex / cols)
                      const visualCol = visualIndex % cols
                      const logicalRow = startPos === 'bl' || startPos === 'br' ? rows - 1 - visualRow : visualRow
                      const logicalCol = startPos === 'tr' || startPos === 'br' ? cols - 1 - visualCol : visualCol
                      const slot = (printOrder === 'col' ? logicalCol * rows + logicalRow : logicalRow * cols + logicalCol) + 1
                      // 帮助 print_dlg_main.html：「被指定为起始标签之前的标签都将变成灰色，
                      // 而之后的所有标签将重新排号，指定的起始标签排号为 1」。
                      const used = slot < props.startLabel
                      const selected = slot === props.startLabel
                      const displayNumber = used ? slot : slot - props.startLabel + 1
                      return <button key={slot} type="button" disabled={used} data-testid={`print-start-label-${slot}`} aria-label={`${t('print.dialog.startLabel')} ${slot}`} onClick={() => props.setStartLabel(nextStartLabel(props.startLabel, slot))} style={{ height: 50, minWidth: 0, border: '1px solid #1A1B1C', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, background: used ? '#F2F1EC' : selected ? '#E4EFF7' : '#fff', cursor: used ? 'default' : 'pointer', color: used ? '#B0AFA9' : '#1A1B1C' }}>{displayNumber}</button>
                    })}
                </div>
                {props.startLabel > 1 && (
                  <button type="button" data-testid="print-start-label-clear" onClick={() => props.setStartLabel(1)} style={{ marginTop: 8, padding: 0, border: 'none', background: 'none', color: '#2E6E93', fontSize: 12, cursor: 'pointer' }}>
                    {t('print.dialog.clearStart')}
                  </button>
                )}
                <CheckOption testId="print-option-track-start" checked={props.advanced.trackStartLabel} onChange={(value) => props.setAdvanced({ trackStartLabel: value })}>{t('print.dialog.trackStart')}</CheckOption>
              </aside>
            )}
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, padding: '8px 14px 10px', borderTop: '1px solid #D8D6CF' }}>
            <button type="button" data-testid="print-dialog-preview" disabled={!canPrint} onClick={() => props.onPreview(selectedMode ? parsedSelection.indices : undefined)} style={{ minWidth: 100, padding: '9px 16px', border: '1px solid #C8C6BF', background: '#fff', fontSize: 13, cursor: 'pointer' }}>{t('print.dialog.preview')}</button>
            <button type="button" data-testid="print-dialog-test-print" onClick={props.onTestPrint} style={{ minWidth: 100, padding: '9px 16px', border: '1px solid #C8C6BF', background: '#fff', fontSize: 13, cursor: 'pointer' }}>{t('print.dialog.testPrint')}</button>
            <button type="button" onClick={props.onClose} style={{ minWidth: 100, padding: '9px 16px', border: '1px solid #C8C6BF', background: '#fff', fontSize: 13, cursor: 'pointer' }}>{t('print.dialog.cancel')}</button>
            <button
              type="button"
              data-testid="print-dialog-submit"
              disabled={!canPrint}
              onClick={() => {
                if (!canPrint) return
                if (selectedMode) props.onPrint(parsedSelection.indices.length, parsedSelection.indices)
                else props.onPrint(props.count)
              }}
              style={{ minWidth: 100, padding: '9px 16px', border: '1px solid #2E6E93', background: '#2E6E93', color: '#fff', fontSize: 13, fontWeight: 600, cursor: canPrint ? 'pointer' : 'not-allowed', opacity: canPrint ? 1 : 0.5 }}
            >{t('print.dialog.print')}</button>
            <button type="button" data-testid="print-dialog-help" onClick={props.onHelp} style={{ minWidth: 100, padding: '9px 16px', border: '1px solid #C8C6BF', background: '#fff', fontSize: 13, cursor: 'pointer' }}>{t('print.dialog.help')}</button>
          </div>
        </div>
      </div>
      {advancedOpen && <PrintAdvancedDialog advanced={props.advanced} datasetFields={props.datasetFields} onSave={props.setAdvanced} onClose={() => setAdvancedOpen(false)} onHelp={props.onHelp} />}
    </>
  )
}

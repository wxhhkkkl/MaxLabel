import { useEffect, useState , useMemo } from 'react'
import type { LabelDoc, PrinterConfig } from '../types'
import { resolvePrintPageScene } from '../../../shared/print/scene'
import { printModeHint } from '../../../shared/print/capabilities'
import {
  applyPrinterSelection,
  CURRENT_DIRECT_PRINTER_VALUE,
  printerSelectionValue
} from '../features/printing/printerSelectMode'
import { systemDefaultOptionLabel } from '../features/printing/printerOptionLabel'
import { printerSettingsEntry } from '../features/printers/windowsDriverSettings'
import { loadPrinterList, peekPrinterList } from '../features/shell/printerCache'
import {
  builtInPrinterValue,
  installedBuiltInPrinters
} from '../features/shell/installedPrinters'
import { defaultPrinterConfig } from '../../../shared/domain/printer'
import { useI18n } from '../features/i18n/useI18n'
import { useEntitlements } from '../features/entitlement/useEntitlements'
import LText from '../features/i18n/LText'
import { MAX_PRINT_COPIES, MAX_PRINT_LOGICAL_LABELS } from '../../../shared/print/plan'
import { TabPanel, TabPanels } from '../dialogs/Modal'
import ContextMenu from './ContextMenu'
import type { MenuItem } from './MenuBar'

interface Props {
  doc: LabelDoc
  title?: string
  busy: boolean
  count: number
  setCount: (n: number) => void
  copies: number
  setCopies: (n: number) => void
  datasetNames: string[]
  datasetName: string
  onDatasetChange: (name: string) => void
  /** 数据库当前记录（0 基）与总行数；无数据库时 total=0。 */
  recordIndex: number
  recordTotal: number
  onRecordChange: (index: number) => void
  onPrinterSettings: () => void
  onPrinterChange?: (printer: PrinterConfig) => void
  /** 模板里的键盘输入项（已排除电子秤来源），直接显示在「输入数据」里 */
  keyboardInputs?: Array<{ label: string; value: string }>
  onKeyboardValueChange?: (label: string, value: string) => void
  /** 实际生效的打印机（doc.printer 为空时是「保存为默认值」那份）——下拉可用性按它判断 */
  effectivePrinter?: PrinterConfig
  onData: () => void
  onPrint: () => void
  onCancel?: () => void
  /** Shown only when a weigh source enables automatic printing. */
  autoPrintAvailable?: boolean
  autoPrinting?: boolean
  onToggleAutoPrint?: () => void
  /** 打开打印历史记录 */
  onHistory?: () => void
  /** 隐藏面板（停靠菜单"隐藏"项） */
  onHide?: () => void
}

export default function PrintDock(props: Props) {
  const { t } = useI18n()
  const { state: entitlement } = useEntitlements()
  const features = entitlement.features
  const { doc, busy } = props
  const currentRecord = props.recordTotal > 0
    ? Math.min(Math.max(0, props.recordIndex), props.recordTotal - 1)
    : 0
  const [recordDraft, setRecordDraft] = useState('')
  useEffect(() => {
    setRecordDraft(props.recordTotal > 0 ? String(currentRecord + 1) : '')
  }, [currentRecord, props.recordTotal])
  const gotoRecord = (): void => {
    if (props.recordTotal <= 0) return
    const requested = Number(recordDraft)
    if (!Number.isFinite(requested)) {
      setRecordDraft(String(currentRecord + 1))
      return
    }
    const index = Math.max(0, Math.min(props.recordTotal - 1, Math.trunc(requested) - 1))
    props.onRecordChange(index)
    setRecordDraft(String(index + 1))
  }
  // 生效中的打印机：模板没存打印机时实际打印用的是「保存为默认值」那份。
  const activePrinter = props.effectivePrinter ?? doc.printer
  // 实时算当前打印方式：文档或打印机一变就重算，保证提示和真正打印用的是同一份判定。
  const modeHint = useMemo(() => {
    try {
      const printer = activePrinter ?? defaultPrinterConfig()
      // 按**整页**场景判定，与真正打印时用的是同一份数据：多联版式里放到标签格之外的
      // 对象会在场景里被跳过，单枚标签场景则看不到这个差异（会用整页位图误导提示）。
      const scene = resolvePrintPageScene(doc, { labelIndex: 1, recordIndex: 0, copy: 1, count: 1, totalLabels: 1, title: doc.name, printerName: '', datasets: doc.datasets ?? {}, sharedVars: {}, keyboardValues: {} }, doc.layout)
      return printModeHint(scene, printer)
    } catch {
      return null
    }
  }, [doc, activePrinter])
  /** 打印方式文字：端口先行（驱动/文件都会弹对话框），端口能直连时才看版面能否用指令还原。 */
  const modeLabel = modeHint
    ? modeHint.mode === 'native' ? t('print.modeNative')
      : modeHint.mode === 'mixed' ? t('print.modeMixed')
        : modeHint.mode === 'raster' ? t('print.modeRaster')
          : modeHint.mode === 'driver' ? t('print.modeDriver')
            : t('print.modeFile')
    : null
  const [tab, setTab] = useState<'params' | 'server' | 'help'>('params')
  const [dockMenu, setDockMenu] = useState<{ x: number; y: number } | null>(null)
  // 打印机清单走启动时预取的缓存：面板打开即可用，不再每次重新跑 PowerShell。
  const [installedPrinters, setInstalledPrinters] = useState(() => peekPrinterList()?.printers ?? [])
  const [builtInPrinters, setBuiltInPrinters] = useState(() => installedBuiltInPrinters())
  const [printersLoading, setPrintersLoading] = useState(() => !peekPrinterList())
  const [printersMessage, setPrintersMessage] = useState(() => peekPrinterList()?.message ?? '')
  const [settingsMessage, setSettingsMessage] = useState('')
  const printerValue = printerSelectionValue(activePrinter, builtInPrinters)
  const loadPrinters = async (force = false): Promise<void> => {
    if (!peekPrinterList()) setPrintersLoading(true)
    try {
      const snapshot = await loadPrinterList(force)
      setInstalledPrinters(snapshot.printers)
      setBuiltInPrinters(installedBuiltInPrinters())
      // 枚举本身可能部分失败（系统队列 / 设备枚举各一路）：有清单时只记消息，没清单才算"没找到"
      setPrintersMessage(snapshot.message || (snapshot.printers.length ? '' : t('print.printerListEmpty')))
    } catch (error) {
      setInstalledPrinters([])
      setPrintersMessage(error instanceof Error ? error.message : String(error))
    } finally {
      setPrintersLoading(false)
    }
  }
  const changePrinter = (value: string): void => {
    // 直连机型按型号匹配真实队列端口（如 BTP-L630 → BYUSBC_BTP-L630_1），
    // 匹配不到才留空，避免沿用 USB001 把作业发到别的打印机。
    const usbPorts = installedPrinters
      .filter((printer) => printer.port && printer.hasQueue !== false)
      .map((printer) => `${printer.port} (${printer.name})`)
    const next = applyPrinterSelection(activePrinter ?? defaultPrinterConfig(), value, builtInPrinters, usbPorts)
    props.onPrinterChange?.(next)
  }
  useEffect(() => { void loadPrinters() /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [])
  /**
   * 「设置」按生效中的打印机分流：Windows 打印队列直接打开驱动的打印首选项；
   * MaxLabel 安装的内置驱动打印机、TCP/COM 直连端口仍在应用内设置页配置。
   */
  const settingsTarget = printerSettingsEntry(activePrinter, installedPrinters)
  const openSettings = async (): Promise<void> => {
    const printers = installedPrinters.length ? installedPrinters : (await loadPrinterList()).printers
    const entry = printerSettingsEntry(activePrinter, printers)
    if (entry.kind === 'app') {
      setSettingsMessage('')
      props.onPrinterSettings()
      return
    }
    setSettingsMessage('')
    // 旧 preload 进程里没有这个方法：明确提示重启，而不是抛 raw TypeError。
    if (typeof window.maxlabel.openPrinterDriverSettings !== 'function') {
      setSettingsMessage(t('print.windowsSettingsUnsupported'))
      return
    }
    try {
      const result = await window.maxlabel.openPrinterDriverSettings({ printerName: entry.printerName, mode: entry.mode })
      if (!result.ok) setSettingsMessage(result.message || t('print.windowsSettingsFailed'))
    } catch (error) {
      setSettingsMessage(error instanceof Error ? error.message : String(error))
    }
  }
  const portLabel = doc.printer?.port.type === 'lpt'
    ? t('print.dock.lpt', { port: doc.printer.port.lptPort ?? 'LPT1' })
    : doc.printer?.port.type === 'driver'
      ? t('print.dock.driver', { detail: doc.printer.printerName ? t('print.dock.driverDetail', { name: doc.printer.printerName }) : '' })
      : doc.printer?.port.type ?? ''
  const driverLabel = doc.printer ? `${doc.printer.driver.toUpperCase()} · ${doc.printer.dpi}dpi · ${portLabel}` : t('print.dock.notConfigured')

  const dockMenuItems: MenuItem[] = [
    { label: t('print.dock.float'), disabled: true },
    { label: t('print.dock.dock'), checked: true, disabled: true },
    { label: t('print.dock.tabbed'), disabled: true },
    { label: t('print.dock.autoHide'), disabled: true },
    { label: t('print.dock.hide'), action: () => props.onHide?.() }
  ]

  return (
    <div data-testid="print-dock" style={{ width: 300, background: '#FBFBF8', borderLeft: '1px solid #E4E3DD', display: 'flex', flexDirection: 'column', boxSizing: 'border-box', overflow: 'auto' }}>
      <div
        onContextMenu={(e) => {
          e.preventDefault()
          setDockMenu({ x: e.clientX, y: e.clientY })
        }}
        style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 8px 8px 12px', fontSize: 12, color: '#6B7280', borderBottom: '1px solid #ECEBE6', fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', cursor: 'default' }}
      >
        <span data-testid="print-dock-title" style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{t('print.dock.title', { title: props.title ?? doc.name })}</span>
        <span style={{ display: 'flex', gap: 2, alignItems: 'center', flexShrink: 0, marginLeft: 8 }}>
          <span aria-hidden="true" title={t('print.dock.autoHideTitle')} style={{ color: '#9AA0A6', fontSize: 12 }}>📌</span>
          <span onClick={() => props.onHide?.()} title={t('print.dock.closeTitle')} style={{ cursor: 'pointer', color: '#9AA0A6', padding: '0 2px', fontSize: 14, lineHeight: 1 }}>×</span>
        </span>
      </div>
      <div style={{ display: 'flex', borderBottom: '1px solid #ECEBE6', background: '#F6F5F2' }}>
        {(
          [
            ['params', t('print.tab.params')],
            ['server', t('print.tab.server')],
            ['help', t('print.tab.help')]
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            data-testid={`print-tab-${k}`}
            disabled={k === 'help'}
            onClick={() => { if (k !== 'help') setTab(k) }}
            style={{
              flex: 1,
              padding: '7px 0',
              fontSize: 12.5,
              border: 'none',
              background: tab === k ? '#FFFFFF' : 'transparent',
              borderBottom: tab === k ? '2px solid #2E6E93' : '2px solid transparent',
              color: k === 'help' ? '#B0AFA9' : tab === k ? '#1A1B1C' : '#6B7280',
              cursor: k === 'help' ? 'not-allowed' : 'pointer',
              fontFamily: 'inherit'
            }}
          >
            {label}
          </button>
        ))}
      </div>

      <TabPanels>
      <TabPanel active={tab === 'params'}>
        <div style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 12 }}>
          {props.recordTotal > 0 && (
            <div data-testid="print-db-position" style={{ border: '1px solid #E4E3DD', padding: '10px 10px 12px', boxSizing: 'border-box' }}>
              <div style={{ fontSize: 12, color: '#6B7280', marginBottom: 8 }}>{t('print.database')}</div>
              <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8, marginBottom: 8 }}>
                <span style={{ color: '#4B5563', fontSize: 12.5 }}><LText text="标签序号："/></span>
                <span data-testid="print-record-position" style={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap', fontSize: 12.5 }}>
                  [ {currentRecord + 1} / {props.recordTotal} ]
                </span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'auto auto 52px auto auto auto', alignItems: 'center', gap: 4 }}>
                <button
                  type="button"
                  data-testid="print-record-first"
                  title="第一条记录"
                  disabled={currentRecord <= 0}
                  onClick={() => props.onRecordChange(0)}
                  style={{ height: 26, padding: '0 5px', borderRadius: 5, border: '1px solid #D5D4CD', background: '#fff', cursor: currentRecord <= 0 ? 'not-allowed' : 'pointer', color: '#1A1B1C', fontSize: 12, fontFamily: 'inherit' }}
                >
                  |&lt;
                </button>
                <button
                  type="button"
                  data-testid="print-record-prev"
                  title="上一条记录"
                  disabled={currentRecord <= 0}
                  onClick={() => props.onRecordChange(currentRecord - 1)}
                  style={{ height: 26, padding: '0 6px', borderRadius: 5, border: '1px solid #D5D4CD', background: '#fff', cursor: currentRecord <= 0 ? 'not-allowed' : 'pointer', color: '#1A1B1C', fontSize: 12, fontFamily: 'inherit' }}
                >
                  &lt;
                </button>
                <input
                  type="number"
                  data-testid="print-record-input"
                  min={1}
                  max={props.recordTotal}
                  step={1}
                  value={recordDraft}
                  onChange={(e) => setRecordDraft(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') gotoRecord() }}
                  style={{ width: '100%', height: 26, padding: '0 5px', border: '1px solid #D5D4CD', borderRadius: 5, fontSize: 12.5, textAlign: 'center', boxSizing: 'border-box' }}
                />
                <button
                  type="button"
                  data-testid="print-record-goto"
                  onClick={gotoRecord}
                  style={{ height: 26, padding: '0 7px', borderRadius: 5, border: '1px solid #D5D4CD', background: '#fff', cursor: 'pointer', color: '#1A1B1C', fontSize: 12.5, fontFamily: 'inherit', whiteSpace: 'nowrap' }}
                >
                  <LText text="转到"/>
                </button>
                <button
                  type="button"
                  data-testid="print-record-next"
                  title="下一条记录"
                  disabled={currentRecord >= props.recordTotal - 1}
                  onClick={() => props.onRecordChange(currentRecord + 1)}
                  style={{ height: 26, padding: '0 6px', borderRadius: 5, border: '1px solid #D5D4CD', background: '#fff', cursor: currentRecord >= props.recordTotal - 1 ? 'not-allowed' : 'pointer', color: '#1A1B1C', fontSize: 12, fontFamily: 'inherit' }}
                >
                  &gt;
                </button>
                <button
                  type="button"
                  data-testid="print-record-last"
                  title="最后一条记录"
                  disabled={currentRecord >= props.recordTotal - 1}
                  onClick={() => props.onRecordChange(props.recordTotal - 1)}
                  style={{ height: 26, padding: '0 5px', borderRadius: 5, border: '1px solid #D5D4CD', background: '#fff', cursor: currentRecord >= props.recordTotal - 1 ? 'not-allowed' : 'pointer', color: '#1A1B1C', fontSize: 12, fontFamily: 'inherit' }}
                >
                  &gt;|
                </button>
              </div>
            </div>
          )}
          <div data-testid="print-input-data" style={{ border: '1px solid #E4E3DD', minHeight: 132, padding: '10px 10px 12px', boxSizing: 'border-box' }}>
            <div style={{ fontSize: 12, color: '#6B7280', marginBottom: 8 }}>{t('print.inputData')}</div>
            <div style={{ display: 'flex', gap: 6, alignItems: 'flex-start' }}>
              {props.datasetNames.length > 1 ? (
                <select
                  value={props.datasetName}
                  onChange={(e) => props.onDatasetChange(e.target.value)}
                  aria-label={t('print.inputData')}
                  style={{ flex: 1, minWidth: 0, padding: '6px 8px', border: '1px solid #D5D4CD', borderRadius: 6, fontSize: 13, background: '#fff', color: '#1A1B1C' }}
                >
                  {props.datasetNames.map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              ) : (
                <div
                  data-testid="print-dataset-name"
                  style={{ flex: 1, minWidth: 0, padding: '6px 8px', border: '1px solid #E4E3DD', borderRadius: 6, fontSize: 13, background: '#FAFAF8', color: '#1A1B1C', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                >
                  {props.datasetNames[0] ?? t('print.noDataset')}
                </div>
              )}
              <button
                type="button"
                onClick={props.onData}
                style={{ padding: '6px 10px', borderRadius: 6, border: '1px solid #D5D4CD', background: '#fff', color: '#1A1B1C', cursor: 'pointer', fontSize: 12.5, fontFamily: 'inherit', whiteSpace: 'nowrap' }}
                title={t('print.manageTitle')}
              >
                {t('print.manage')}
              </button>
            </div>
            {props.keyboardInputs && props.keyboardInputs.length > 0 && (
              <div data-testid="print-keyboard-inputs" style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
                {props.keyboardInputs.map((item, index) => (
                  <label key={item.label} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12.5, color: '#1A1B1C' }}>
                    <span style={{ color: '#6B7280', minWidth: 64, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.label}</span>
                    <input
                      data-testid={`print-keyboard-input-${index}`}
                      value={item.value}
                      onChange={(e) => props.onKeyboardValueChange?.(item.label, e.target.value)}
                      style={{ flex: 1, minWidth: 0, padding: '5px 8px', border: '1px solid #D5D4CD', borderRadius: 6, fontSize: 13, fontFamily: 'inherit', boxSizing: 'border-box' }}
                    />
                  </label>
                ))}
              </div>
            )}
          </div>

          <div>
            <div style={{ fontSize: 12, color: '#6B7280', marginBottom: 6 }}>{t('print.printer')}</div>
            <div style={{ display: 'flex', gap: 6 }}>
              <select
                value={printerValue}
                data-testid="print-printer"
                onChange={(e) => void changePrinter(e.target.value)}
                style={{ flex: 1, minWidth: 0, padding: '6px 8px', border: '1px solid #D5D4CD', borderRadius: 6, fontSize: 13, background: '#fff', color: '#1A1B1C' }}
                title={[driverLabel, printersMessage].filter(Boolean).join('\n')}
              >
                <option value="">{systemDefaultOptionLabel(installedPrinters, t)}</option>
                {printerValue === CURRENT_DIRECT_PRINTER_VALUE && (
                  <option value={CURRENT_DIRECT_PRINTER_VALUE}>
                    {t('print.currentDirectPrinter', { name: activePrinter?.printerName?.trim() || driverLabel })}
                  </option>
                )}
                {printerValue !== '' && printerValue !== CURRENT_DIRECT_PRINTER_VALUE
                  && !installedPrinters.some((item) => item.name === printerValue)
                  && !builtInPrinters.some((entry) => builtInPrinterValue(entry.id) === printerValue) && (
                  <option value={printerValue}>{t('print.currentTemplatePrinter', { name: printerValue })}</option>
                )}
                {builtInPrinters.length > 0 && (
                  <optgroup label={t('print.directPrinters')}>
                    {builtInPrinters.map((entry) => (
                      <option key={entry.id} value={builtInPrinterValue(entry.id)}>
                        {t('print.directPrinterOption', { name: entry.name })}
                      </option>
                    ))}
                  </optgroup>
                )}
                {installedPrinters.length > 0 && (
                  <optgroup label={t('print.systemPrinters')}>
                    {installedPrinters.map((item) => <option key={item.name} value={item.name}>{item.displayName}</option>)}
                  </optgroup>
                )}
              </select>
              <button
                type="button"
                data-testid="print-printer-refresh"
                disabled={printersLoading}
                onClick={() => void loadPrinters(true)}
                title={t('print.printerRefresh')}
                style={{ flexShrink: 0, padding: '6px 10px', borderRadius: 6, border: '1px solid #D5D4CD', background: '#fff', color: '#1A1B1C', cursor: printersLoading ? 'wait' : 'pointer', fontSize: 12.5, fontFamily: 'inherit' }}
              >
                ⟳
              </button>
              <button
                type="button"
                data-testid="print-printer-settings"
                onClick={() => void openSettings()}
                style={{ flexShrink: 0, padding: '6px 12px', borderRadius: 6, border: '1px solid #D5D4CD', background: '#fff', color: '#1A1B1C', cursor: 'pointer', fontSize: 12.5, fontFamily: 'inherit', whiteSpace: 'nowrap' }}
                title={settingsTarget.kind === 'windows' ? t('print.settingsTitleWindows') : t('print.settingsTitle')}
              >
                {t('print.settings')}
              </button>
            </div>
            {settingsMessage && <div style={{ fontSize: 12, color: '#B91C1C', marginTop: 4 }}>{settingsMessage}</div>}
          </div>

          <div style={{ display: 'flex', gap: 8 }}>
            <label style={{ fontSize: 12.5, color: '#1A1B1C', flex: 1, display: 'flex', alignItems: 'center', gap: 6 }}>
              {t('print.count')}
              <input
                type="number"
                data-testid="print-count"
                min={1}
                max={99999}
                value={props.count}
                onChange={(e) => props.setCount(Math.min(MAX_PRINT_LOGICAL_LABELS, Math.max(1, parseInt(e.target.value || '1', 10))))}
                style={{ width: 56, padding: '6px 6px', border: '1px solid #D5D4CD', borderRadius: 6, fontSize: 13 }}
              />
            </label>
            <label style={{ fontSize: 12.5, color: '#1A1B1C', flex: 1, display: 'flex', alignItems: 'center', gap: 6 }}>
              {t('print.copies')}
              <input
                type="number"
                data-testid="print-copies"
                min={1}
                max={99999}
                value={props.copies}
                onChange={(e) => props.setCopies(Math.min(MAX_PRINT_COPIES, Math.max(1, parseInt(e.target.value || '1', 10))))}
                style={{ width: 56, padding: '6px 6px', border: '1px solid #D5D4CD', borderRadius: 6, fontSize: 13 }}
              />
            </label>
          </div>
          <button
            type="button"
            data-testid="print-submit"
            onClick={busy ? props.onCancel : props.onPrint}
            disabled={busy && !props.onCancel}
            style={{ padding: '10px 0', borderRadius: 8, border: busy ? '1px solid #B34747' : '1px solid #2E6E93', background: busy ? '#FFF5F5' : '#2E6E93', color: busy ? '#B34747' : '#fff', cursor: busy && !props.onCancel ? 'not-allowed' : 'pointer', fontSize: 14, fontWeight: 600, fontFamily: 'inherit' }}
          >
            {busy ? t('print.cancelOperation') : t('print.print')}
          </button>
          {modeHint && (
            <div data-testid="print-mode-hint" style={{ marginTop: 6, fontSize: 11, lineHeight: 1.5, color: modeHint.mode === 'native' ? '#2E7D32' : '#B26A00' }}>
              <div>{modeLabel}</div>
              {modeHint.reason && <div data-testid="print-mode-reason" style={{ color: '#6B7280' }}>{t('print.modeReason')}{modeHint.reason}</div>}
            </div>
          )}
          {props.autoPrintAvailable && (
            <button
              type="button"
              data-testid="scale-auto-print"
              onClick={() => features.scaleAutoPrint ? props.onToggleAutoPrint?.() : undefined}
              disabled={!features.scaleAutoPrint}
              title={features.scaleAutoPrint ? undefined : t('entitlement.featureLocked')}
              style={{ padding: '8px 0', borderRadius: 8, border: props.autoPrinting ? '1px solid #B34747' : '1px solid #D5D4CD', background: props.autoPrinting ? '#FFF5F5' : '#fff', color: props.autoPrinting ? '#B34747' : '#1A1B1C', cursor: features.scaleAutoPrint ? 'pointer' : 'not-allowed', opacity: features.scaleAutoPrint ? 1 : 0.5, fontSize: 13, fontFamily: 'inherit' }}
            >
              {props.autoPrinting ? t('scale.autoStop') : t('scale.autoStart')}
            </button>
          )}
        </div>
      </TabPanel>

      <TabPanel active={tab === 'server'}>
        <div style={{ padding: 14, fontSize: 12.5, color: '#4B5563', lineHeight: 1.7 }}>
          <div style={{ fontWeight: 600, color: '#1A1B1C', marginBottom: 8 }}>{t('print.service.title')}</div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
            <span style={{ width: 8, height: 8, borderRadius: 4, background: '#52C41A', display: 'inline-block' }} />
            <span style={{ color: '#1A1B1C' }}>{t('print.service.local')}</span>
            <span style={{ color: '#9CA3AF' }}>{t('print.service.running')}</span>
          </div>
          <div style={{ fontSize: 12, color: '#6B7280', marginBottom: 12 }}>
            {t('print.service.output', { mode: doc.printer ? doc.printer.driver.toUpperCase() : t('print.service.unconfigured'), port: portLabel, dpi: doc.printer?.dpi ?? 203 })}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
            <span style={{ width: 8, height: 8, borderRadius: 4, background: '#F5222D', display: 'inline-block' }} />
            <span style={{ color: '#1A1B1C' }}><LText text="打印服务连接"/></span>
            <span style={{ color: '#9CA3AF' }}><LText text="未连接（需云服务）"/></span>
          </div>
          <div style={{ fontSize: 12, color: '#6B7280' }}>
            <LText text="云端模板、打印日志与集中分发使用同一版本功能；连接服务器后即可使用。"/>
          </div>
          <button
            type="button"
            onClick={() => features.databaseSources && entitlement.editable ? props.onData() : undefined}
            disabled={!features.databaseSources || !entitlement.editable}
            title={features.databaseSources ? (entitlement.editable ? undefined : t('entitlement.readOnly')) : t('entitlement.featureLocked')}
            style={{ marginTop: 10, padding: '7px 14px', borderRadius: 6, border: '1px solid #2E6E93', background: '#fff', color: '#2E6E93', cursor: features.databaseSources && entitlement.editable ? 'pointer' : 'not-allowed', opacity: features.databaseSources && entitlement.editable ? 1 : 0.5, fontSize: 12.5, fontFamily: 'inherit' }}
          >
            <LText text="打开数据设置"/>
          </button>
          {props.onHistory && (
            <button
              type="button"
              onClick={() => features.printHistory ? props.onHistory?.() : undefined}
              disabled={!features.printHistory}
              title={features.printHistory ? undefined : t('entitlement.featureLocked')}
              style={{ marginTop: 8, marginLeft: 8, padding: '7px 14px', borderRadius: 6, border: '1px solid #D5D4CD', background: '#fff', color: '#1A1B1C', cursor: features.printHistory ? 'pointer' : 'not-allowed', opacity: features.printHistory ? 1 : 0.5, fontSize: 12.5, fontFamily: 'inherit' }}
            >
              <LText text="打印历史记录"/>
            </button>
          )}
        </div>
      </TabPanel>

      <TabPanel active={tab === 'help'}>
        <div style={{ padding: 14, fontSize: 12.5, color: '#4B5563', lineHeight: 1.75 }}>
          <div style={{ fontWeight: 600, color: '#1A1B1C', marginBottom: 6 }}><LText text="打印帮助"/></div>
          <div style={{ marginBottom: 6 }}>· <b><LText text="打印数量"/></b><LText text="：打印变化标签的数量。当变量为序列号/数据库时，按此数量逐张推进变量。"/></div>
          <div style={{ marginBottom: 6 }}>· <b><LText text="单签拷贝"/></b><LText text="：同一张标签重复输出的份数。实际输出 = 打印数量 × 单签拷贝。"/></div>
          <div style={{ marginBottom: 6 }}>· <b><LText text="测试打印"/></b><LText text="：打印 1 张，不写日志、不更新序列号变量。"/></div>
          <div style={{ marginBottom: 6 }}>· <b><LText text="指令直连"/></b><LText text="：TSPL/ZPL/CPCL 等指令集直发打印机，支持文件/TCP/COM/LPT/蓝牙（SPP 虚拟串口）/USB（经已安装的驱动队列 RAW 发送）。"/></div>
          <div style={{ marginBottom: 6 }}>· <b><LText text="驱动打印"/></b><LText text="：走 Windows 打印机驱动（图形打印），兼容激光/喷墨等页式打印机；默认静默提交，失败时才弹系统对话框。"/></div>
          <div style={{ marginBottom: 6 }}>· <b><LText text="序列号回写"/></b><LText text="：可选择打印后自动递增并保存，便于批量连续标签；关闭后保留当前序列号。"/></div>
          <div style={{ marginBottom: 6 }}>· <b><LText text="数据库打印"/></b><LText text="：结合数据集逐记录打印；可选择打印数量、起始记录、仅当前记录、查重，以及打印后是否更新序列号。"/></div>
        </div>
      </TabPanel>
      </TabPanels>
      {dockMenu && (
        <ContextMenu
          x={dockMenu.x}
          y={dockMenu.y}
          items={dockMenuItems}
          onClose={() => setDockMenu(null)}
        />
      )}
    </div>
  )
}

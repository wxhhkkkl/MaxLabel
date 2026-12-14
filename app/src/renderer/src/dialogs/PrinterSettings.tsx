import { loadPorts } from '../features/shell/portsCache'
import { pickUsbPortForPrinter } from '../features/printing/usbPort'
import { useEffect, useRef, useState } from 'react'
import { useI18n } from '../features/i18n/useI18n'
import { localizeErrorText } from '../../../shared/i18n/errors.en-US'
import { localizePropertyLabel } from '../../../shared/i18n/property.en-US'
import { localizeIpcMessage } from '../../../shared/i18n/translate'
import {
  PORT_TYPE_OPTIONS,
  SERIAL_BAUD_RATES,
  SERIAL_DATA_BITS,
  SERIAL_DEFAULT_BAUD_RATE,
  SERIAL_FLOW_OPTIONS,
  SERIAL_PARITY_OPTIONS,
  SERIAL_STOP_BITS_OPTIONS,
  portConfigError,
  type PortConfig,
  type PortType,
  type PrinterConfig
} from '../types'
import { defaultPrinterConfig } from '../types'
import { recommendEscPosProfile } from '../../../shared/print/escposProfiles'
import { readPrinterCounters, type PrinterCounterReading } from '../features/printers/printerCounters'
import BplaStatusPanel from '../features/printers/BplaStatusPanel'
import {
  baselineKeyOf,
  counterSinceReset,
  readCounterBaseline,
  writeCounterBaseline,
  type CounterBaseline
} from '../features/printers/counterBaseline'
import { loadPrinterList } from '../features/shell/printerCache'
import Modal, { FormField, selStyle, stickyTabBarStyle, TabPanel, TabPanels } from './Modal'

interface Props {
  printer: PrinterConfig
  onClose: () => void
  onSave: (p: PrinterConfig) => void
  onHelp?: () => void
}

/** 选中 USB 端口后自动补建 Windows 打印队列的状态。 */
type UsbQueueStatus =
  | { kind: 'idle' }
  | { kind: 'creating'; port: string }
  | { kind: 'created' | 'reused'; port: string; queue?: string }
  | { kind: 'failed'; port: string; message?: string }

/**
 * 真机底排按钮原文（round-121 取证）。
 *
 * `Gprinter GPL-N (203 dpi) 属性` 是 Windows 属性表，实拍底排 = `确定 / 取消 / 帮助`
 * （`parity/reference/labelshop/probe-15-cloudbox-port.png`）。MaxLabel 自有的两张属性表
 * 也是同一形态：`标签格式设置` 的递归控件树 = `确定`(1364) / `取消`(1513) / `隐藏的 应用(&A)`(1661) / `帮助`(1662)
 * （`parity/reference/labelshop/r121-lfs-printer-page.txt`）；`系统设置` 同（DIFF-71 / round-116）。
 * 故本对话框底排按真机三按钮对齐，原有的 `恢复默认` 属**复刻版扩展**，移入「首选项」页的扩展区（不静默删功能）。
 */
export const PRINTER_SETTINGS_FOOTER_LABELS = ['确定', '取消', '帮助'] as const

const numStyle = { ...selStyle, width: '100%' }
const fullStyle: React.CSSProperties = { ...numStyle, width: '100%', boxSizing: 'border-box' }

function boundedNumber(value: string, fallback: number, min: number, max: number): number {
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return fallback
  return Math.max(min, Math.min(max, parsed))
}

const TAB_STYLE = (active: boolean) => ({
  padding: '8px 18px',
  fontSize: 13,
  fontWeight: active ? 600 : 400,
  color: active ? '#2E6E93' : '#4B5563',
  borderBottom: active ? '2px solid #2E6E93' : '2px solid transparent',
  background: 'none',
  cursor: 'pointer',
  fontFamily: 'inherit'
})

export default function PrinterSettings({ printer, onClose, onSave, onHelp }: Props) {
  const { t, language } = useI18n()
  const L = (text: string) => localizePropertyLabel(text, language)
  const isWindows = typeof navigator === 'undefined' || /Windows/i.test(navigator.userAgent)
  const [p, setP] = useState<PrinterConfig>(printer)
  const [tab, setTab] = useState<'prefs' | 'port' | 'cmd' | 'tools'>('prefs')
  const [toolAction, setToolAction] = useState<'send-command' | 'send-file'>('send-command')
  const [toolCommand, setToolCommand] = useState('')
  const [toolFilePath, setToolFilePath] = useState('')
  const [toolOutput, setToolOutput] = useState<string[]>([])
  const [toolRunning, setToolRunning] = useState(false)
  const [cloudBoxSetup, setCloudBoxSetup] = useState(false)
  /** 真机 TCP/IP 端口用四段 IP 输入；既有配置若是主机名则默认走主机名分支（可用按钮切回 IP）。 */
  const [hostnameMode, setHostnameMode] = useState(() => {
    const host = printer.port.tcpHost ?? ''
    return host !== '' && !/^\d{1,3}(\.\d{1,3}){3}$/.test(host)
  })
  const [comPorts, setComPorts] = useState<string[]>([])
  const [usbPrinterPorts, setUsbPrinterPorts] = useState<string[]>([])
  const [usbQueueStatus, setUsbQueueStatus] = useState<UsbQueueStatus>({ kind: 'idle' })
  const usbQueueRequest = useRef(0)
  const [installedPrinters, setInstalledPrinters] = useState<Array<{ name: string; displayName: string; isDefault?: boolean }>>([])
  const [portsLoading, setPortsLoading] = useState(false)
  // `installedPrinters` 用于对话框标题里的默认打印机名；选择打印机本身不在这里做。
  const [counter, setCounter] = useState<PrinterCounterReading | null>(null)
  const [counterLoading, setCounterLoading] = useState(false)
  // 计数器复位基线（换打印头后重新计数）；切换打印机时跟着换
  const counterKey = baselineKeyOf(p)
  const [counterBaseline, setCounterBaseline] = useState<CounterBaseline | null>(() => readCounterBaseline(printer))
  useEffect(() => { setCounterBaseline(readCounterBaseline(p)) /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [counterKey])
  const set = (patch: Partial<PrinterConfig>) => setP((prev) => ({ ...prev, ...patch }))
  // 换打印头后把当前读数记为新的起点；设备内部终身计数器不受影响（它本来就只读）
  const resetCounters = () => {
    if (!counter) return
    if (!window.confirm(t('printer.counter.resetConfirm'))) return
    setCounterBaseline(writeCounterBaseline(p, counter))
  }
  const readCounters = async () => {
    if (counterLoading) return
    setCounterLoading(true)
    try {
      setCounter(await readPrinterCounters(p))
    } catch (error) {
      setCounter({
        local: { labels: 0, meters: 0, rows: 0 },
        notes: [{ key: 'printer.counter.readFailed', params: { message: error instanceof Error ? error.message : String(error) } }]
      })
    } finally {
      setCounterLoading(false)
    }
  }
  const formatMeters = (meters: number) => {
    const value = meters.toLocaleString(language, { maximumFractionDigits: 3 })
    return meters >= 1000
      ? t('printer.counter.metersKm', { meters: value, km: (meters / 1000).toLocaleString(language, { maximumFractionDigits: 3 }) })
      : t('printer.counter.metersOnly', { meters: value })
  }
  const setPort = (patch: Partial<PrinterConfig['port']>) => setP((prev) => ({ ...prev, port: { ...prev.port, ...patch } }))
  /** 真机 TCP/IP 端口用四段 IP 输入（SysIPAddress32）；非 IPv4 的既有配置仍按主机名编辑。 */
  const tcpHostValue = p.port.tcpHost ?? ''
  const tcpHostIsIpv4 = !hostnameMode
  const tcpIpSegments = (() => {
    const parts = tcpHostValue.split('.')
    return [0, 1, 2, 3].map((index) => {
      const value = (parts[index] ?? '').replace(/[^\d]/g, '')
      return value === '' ? '' : String(Math.min(255, Number(value)))
    })
  })()
  const setTcpIpSegment = (index: number, raw: string) => {
    const digits = raw.replace(/[^\d]/g, '').slice(0, 3)
    const next = [...tcpIpSegments]
    next[index] = digits
    const filled = next.every((part) => part !== '')
    setPort({ tcpHost: filled ? next.join('.') : next.slice(0, index + 1).filter((part) => part !== '').join('.') })
  }

  const refreshPorts = async (force = false) => {
    setPortsLoading(true)
    try {
      const r = await loadPorts(force)
      const ports = r.comPorts ?? []
      const usbPorts = r.usbPrinterPorts ?? []
      setComPorts(ports)
      setUsbPrinterPorts(usbPorts)
      setP((prev) => {
        const nextPort = { ...prev.port }
        if (!nextPort.comPort && ports.length) nextPort.comPort = ports[0]
        // 端口为空时按打印机名匹配对应设备；匹配不到就保持未设置，绝不盲选第一项
        // （现场：XPrinter 模板默认端口被填成 Zenpert 4T530，打印机会发错设备）。
        if (!nextPort.usbPort && usbPorts.length) nextPort.usbPort = pickUsbPortForPrinter(usbPorts, prev)
        return { ...prev, port: nextPort }
      })
    } catch {
      setComPorts([])
      setUsbPrinterPorts([])
    } finally {
      setPortsLoading(false)
    }
  }

  /**
   * 选中 USB 端口：如果该端口只有 PnP 设备、还没有 Windows 队列，
   * 用 Generic / Text Only 驱动自动补建，保证 USB 直连发送时能找到队列。
   * 已有队列时 ensure 只查询并复用，不会重复创建。
   */
  const selectUsbPort = (value: string) => {
    setPort({ usbPort: value || undefined })
    const request = ++usbQueueRequest.current
    if (!value) {
      setUsbQueueStatus({ kind: 'idle' })
      return
    }
    setUsbQueueStatus({ kind: 'creating', port: value })
    const hint = p.printerName?.trim() || p.model?.trim() || 'Generic'
    void window.maxlabel.ensurePrinterQueue(value, hint)
      .then((result) => {
        if (usbQueueRequest.current !== request) return
        if (!result.ok) {
          setUsbQueueStatus({ kind: 'failed', port: value, message: result.message })
          return
        }
        setUsbQueueStatus({ kind: result.created ? 'created' : 'reused', port: value, queue: result.queueName })
      })
      .catch((error) => {
        if (usbQueueRequest.current !== request) return
        setUsbQueueStatus({ kind: 'failed', port: value, message: error instanceof Error ? error.message : String(error) })
      })
  }

  const refreshPrinters = async () => {
    try {
      const r = await loadPrinterList()
      setInstalledPrinters(r.printers.map((item) => ({ name: item.name, displayName: item.displayName || item.name, isDefault: item.isDefault })))
    } catch {
      setInstalledPrinters([])
    }
  }

  const changePortType = (type: PortType) => setP((prev) => {
    const port = { ...prev.port, type }
    if (type === 'tcp' || type === 'cloudbox') {
      port.tcpPort = port.tcpPort ?? 9100
    } else if (type === 'com' || type === 'bluetooth') {
      // 真机「端口」页切到串行端口(COM)时的默认值：速率 9600 / 数据位 8 / 奇偶检验 无 / 停止位 1 / 流控制 无
      port.baudRate = port.baudRate ?? SERIAL_DEFAULT_BAUD_RATE
      port.dataBits = port.dataBits ?? 8
      port.parity = port.parity ?? 'none'
      port.stopBits = port.stopBits ?? 'one'
      port.flowControl = port.flowControl ?? 'none'
    } else if (type === 'lpt') {
      port.lptPort = port.lptPort ?? 'LPT1'
    }
    return { ...prev, port }
  })

  const portError = portConfigError(p.port)
  /** portConfigError 的文案来自共享模型（中文源）；英文界面按错误目录翻译后显示。 */
  const portErrorText = portError ? localizeErrorText(language, portError) : undefined

  useEffect(() => {
    // 切到 COM/蓝牙/USB 时重新枚举端口候选；真机属性对话框在「类型 = USB 打印机端口」时
    // 「端口(O)」下拉已经列出设备（`USB001 (Gprinter GP-1324D)`），不需要手动点刷新。
    if (p.port.type === 'com' || p.port.type === 'bluetooth' || p.port.type === 'usb') {
      void refreshPorts()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.port.type])

  useEffect(() => {
    void refreshPrinters()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const save = () => {
    if (portError) {
      setTab('port')
      return
    }
    onSave(p)
    onClose()
  }

  const txtStyle = { width: '100%', minHeight: 64, boxSizing: 'border-box' as const, ...selStyle, fontFamily: 'Consolas, monospace' as const, resize: 'vertical' as const, fontSize: 12 }

  /**
   * 打印机「工具」页（真机第 4 个页签）：
   *   - 发送打印机命令：把输入的命令原样发给打印机（`print:command`）
   *   - 发送文件到打印机：把磁盘上的文件原样发给打印机（`command:send-file`；真机是点「执行」后弹「打开」对话框选文件）
   * 两条路都把结果追加到下方输出区。
   */
  const sendToolCommand = async (raw: string) => {
    const stamp = new Date().toLocaleTimeString(language, { hour12: false })
    const detail = (result: { ok: boolean; message?: string; messageKey?: string; messageParams?: Record<string, string | number> }) =>
      (result.ok ? t('printer.tool.ok') : t('printer.tool.fail')) + (result.message ? t('printer.tool.messageSeparator') + localizeIpcMessage(language, { message: result.message, messageKey: result.messageKey, messageParams: result.messageParams }) : '')
    // TSPL/ZPL/CPCL 指令需要行结束符；输入框只写 SELFTEST 时打印机一直在等这一行结束。
    const command = /[\r\n]$/.test(raw) ? raw : `${raw}\r\n`
    const result = await window.maxlabel.printCommand({ text: command, encoding: p.port.encoding, port: p.port, language })
    setToolOutput((prev) => [...prev, `${stamp}  ${t('printer.tool.sentCommand', { bytes: new TextEncoder().encode(command).length, result: detail(result) })}`])
  }

  const runTool = async () => {
    if (toolRunning) return
    setToolRunning(true)
    const stamp = new Date().toLocaleTimeString(language, { hour12: false })
    const detail = (result: { ok: boolean; message?: string; messageKey?: string; messageParams?: Record<string, string | number> }) =>
      (result.ok ? t('printer.tool.ok') : t('printer.tool.fail')) + (result.message ? t('printer.tool.messageSeparator') + localizeIpcMessage(language, { message: result.message, messageKey: result.messageKey, messageParams: result.messageParams }) : '')
    try {
      if (toolAction === 'send-file') {
        const path = toolFilePath.trim()
        if (!path) {
          setToolOutput((prev) => [...prev, `${stamp}  ${t('printer.tool.pickFile')}`])
          return
        }
        const result = await window.maxlabel.printCommandFile({ filePath: path, port: p.port })
        setToolOutput((prev) => [...prev, `${stamp}  ${t('printer.tool.sentFile', { path, result: detail(result) })}`])
      } else {
        const text = toolCommand
        if (!text.trim()) {
          setToolOutput((prev) => [...prev, `${stamp}  ${t('printer.tool.enterCommand')}`])
          return
        }
        await sendToolCommand(text)
      }
    } catch (error) {
      setToolOutput((prev) => [...prev, `${stamp}  ${t('printer.tool.failed', { message: error instanceof Error ? error.message : String(error) })}`])
    } finally {
      setToolRunning(false)
    }
  }

  /** 工具页一键发送 BTP-L630 可用的自检命令（~WC）。 */
  const runSelfTest = async () => {
    if (toolRunning) return
    setToolRunning(true)
    try {
      await sendToolCommand('~WC')
    } catch (error) {
      setToolOutput((prev) => [...prev, t('printer.tool.failed', { message: error instanceof Error ? error.message : String(error) })])
    } finally {
      setToolRunning(false)
    }
  }

  const pickToolFile = async () => {
    const picked = await window.maxlabel.pickFile({ filters: [{ name: L('打印指令 / 固件文件'), extensions: ['prn', 'txt', 'bin', 'zpl', 'tspl', 'cpcl'] }, { name: L('所有文件'), extensions: ['*'] }] })
    if (picked?.ok && picked.path) setToolFilePath(picked.path)
  }

  return (
    <Modal
      // 真机标题 = **设备名 + `属性`**（`parity/reference/labelshop/probe-15-cloudbox-port.png`：
      // `Gprinter GPL-N (203 dpi) 属性`）。没有显式选打印机时回退到系统默认打印机名，不写死自造标题。
      title={t('printer.title', { name: printer.printerName?.trim() || installedPrinters.find((item) => item.isDefault)?.displayName || installedPrinters[0]?.displayName || t('printer.default') })}
      testId="printer-settings-dialog"
      onClose={onClose}
      width={660}
      footer={
        <>
          <button type="button" data-testid="printer-settings-save" onClick={save} disabled={!!portError || usbQueueStatus.kind === 'creating'} title={portErrorText} style={{ padding: '7px 16px', borderRadius: 8, border: '1px solid #2E6E93', background: portError || usbQueueStatus.kind === 'creating' ? '#A8B8C1' : '#2E6E93', color: '#fff', cursor: portError || usbQueueStatus.kind === 'creating' ? 'not-allowed' : 'pointer', fontSize: 13, fontWeight: 600 }}>
            {t('common.ok')}
          </button>
          <button type="button" data-testid="printer-settings-cancel" onClick={onClose} style={{ padding: '7px 16px', borderRadius: 8, border: '1px solid #D5D4CD', background: '#fff', cursor: 'pointer', fontSize: 13 }}>
            {t('common.cancel')}
          </button>
          <button type="button" data-testid="printer-settings-help" onClick={onHelp} style={{ padding: '7px 16px', borderRadius: 8, border: '1px solid #D5D4CD', background: '#fff', cursor: 'pointer', fontSize: 13 }}>
            {t('options.help')}
          </button>
        </>
      }
    >
      <div style={{ ...stickyTabBarStyle, display: 'flex', gap: 4, borderBottom: '1px solid #ECEBE6', marginBottom: 14 }}>
        <button type="button" data-testid="printer-settings-prefs-tab" style={TAB_STYLE(tab === 'prefs')} onClick={() => setTab('prefs')}>{t('printer.tab.prefs')}</button>
        <button type="button" data-testid="printer-settings-port-tab" style={TAB_STYLE(tab === 'port')} onClick={() => setTab('port')}>{t('printer.tab.port')}</button>
        <button type="button" data-testid="printer-settings-command-tab" style={TAB_STYLE(tab === 'cmd')} onClick={() => setTab('cmd')}>{t('printer.tab.cmd')}</button>
        {/* 真机 `Gprinter GPL-N (203 dpi) 属性` 的第 4 个页签（PROBE-round106.md §6） */}
        <button type="button" data-testid="printer-settings-tools-tab" style={TAB_STYLE(tab === 'tools')} onClick={() => setTab('tools')}>{t('printer.tab.tools')}</button>
      </div>

      <TabPanels>
      <TabPanel active={tab === 'prefs'}>
        <>
          <FormField label={L('当前打印机')}>
            <div data-testid="printer-pref-current" style={{ ...fullStyle, padding: '7px 10px', background: '#F7F6F3', color: '#1A1B1C' }}>
              {p.printerName || t('printer.pref.systemDefault')}
            </div>
          </FormField>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            <FormField label={t('printer.pref.speed')}>
              <input data-testid="printer-pref-speed" type="number" min={1} max={6} step={1} value={p.speed} onChange={(e) => set({ speed: boundedNumber(e.target.value, p.speed, 1, 6) })} style={numStyle} />
            </FormField>
            <FormField label={t('printer.pref.density')}>
              <input data-testid="printer-pref-density" type="number" min={1} max={15} step={1} value={p.density} onChange={(e) => set({ density: boundedNumber(e.target.value, p.density, 1, 15) })} style={numStyle} />
            </FormField>
            {p.driver === 'tspl' && (
              <FormField label={L('方向')}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, cursor: 'pointer' }}>
                  <input
                    data-testid="printer-rotate180"
                    type="checkbox"
                    checked={p.rotate180 === true}
                    onChange={(e) => set({ rotate180: e.target.checked })}
                    style={{ width: 16, height: 16, cursor: 'pointer' }}
                  />
                  {L('DIRECTION 0 + 180° 软件旋转（BTP-L630 等克隆机）')}
                </label>
                <div style={{ display: 'flex', gap: 8, marginTop: 6, alignItems: 'center', fontSize: 12 }}>
                  <span>{L('X 偏移(mm)')}</span>
                  <input data-testid="printer-shift-x" type="number" step="0.5" value={p.shiftXMm ?? 0} onChange={(e) => set({ shiftXMm: boundedNumber(e.target.value, p.shiftXMm ?? 0, -50, 50) })} style={{ ...numStyle, width: 80 }} />
                  <span>{L('Y 偏移(mm)')}</span>
                  <input data-testid="printer-shift-y" type="number" step="0.5" value={p.shiftYMm ?? 0} onChange={(e) => set({ shiftYMm: boundedNumber(e.target.value, p.shiftYMm ?? 0, -50, 50) })} style={{ ...numStyle, width: 80 }} />
                </div>
              </FormField>
            )}
            <FormField label={t('printer.pref.mode')}>
              <select data-testid="printer-pref-print-mode" value={p.printMode} onChange={(e) => set({ printMode: e.target.value as PrinterConfig['printMode'] })} style={selStyle}>
                <option value="default">{L('打印机默认')}</option>
                <option value="thermal">{L('热敏')}</option>
                <option value="transfer">{L('热转印')}</option>
              </select>
            </FormField>
            <FormField label={t('printer.pref.labelType')}>
              <select data-testid="printer-pref-label-type" value={p.labelType} onChange={(e) => set({ labelType: e.target.value as PrinterConfig['labelType'] })} style={selStyle}>
                <option value="default">{L('打印机默认')}</option>
                <option value="continuous">{L('连续纸')}</option>
                <option value="gap">{L('间隔定位的标签')}</option>
                <option value="mark">{L('标记定位的标签')}</option>
              </select>
            </FormField>
            <FormField label={t('printer.pref.offset')}>
              <input data-testid="printer-pref-top-offset" type="number" min={-1000} max={1000} step={0.5} value={p.topOffsetMm} onChange={(e) => set({ topOffsetMm: boundedNumber(e.target.value, p.topOffsetMm, -1000, 1000) })} style={numStyle} />
            </FormField>
            {p.driver === 'tspl' && (p.labelType === 'gap' || p.labelType === 'mark') && <>
              <FormField label={L(p.labelType === 'gap' ? '标签间隙 (mm)' : '黑标高度 (mm)')}>
                <input data-testid="printer-pref-sensor-size" type="number" min={0.1} max={127} step={0.1} value={p.mediaSensorSizeMm ?? 2}
                  onChange={(e) => set({ mediaSensorSizeMm: boundedNumber(e.target.value, p.mediaSensorSizeMm ?? 2, 0.1, 127) })} style={numStyle} />
              </FormField>
              <FormField label={L('定位后额外走纸 (mm)')}>
                <input data-testid="printer-pref-sensor-offset" type="number" min={0} max={1000} step={0.1} value={p.mediaSensorOffsetMm ?? 0}
                  onChange={(e) => set({ mediaSensorOffsetMm: boundedNumber(e.target.value, p.mediaSensorOffsetMm ?? 0, 0, 1000) })} style={numStyle} />
              </FormField>
            </>}
            <FormField label={L('介质处理')}>
              <select data-testid="printer-pref-media-handle" value={p.mediaHandle} onChange={(e) => set({ mediaHandle: e.target.value as PrinterConfig['mediaHandle'] })} style={selStyle}>
                <option value="tear">{L('撕纸')}</option>
                <option value="peel">{L('剥离')}</option>
                <option value="cut">{L('切纸')}</option>
                <option value="none">{L('无')}</option>
              </select>
            </FormField>
            <FormField label={t('printer.pref.backfeed')}>
              <input data-testid="printer-pref-backfeed" type="number" min={0} max={1000} step={0.5} value={p.backfeedMm} onChange={(e) => set({ backfeedMm: boundedNumber(e.target.value, p.backfeedMm, 0, 1000) })} style={numStyle} />
            </FormField>
          </div>
          <div data-testid="printer-counters" style={{ marginTop: 14, border: '1px solid #D8D6CF', borderRadius: 8, padding: '10px 12px', background: '#FAFAF8' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
              <div style={{ fontWeight: 600, fontSize: 13 }}>{t('printer.counter.title')}</div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  data-testid="printer-counter-read"
                  disabled={counterLoading}
                  onClick={() => void readCounters()}
                  style={{ padding: '5px 14px', borderRadius: 6, border: '1px solid #C8C6BF', background: '#fff', cursor: counterLoading ? 'wait' : 'pointer', fontSize: 12, color: counterLoading ? '#9CA3AF' : '#2E6E93' }}
                >
                  {counterLoading ? t('printer.counter.reading') : t('printer.counter.read')}
                </button>
                {/* 020 现场：换打印头后从这里重新计数，用来估算下次更换 */}
                <button
                  type="button"
                  data-testid="printer-counter-reset"
                  disabled={!counter || counterLoading}
                  onClick={resetCounters}
                  style={{ padding: '5px 14px', borderRadius: 6, border: '1px solid #C8C6BF', background: '#fff', cursor: !counter || counterLoading ? 'not-allowed' : 'pointer', fontSize: 12, color: !counter || counterLoading ? '#9CA3AF' : '#2E6E93' }}
                >
                  {t('printer.counter.reset')}
                </button>
              </div>
            </div>
            {!counter ? null : (
              <div style={{ marginTop: 8, display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '6px 14px', fontSize: 13, alignItems: 'baseline' }}>
                <span style={{ color: '#4B5563' }}>{t('printer.counter.meters')}</span>
                <span data-testid="printer-counter-meters">
                  {counter.meters === undefined ? t('printer.counter.unavailable') : formatMeters(counter.meters)}
                  {counter.meters !== undefined && counter.meterSource && <span style={{ marginLeft: 8, fontSize: 12, color: '#6B7280' }}>{t(`printer.counter.source.${counter.meterSource}`)}</span>}
                </span>
                <span style={{ color: '#4B5563' }}>{t('printer.counter.labels')}</span>
                <span data-testid="printer-counter-labels">
                  {counter.labels === undefined ? t('printer.counter.unavailable') : t('printer.counter.labelsValue', { labels: counter.labels.toLocaleString(language) })}
                  {counter.labels !== undefined && counter.labelSource && <span style={{ marginLeft: 8, fontSize: 12, color: '#6B7280' }}>{t(`printer.counter.source.${counter.labelSource}`)}</span>}
                </span>
                <span style={{ color: '#4B5563' }}>{t('printer.counter.local')}</span>
                <span data-testid="printer-counter-local">
                  {t('printer.counter.labelsValue', { labels: counter.local.labels.toLocaleString(language) })}
                  {counter.local.meters > 0 ? ` · ${formatMeters(counter.local.meters)}` : ''}
                </span>
                {counterBaseline && (() => {
                  const since = counterSinceReset(counter, counterBaseline)
                  return (
                    <>
                      <span style={{ color: '#4B5563' }}>{t('printer.counter.sinceReset')}</span>
                      <span data-testid="printer-counter-since">
                        {since.labels === undefined
                          ? t('printer.counter.unavailable')
                          : t('printer.counter.labelsValue', { labels: since.labels.toLocaleString(language) })}
                        {since.meters !== undefined ? ` · ${formatMeters(since.meters)}` : ''}
                        <span style={{ marginLeft: 8, fontSize: 12, color: '#6B7280' }}>
                          {t('printer.counter.resetAt', { at: new Date(counterBaseline.at).toLocaleString(language) })}
                        </span>
                        {(since.metersStale || since.labelsStale) && (
                          <div data-testid="printer-counter-since-stale" style={{ marginTop: 2, fontSize: 12, color: '#B26A00' }}>
                            {t('printer.counter.resetSourceChanged')}
                          </div>
                        )}
                      </span>
                    </>
                  )
                })()}
                {counter.notes.length > 0 && (
                  <>
                    <span />
                    <div data-testid="printer-counter-notes" style={{ color: '#B26A00', fontSize: 12, lineHeight: 1.6 }}>
                      {counter.notes.map((note) => <div key={note.key + JSON.stringify(note.params ?? {})}>{t(note.key, note.params)}</div>)}
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
          {p.driver === 'bpla' && <BplaStatusPanel printer={p} />}
          {/* 复刻版扩展：真机属性表底排只有 `确定 / 取消 / 帮助`，没有「恢复默认」；本按钮按扩展区口径保留（不静默删功能） */}
          <div data-testid="printer-extensions" style={{ marginTop: 14, border: '1px dashed #C8C6BF', borderRadius: 8, padding: '10px 12px', background: '#FAFAF8' }}>
            <button type="button" data-testid="printer-settings-reset" onClick={() => setP(defaultPrinterConfig())} style={{ padding: '7px 14px', borderRadius: 8, border: '1px solid #D5D4CD', background: '#fff', cursor: 'pointer', fontSize: 12, color: '#2E6E93' }}>
              {L('恢复默认')}
            </button>
          </div>
        </>
      </TabPanel>

      <TabPanel active={tab === 'port'}>
        <div data-testid="printer-settings-port" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {/* 加速键取真机原文 `类型(I):`（同态并排图 parity/review/cmp-printerportbox-r119.png：
              两侧「类型」都 = 蜂打打云盒）；复刻版曾写成 `类型(T)`。 */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            <FormField label={L('指令集')}>
              <select
                value={p.driver}
                onChange={(e) => {
                  const driver = e.target.value as PrinterConfig['driver']
                  set(driver === 'escpos' && !p.escposProfile
                    ? { driver, escposProfile: recommendEscPosProfile(p.model ?? p.printerName ?? '') }
                    : { driver })
                }}
                style={selStyle}
              >
                <option value="tspl">{L('TSPL（国产标签机：佳博/得力/汉印/芯烨/启锐等）')}</option>
                <option value="zpl">{L('ZPL（Zebra 及兼容机）')}</option>
                <option value="cpcl">{L('CPCL（面单/便携机）')}</option>
                <option value="escpos">{L('ESC/POS（热敏票据/标签机）')}</option>
                <option value="epl">{L('EPL2（Zebra Eltron / Argox PPLB / SNBC BPLE / Postek PPLE）')}</option>
                <option value="tpcl">{L('TPCL（Toshiba TEC）')}</option>
                <option value="pgl">{L('PGL（Printronix）')}</option>
                <option value="sato">{L('SATO（SBPL / CLNX）')}</option>
                <option value="bpla">{L('BPLA（新北洋 SNBC V1.9）')}</option>
              </select>
            </FormField>
            <FormField label={L('指令编码')}>
              <select data-testid="printer-port-encoding" value={p.port.encoding} onChange={(e) => setPort({ encoding: e.target.value as 'utf8' | 'gbk' })} style={selStyle}>
                <option value="utf8">UTF-8</option>
                <option value="gbk">GBK / GB18030</option>
              </select>
            </FormField>
{p.driver === 'escpos' && (
              <>
                <FormField label={L('ESC/POS 档案')}>
                  <select data-testid="escpos-profile" value={p.escposProfile ?? 'generic'} onChange={(e) => set({ escposProfile: e.target.value })} style={selStyle}>
                    <option value="generic">{L('通用（保守）')}</option>
                    <option value="epson-tm-t88">Epson TM-T88</option>
                    <option value="epson-tm-t82">Epson TM-T82</option>
                    <option value="xprinter-xp-58">Xprinter XP-58</option>
                  </select>
                </FormField>
                <FormField label={L('纸张宽度')}>
                  <select data-testid="escpos-paper-width" value={p.escposPaperWidthMm ?? 80} onChange={(e) => set({ escposPaperWidthMm: Number(e.target.value) as 58 | 80 })} style={selStyle}>
                    <option value={58}>58 mm</option>
                    <option value={80}>80 mm</option>
                  </select>
                </FormField>
                <FormField label={L('代码页')}>
                  <select data-testid="escpos-code-page" value={p.escposCodePage ?? 'CP437'} onChange={(e) => set({ escposCodePage: e.target.value })} style={selStyle}>
                    <option value="CP437">CP437</option>
                    <option value="CP850">CP850</option>
                    <option value="CP1252">CP1252</option>
                    <option value="CP936">{L('CP936（中文）')}</option>
                  </select>
                </FormField>
                <FormField label={L('切纸')}>
                  <select data-testid="escpos-cut" value={p.escposCut ?? 'none'} onChange={(e) => set({ escposCut: e.target.value as PrinterConfig['escposCut'] })} style={selStyle}>
                    <option value="none">{L('不切纸')}</option>
                    <option value="full">{L('全切')}</option>
                    <option value="partial">{L('半切')}</option>
                  </select>
                </FormField>
                <FormField label={L('钱箱')}>
                  <select data-testid="escpos-drawer" value={p.escposDrawer ?? 'none'} onChange={(e) => set({ escposDrawer: e.target.value as PrinterConfig['escposDrawer'] })} style={selStyle}>
                    <option value="none">{L('不触发')}</option>
                    <option value="pin2">{L('引脚 2')}</option>
                    <option value="pin5">{L('引脚 5')}</option>
                  </select>
                </FormField>
                <FormField label={L('走纸行数')}>
                  <input data-testid="escpos-feed-lines" type="number" min={0} max={10} value={p.escposFeedLines ?? 0} onChange={(e) => set({ escposFeedLines: Math.max(0, Math.min(10, parseInt(e.target.value || '0', 10))) })} style={numStyle} />
                </FormField>
              </>
            )}
            
          </div>

          <FormField label={L('类型(I):')}>
            <select data-testid="printer-port-type" value={p.port.type} onChange={(e) => changePortType(e.target.value as PortType)} style={fullStyle}>
              {PORT_TYPE_OPTIONS.filter((option) => isWindows || option.value !== 'lpt').map((option) => <option key={option.value} value={option.value}>{L(option.label)}</option>)}
              <option value="file">{L('打印到文件')}</option>
            </select>
          </FormField>
          <FormField label={t('printer.port.params')}>
            {(p.port.type === 'tcp' || p.port.type === 'cloudbox') && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {p.port.type === 'cloudbox' ? (
                  /* 真机「类型 = 蜂打打云盒」时参数区是「云盒：下拉 + 设置」按钮（probe-15-cloudbox-port.png）；
                     复刻版没有云盒发现协议，下拉里恒为「未检测到云盒」，点「设置」可手工填地址。 */
                  <>
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                      <select data-testid="printer-port-cloudbox" value={p.port.tcpHost ?? ''} onChange={(e) => setPort({ tcpHost: e.target.value || undefined })} style={{ ...fullStyle, flex: 1 }}>
                        <option value="">{L('未检测到云盒')}</option>
                        {p.port.tcpHost && <option value={p.port.tcpHost}>{L('当前配置：')}{p.port.tcpHost}</option>}
                      </select>
                      <button type="button" data-testid="printer-port-cloudbox-setup" onClick={() => setCloudBoxSetup((prev) => !prev)} style={{ ...selStyle, width: 86, cursor: 'pointer' }}>{L('设置')}</button>
                    </div>
                    {cloudBoxSetup && (
                      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                        <input data-testid="printer-port-host" aria-label={L('云盒地址')} value={p.port.tcpHost ?? ''} onChange={(e) => setPort({ tcpHost: e.target.value })} style={numStyle} placeholder={L('云盒 IP / 主机名')} />
                        <input data-testid="printer-port-number" aria-label={L('云盒端口')} type="number" min={1} max={65535} value={p.port.tcpPort ?? 9100} onChange={(e) => setPort({ tcpPort: boundedNumber(e.target.value, 9100, 1, 65535) })} style={{ ...numStyle, width: 100 }} />
                      </div>
                    )}
                  </>
                ) : (
                  /* 真机「类型 = 标准 TCP/IP 打印机端口」的参数区是 `SysIPAddress32` 四段 IP + 端口号 + 设置（probe-14）；
                     复刻版照做四段输入，另外保留「主机名」写法（真机控件只收 IP，我们允许主机名，属超集）。 */
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {tcpHostIsIpv4 ? (
                      <div style={{ display: 'flex', gap: 4, alignItems: 'center' }} data-testid="printer-port-ip">
                        {[0, 1, 2, 3].map((index) => (
                          <span key={index} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                            {index > 0 && <span style={{ color: '#6B7280' }}>.</span>}
                            <input
                              data-testid={`printer-port-ip-${index + 1}`}
                              aria-label={`${L('IP 段')} ${index + 1}`}
                              inputMode="numeric"
                              value={tcpIpSegments[index]}
                              onChange={(e) => setTcpIpSegment(index, e.target.value)}
                              style={{ ...numStyle, width: 62, textAlign: 'center' }}
                            />
                          </span>
                        ))}
                        <input data-testid="printer-port-number" aria-label={L('TCP 端口号')} type="number" min={1} max={65535} value={p.port.tcpPort ?? 9100} onChange={(e) => setPort({ tcpPort: boundedNumber(e.target.value, 9100, 1, 65535) })} style={{ ...numStyle, width: 90 }} />
                        <button type="button" data-testid="printer-port-hostname-toggle" onClick={() => setHostnameMode(true)} style={{ ...selStyle, width: 104, cursor: 'pointer' }}>{L('按主机名填写')}</button>
                      </div>
                    ) : (
                      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                        <input data-testid="printer-port-host" aria-label={L('TCP 地址')} value={p.port.tcpHost ?? ''} onChange={(e) => setPort({ tcpHost: e.target.value })} style={numStyle} placeholder="printer.local" />
                        <input data-testid="printer-port-number" aria-label={L('TCP 端口号')} type="number" min={1} max={65535} value={p.port.tcpPort ?? 9100} onChange={(e) => setPort({ tcpPort: boundedNumber(e.target.value, 9100, 1, 65535) })} style={{ ...numStyle, width: 90 }} />
                        <button type="button" data-testid="printer-port-hostname-toggle" onClick={() => setHostnameMode(false)} style={{ ...selStyle, width: 88, cursor: 'pointer' }}>{L('按 IP 填写')}</button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
            {(p.port.type === 'com' || p.port.type === 'bluetooth') && (
              <div style={{ display: 'flex', gap: 8 }}>
                <select data-testid="printer-port-com" value={p.port.comPort ?? ''} onChange={(e) => setPort({ comPort: e.target.value })} style={{ ...fullStyle, flex: 1 }} disabled={portsLoading}>
                {portsLoading && <option value="">{L('正在检测…')}</option>}
                {!portsLoading && comPorts.length === 0 && <option value="">{L('未检测到串口')}</option>}
                {p.port.comPort && !comPorts.includes(p.port.comPort) && <option value={p.port.comPort}>{L('当前配置：')}{p.port.comPort}</option>}
                {comPorts.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
                <button type="button" data-testid="printer-port-refresh" onClick={() => void refreshPorts(true)} disabled={portsLoading} style={{ ...selStyle, width: 86, cursor: portsLoading ? 'wait' : 'pointer' }}>{t('printer.port.refresh')}</button>
              </div>
            )}
            {p.port.type === 'lpt' && (
              <input data-testid="printer-port-lpt" value={p.port.lptPort ?? 'LPT1'} onChange={(e) => setPort({ lptPort: e.target.value.toUpperCase() })} style={fullStyle} placeholder="LPT1" />
            )}
            {p.port.type === 'usb' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <select data-testid="printer-port-usb" value={p.port.usbPort ?? ''} onChange={(e) => selectUsbPort(e.target.value)} style={{ ...fullStyle, flex: 1 }} disabled={portsLoading}>
                    {portsLoading && <option value="">{L('正在检测…')}</option>}
                    {!portsLoading && usbPrinterPorts.length === 0 && <option value="">{L('未检测到 USB 打印机端口')}</option>}
                    {!p.port.usbPort && usbPrinterPorts.length > 0 && <option value="">{L('请选择 USB 打印机端口')}</option>}
                    {p.port.usbPort && !usbPrinterPorts.includes(p.port.usbPort) && <option value={p.port.usbPort}>{L('当前配置：')}{p.port.usbPort}</option>}
                    {usbPrinterPorts.map((item) => <option key={item} value={item}>{item}</option>)}
                  </select>
                  <button type="button" data-testid="printer-port-refresh-usb" onClick={() => void refreshPorts(true)} disabled={portsLoading} style={{ ...selStyle, width: 106, cursor: portsLoading ? 'wait' : 'pointer' }}>{t('printer.port.refreshUsb')}</button>
                </div>
                {usbQueueStatus.kind !== 'idle' && usbQueueStatus.port === (p.port.usbPort ?? '') && (
                  <div
                    data-testid="printer-port-usb-queue-status"
                    role="status"
                    style={{ fontSize: 12, color: usbQueueStatus.kind === 'failed' ? '#B42318' : '#4B5563' }}
                  >
                    {usbQueueStatus.kind === 'creating' && t('printer.port.queueCreating')}
                    {usbQueueStatus.kind === 'created' && t('printer.port.queueCreated', { queue: usbQueueStatus.queue ?? usbQueueStatus.port })}
                    {usbQueueStatus.kind === 'reused' && t('printer.port.queueReused', { queue: usbQueueStatus.queue ?? usbQueueStatus.port })}
                    {usbQueueStatus.kind === 'failed' && t('printer.port.queueFailed', { message: usbQueueStatus.message || t('error.printerQueue') })}
                  </div>
                )}
              </div>
            )}
            {p.port.type === 'driver' && (
              <div data-testid="printer-port-driver-printer" style={{ ...fullStyle, padding: '7px 10px', background: '#F7F6F3' }}>
                {p.printerName || t('printer.pref.systemDefault')}
              </div>
            )}
          </FormField>
          {(p.port.type === 'com' || p.port.type === 'bluetooth') && (
            <>
              {/* 真机「端口」页串行端口的 5 项参数：速率(B) / 数据位(D) / 奇偶检验(P) / 停止位(S) / 流控制(F) */}
              <FormField label={L('速率(B)')}>
                <select data-testid="printer-port-baud" value={p.port.baudRate ?? SERIAL_DEFAULT_BAUD_RATE} onChange={(e) => setPort({ baudRate: parseInt(e.target.value, 10) })} style={fullStyle}>
                  {SERIAL_BAUD_RATES.map((rate) => <option key={rate} value={rate}>{rate}</option>)}
                </select>
              </FormField>
              <FormField label={L('数据位(D)')}>
                <select data-testid="printer-port-databits" value={p.port.dataBits ?? 8} onChange={(e) => setPort({ dataBits: Number(e.target.value) === 7 ? 7 : 8 })} style={fullStyle}>
                  {SERIAL_DATA_BITS.map((bits) => <option key={bits} value={bits}>{bits}</option>)}
                </select>
              </FormField>
              <FormField label={L('奇偶检验(P)')}>
                <select data-testid="printer-port-parity" value={p.port.parity ?? 'none'} onChange={(e) => setPort({ parity: e.target.value as PortConfig['parity'] })} style={fullStyle}>
                  {SERIAL_PARITY_OPTIONS.map((option) => <option key={option.value} value={option.value}>{L(option.label)}</option>)}
                </select>
              </FormField>
              <FormField label={L('停止位(S)')}>
                <select data-testid="printer-port-stopbits" value={p.port.stopBits ?? 'one'} onChange={(e) => setPort({ stopBits: e.target.value as PortConfig['stopBits'] })} style={fullStyle}>
                  {SERIAL_STOP_BITS_OPTIONS.map((option) => <option key={option.value} value={option.value}>{L(option.label)}</option>)}
                </select>
              </FormField>
              <FormField label={L('流控制(F)')}>
                <select data-testid="printer-port-flow" value={p.port.flowControl ?? 'none'} onChange={(e) => setPort({ flowControl: e.target.value as PortConfig['flowControl'] })} style={fullStyle}>
                  {SERIAL_FLOW_OPTIONS.map((option) => <option key={option.value} value={option.value}>{L(option.label)}</option>)}
                </select>
              </FormField>
            </>
          )}
          {/* 复刻版扩展：真机该页（及 MaxLabel「标签格式设置」四页）都没有「指令编码」——round-121 取证
              （r121-lfs-printer-page.txt 全页无「编码」；probe-15-cloudbox-port.png 端口页也无） */}
          <FormField label={L('分辨率 (DPI)')}>
            <select data-testid="printer-pref-dpi" value={p.dpi} onChange={(e) => set({ dpi: parseInt(e.target.value, 10) })} style={fullStyle}>
              <option value={203}>203 dpi</option>
              <option value={300}>300 dpi</option>
              <option value={600}>600 dpi</option>
            </select>
          </FormField>
          {portErrorText && <div data-testid="printer-port-error" role="alert" style={{ color: '#B42318', fontSize: 12, padding: '8px 10px', borderRadius: 6, background: '#FEF3F2' }}>{portErrorText}</div>}
        </div>
      </TabPanel>

      <TabPanel active={tab === 'cmd'}>
        <>
<div data-testid="printer-custom-command-section">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <FormField label={L('打印机参数命令（作业开始前发送）')}>
              <textarea value={p.preCmd ?? ''} onChange={(e) => set({ preCmd: e.target.value })} style={txtStyle} placeholder={L('例如 TSPL：\nSIZE 60 mm,40 mm\nGAP 2 mm,0 mm\nDENSITY 8\nSPEED 4')} />
            </FormField>
            <FormField label={L('标签内容命令（每张标签内容前发送）')}>
              <textarea value={p.contentCmd ?? ''} onChange={(e) => set({ contentCmd: e.target.value })} style={txtStyle} placeholder={L('例如：\n// 每张标签前的固定命令')} />
            </FormField>
            <FormField label={L('打印后处理命令（作业结束后发送）')}>
              <textarea value={p.postCmd ?? ''} onChange={(e) => set({ postCmd: e.target.value })} style={txtStyle} placeholder={L('例如 TSPL：\nCUT ON')} />
            </FormField>
          </div>
          </div>

        </>
      </TabPanel>

      <TabPanel active={tab === 'tools'}>
        <div data-testid="printer-settings-tools" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ fontSize: 13, fontWeight: 600, color: '#1A1B1C' }}>{L('常用')}</div>
          <FormField label={L('操作')}>
            <select data-testid="printer-tools-action" value={toolAction} onChange={(e) => setToolAction(e.target.value as 'send-command' | 'send-file')} style={fullStyle}>
              <option value="send-command">{L('发送打印机命令')}</option>
              <option value="send-file">{L('发送文件到打印机')}</option>
            </select>
          </FormField>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
            <button
              type="button"
              data-testid="printer-tools-selftest"
              onClick={() => void runSelfTest()}
              disabled={toolRunning}
              style={{ padding: '9px 20px', borderRadius: 8, border: '1px solid #D5D4CD', background: toolRunning ? '#F3F2EE' : '#fff', color: toolRunning ? '#9CA3AF' : '#2E6E93', cursor: toolRunning ? 'wait' : 'pointer', fontSize: 13, fontFamily: 'inherit' }}
            >
              {L('打印自检页')}
            </button>
            <button
              type="button"
              data-testid="printer-tools-run"
              onClick={() => void runTool()}
              disabled={toolRunning}
              style={{ padding: '9px 30px', borderRadius: 8, border: '1px solid #2E6E93', background: toolRunning ? '#A8B8C1' : '#2E6E93', color: '#fff', cursor: toolRunning ? 'wait' : 'pointer', fontSize: 13, fontFamily: 'inherit' }}
            >
              {L('执行')}
            </button>
          </div>
          {toolAction === 'send-command' ? (
            <FormField label={L('打印机命令')}>
              <textarea data-testid="printer-tools-command" value={toolCommand} onChange={(e) => setToolCommand(e.target.value)} style={txtStyle} placeholder="SIZE 100 mm,150 mm" />
            </FormField>
          ) : (
            <FormField label={L('文件')}>
              <div style={{ display: 'flex', gap: 8 }}>
                <input data-testid="printer-tools-file" value={toolFilePath} onChange={(e) => setToolFilePath(e.target.value)} style={{ ...selStyle, flex: 1 }} placeholder="D:\\print\\label.prn" />
                <button type="button" data-testid="printer-tools-browse" onClick={() => void pickToolFile()} style={{ ...selStyle, width: 96, cursor: 'pointer' }}>{L('选择文件…')}</button>
              </div>
            </FormField>
          )}
          <div data-testid="printer-tools-output" style={{ minHeight: 160, maxHeight: 220, overflow: 'auto', border: '1px solid #D5D4CD', background: '#fff', padding: 8, fontFamily: 'Consolas, monospace', fontSize: 12, whiteSpace: 'pre-wrap', color: '#1A1B1C' }}>
            {toolOutput.length ? toolOutput.join('\n') : ''}
          </div>
        </div>
      </TabPanel>
      </TabPanels>
    </Modal>
  )
}

export type CommandSet = 'tspl' | 'zpl' | 'cpcl' | 'escpos' | 'epl' | 'tpcl' | 'pgl' | 'sato' | 'bpla'

/** 原版 LabelShop 支持的语言族；同族机型复用对应引擎。 */
export type PrinterLanguageFamily = 'tspl' | 'zpl' | 'cpcl' | 'escpos' | 'epl' | 'tpcl' | 'pgl' | 'sato' | 'bpla' | 'other'

/**
 * 从机型名/型号段识别原版指令语言族。
 * 同族兼容关系（用于复用现有适配器）：
 *   ZPL 系：ZPL、GPLZ（佳博）、BPLZ（新北洋）、APLZ（雷丹）、SPLZ（实达）、JPL（济强）、EZPL（科诚）
 *   TSPL 系：TSPL、GPL、PPLA（立象）、APL（雷丹）、MTPL（美松）、CLP（映美）、AMD
 *   BPLA：新北洋 BPLA（独立指令语言，不是 TSPL；记录/坐标/条码代号均不同）
 *   EPL 系：EPL、PPLB（立象）、BPLE（新北洋）、PPLE（博思得）
 *   ESC/POS：ESCPOS、POS-58/80
 *   TPCL：TPCL（东芝泰格）
 *   PGL：PGL（普印力，Printronix Graphics Language）
 *   SATO：SATO、CLNX、SBPL（佐藤）
 */
export function printerLanguageFamily(text: string): PrinterLanguageFamily {
  const token = (text ?? '').toUpperCase()
  if (/\bESCPOS\b|\bPOS-?\d+\b/.test(token)) return 'escpos'
  if (/\bCPCL\b/.test(token)) return 'cpcl'
  if (/\b(ZPL|GPLZ|BPLZ|APLZ|SPLZ|EZPL|JPL)\b/.test(token)) return 'zpl'
  if (/\b(EPL|PPLB|BPLE|PPLE)\b/.test(token)) return 'epl'
  if (/\bTPCL\b/.test(token)) return 'tpcl'
  if (/\bPGL\b/.test(token)) return 'pgl'
  if (/\b(SATO|CLNX|SBPL)\b/.test(token)) return 'sato'
  // 新北洋 BPLA 是独立指令语言；不能再按 TSPL 输出（记录格式/坐标/条码代号都不同）。
  if (/\bBPLA\b/.test(token)) return 'bpla'
  // 新北洋 BTP-L630 是 TSPL/CPCL 机型（官方资料与经销商规格均列 TSPL/CPCL，不支持 BPLA）。
  if (/\bBTP-?L630\b/.test(token)) return 'tspl'
  if (/\b(TSPL|GPL|PPLA|APL|MTPL|CLP|AMD|RFID|FINGERPRINT)\b/.test(token)) return 'tspl'
  // 只写品牌、不带指令集型号的打印机名（现场模板常见）：Zenpert/TSC 都是 TSPL 系。
  if (/\b(ZENPERT|TSC)\b/.test(token)) return 'tspl'
  return 'other'
}

/** 可直接复用现有引擎的语言族；尚未实现的返回 undefined（调用方负责告警）。 */
export function commandSetForLanguageFamily(family: PrinterLanguageFamily): CommandSet | undefined {
  if (family === 'other') return undefined
  return family
}
export type EscPosPaperWidthMm = 58 | 80
export type EscPosCut = 'none' | 'full' | 'partial'
export type EscPosDrawer = 'none' | 'pin2' | 'pin5'
export type PortType = 'driver' | 'file' | 'tcp' | 'com' | 'lpt' | 'usb' | 'bluetooth' | 'cloudbox'

export const COMMON_BAUD_RATES = [9600, 19200, 38400, 57600, 115200] as const

/**
 * 「打印机属性 → 端口 → 串行端口(COM)」的五个参数，选项与默认值逐项照抄真机
 * `parity/reference/labelshop/probe-18-com-port-combos.txt`：
 *   速率(B) 15 档（默认 9600）、数据位(D) 7/8（默认 8）、奇偶检验(P) 无/奇/偶/标志/空格（默认 无）、
 *   停止位(S) 1/1.5/2（默认 1）、流控制(F) 无/硬件（RTS/CTS）/软件（XON/XOFF）（默认 无）。
 */
export const SERIAL_BAUD_RATES = [1200, 2400, 4800, 9600, 19200, 38400, 57600, 115200, 128000, 153600, 230400, 460800, 921600, 1500000, 2000000] as const
export const SERIAL_DEFAULT_BAUD_RATE = 9600
export const SERIAL_DATA_BITS = [7, 8] as const
export const SERIAL_PARITY_OPTIONS = [
  { value: 'none', label: '无' },
  { value: 'odd', label: '奇' },
  { value: 'even', label: '偶' },
  { value: 'mark', label: '标志' },
  { value: 'space', label: '空格' }
] as const
export const SERIAL_STOP_BITS_OPTIONS = [
  { value: 'one', label: '1' },
  { value: 'onePointFive', label: '1.5' },
  { value: 'two', label: '2' }
] as const
export const SERIAL_FLOW_OPTIONS = [
  { value: 'none', label: '无' },
  { value: 'rtsCts', label: '硬件（RTS/CTS）' },
  { value: 'xonXoff', label: '软件（XON/XOFF）' }
] as const
export type SerialParity = (typeof SERIAL_PARITY_OPTIONS)[number]['value']
export type SerialStopBits = (typeof SERIAL_STOP_BITS_OPTIONS)[number]['value']
export type SerialFlowControl = (typeof SERIAL_FLOW_OPTIONS)[number]['value']

/**
 * 「打印机属性 → 端口 → 类型」下拉的全部取值与文字 —— 逐项照抄真机
 * `parity/reference/labelshop/probe-14-printer-props-combos.txt`（`<打印机名> 属性` 对话框，
 * 类型下拉 7 项：打印机端口(LPT) / 串行端口(COM) / 标准 TCP/IP 打印机端口 / USB 打印机端口 /
 * 蓝牙 / 蜂打打云盒 / 打印机驱动程序端口）。
 */
export const PORT_TYPE_OPTIONS: ReadonlyArray<{ value: PortType; label: string }> = [
  { value: 'lpt', label: '打印机端口(LPT)' },
  { value: 'com', label: '串行端口(COM)' },
  { value: 'tcp', label: '标准 TCP/IP 打印机端口' },
  { value: 'usb', label: 'USB 打印机端口' },
  { value: 'bluetooth', label: '蓝牙' },
  { value: 'cloudbox', label: '蜂打打云盒' },
  { value: 'driver', label: '打印机驱动程序端口' }
]

/** 真机「端口(O)」下拉里 USB 端口的显示格式：`USB001 (Gprinter GP-1324D)`（设备名折叠多余空格）。 */
export function formatUsbPrinterPort(portName: string, deviceName: string): string {
  const port = portName.trim()
  const device = deviceName.replace(/\s+/g, ' ').trim()
  return device ? `${port} (${device})` : port
}

/**
 * 从 `USB001 (Gprinter GP-1324D)` 里取出端口名 `USB001`。
 * 复刻版没有内置驱动，USB 指令输出要靠 Windows 打印后台（spooler）：先按端口名找到打印队列，再 raw 写入。
 */
export function usbPortName(label: string | undefined): string {
  const value = (label ?? '').trim()
  if (!value) return ''
  const matched = /^([A-Za-z0-9_.-]+)/.exec(value)
  return matched ? matched[1].toUpperCase() : ''
}

/**
 * 应用为 USB 直连创建的内部打印队列名（`MaxLabel <提示> (USB006)`）→ USB 端口。
 * 这种队列只用 Generic / Text Only 驱动做 RAW 通道，不能当普通 Windows 驱动队列去 GDI/Chromium 打印。
 */
export function managedPrinterQueuePort(name: string | undefined): string | undefined {
  const matched = /^MaxLabel .+\((USB[0-9]+)\)$/i.exec(String(name ?? '').trim())
  return matched ? matched[1].toUpperCase() : undefined
}

/** 内部队列名里的打印机提示（`MaxLabel XPrinter TSPL-N (203 dpi) (USB006)` → `XPrinter TSPL-N (203 dpi)`）。 */
export function managedPrinterQueueHint(name: string | undefined): string {
  const matched = /^MaxLabel (.+) \(USB[0-9]+\)$/i.exec(String(name ?? '').trim())
  return matched ? matched[1].trim() : ''
}

/**
 * Windows 上可用于 RAW 直连的打印队列端口名。
 *
 * 除 USB001 外，部分厂商驱动会注册自己的 USB 端口（例如新北洋 BTP-L630 的
 * `BYUSBC_BTP-L630_1`）。这类端口同样能按 PortName 找到打印队列并 RAW 写入；
 * 带冒号的保留端口（COM1: / LPT1: / FILE: / PORTPROMPT:）与 WSD 网络端口排除。
 */
export function isRawPrinterPortName(value: string | undefined): boolean {
  const name = (value ?? '').trim()
  if (!name || /^WSD-/i.test(name)) return false
  // 串口/并口端口不是 USB RAW 队列端口；带冒号或不带冒号都排除。
  if (/^(?:COM|LPT)\d+$/i.test(name)) return false
  return /^[A-Za-z0-9_.-]+$/.test(name)
}

export interface PortConfig {
  type: PortType
  /** Parallel printer device, e.g. LPT1. */
  lptPort?: string
  tcpHost?: string
  tcpPort?: number
  comPort?: string
  /** USB 打印机端口，形如 `USB001 (Gprinter GP-1324D)`（真机属性对话框的「端口(O)」）。 */
  usbPort?: string
  baudRate?: number
  /** 串行端口参数（真机「端口」页 COM 类型的 5 项），缺省即真机默认值。 */
  dataBits?: 7 | 8
  parity?: SerialParity
  stopBits?: SerialStopBits
  flowControl?: SerialFlowControl
  encoding: 'utf8' | 'gbk'
}

export interface NewLabelPrinterSource {
  /** 选中的 Windows 打印机名；内置驱动打印机（软件自带条目）不传。 */
  systemPrinterName?: string
  /** 该 Windows 打印机在系统里的端口名，例如 USB001。 */
  queuePort?: string
}

/**
 * 新建标签时的默认端口。
 *
 * 「默认打印方式」决定走驱动还是指令直连：直连模式下，USB 队列上的系统打印机默认用 USB RAW
 * （`writeRawToWindowsQueue`，静默、不弹对话框，打印机内建字体也能用）；已配置好的 TCP / COM
 * 端口保持不动。内置驱动打印机没有 Windows 队列，端口由它自己的配置决定，不被模式覆盖。
 */
export function defaultNewLabelPort(
  mode: 'driver' | 'command',
  savedPort: PortConfig,
  source: NewLabelPrinterSource = {}
): PortConfig {
  const systemName = source.systemPrinterName?.trim() ?? ''
  // 没有系统打印机名 = 内置驱动打印机 / 还没选打印机，沿用原配置。
  if (!systemName) return savedPort
  if (mode === 'driver') return { ...savedPort, type: 'driver' }
  const queuePort = source.queuePort?.trim() ?? ''
  // 厂商自注册的 USB 端口（BYUSBC_*）与 USB001 一样可用于 RAW 直连。
  const usbPort = /^(?:USB[0-9]+|BYUSB[A-Za-z0-9_.-]*)$/i.test(queuePort) ? formatUsbPrinterPort(queuePort, systemName) : ''
  if (usbPort && (savedPort.type === 'driver' || savedPort.type === 'file' || savedPort.type === 'usb')) {
    return { ...savedPort, type: 'usb', usbPort }
  }
  if (savedPort.type !== 'driver' && savedPort.type !== 'file') return savedPort
  return { ...savedPort, type: 'file' }
}

/**
 * Validate the fields that are meaningful for a 原版 output port.
 * Keeping this in the shared domain lets the editor and the IPC boundary
 * present the same rules instead of accepting a value in one place and
 * rejecting it only when a job is already being sent.
 */
export function portConfigError(port: PortConfig): string | undefined {
  if (port.type === 'tcp' || port.type === 'cloudbox') {
    const host = port.tcpHost?.trim() ?? ''
    // 真机「端口」页选「蜂打打云盒」时，下拉内容就是发现结果：没发现云盒时显示「未检测到云盒」，
    // 页面**没有任何报错**，底排「确定」照样可用（同态并排图 parity/review/cmp-printerportbox-r119.png）。
    // 所以空主机名对云盒是正常态，不是校验失败——复刻版此前拿它当阻断错误（红字 + 禁用「保存」）属过度校验。
    // 主机名**格式**错了仍报错；标准 TCP/IP 端口本来就要求填地址，规则不变。
    // 真的拿空地址去打印时，发送链路会给「TCP 端口未配置主机 / IP 或端口号」这条更准确的提示
    // （见 main/printing/commandTransport.ts sendCommand），不会静默失败。
    if (port.type === 'tcp' && !host) return 'TCP 地址不能为空'
    if (host && !/^(?:\[[0-9a-f:]+\]|[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?)$/i.test(host)) return 'TCP 地址格式无效'
    const tcpPort = port.tcpPort ?? 9100
    if (!Number.isInteger(tcpPort) || tcpPort < 1 || tcpPort > 65535) return 'TCP 端口超出范围（1-65535）'
  }
  if (port.type === 'com' || port.type === 'bluetooth') {
    if (!/^COM[1-9][0-9]*$/i.test(port.comPort?.trim() ?? '')) return '请选择有效的串口（例如 COM3）'
    const baudRate = port.baudRate ?? SERIAL_DEFAULT_BAUD_RATE
    if (!Number.isInteger(baudRate) || baudRate < 300 || baudRate > 4000000) return '波特率超出范围（300-4000000）'
    if (port.dataBits !== undefined && port.dataBits !== 7 && port.dataBits !== 8) return '数据位只能是 7 或 8'
    if (port.stopBits !== undefined && !['one', 'onePointFive', 'two'].includes(port.stopBits)) return '停止位只能是 1 / 1.5 / 2'
    if (port.parity !== undefined && !['none', 'odd', 'even', 'mark', 'space'].includes(port.parity)) return '奇偶检验取值无效'
    if (port.flowControl !== undefined && !['none', 'rtsCts', 'xonXoff'].includes(port.flowControl)) return '流控制取值无效'
  }
  if (port.type === 'lpt' && !/^LPT[1-9][0-9]*$/i.test(port.lptPort?.trim() || 'LPT1')) return 'LPT 端口名称无效（例如 LPT1）'
  if (port.type === 'usb' && !(port.usbPort?.trim())) return '请选择 USB 打印机端口（可点「刷新USB端口」重新枚举）'
  return undefined
}

export interface PrinterConfig {
  driver: CommandSet
  /** 可选的机型/固件能力档案；generic 表示只按协议标准判断。 */
  profile?: string
  model?: string
  firmware?: string
  dpi: number
  speed: number
  density: number
  printMode: 'default' | 'thermal' | 'transfer'
  labelType: 'default' | 'gap' | 'continuous' | 'mark'
  /** Gap or black mark size and extra feed distance used by TSPL. */
  mediaSensorSizeMm?: number
  mediaSensorOffsetMm?: number
  /**
   * TSPL 软件 180° 旋转：部分克隆机（如 BTP-L630）`DIRECTION 1` 会空走纸，
   * 只能用 `DIRECTION 0` + 整页位图旋转 180° 补偿。
   */
  rotate180?: boolean
  /** TSPL 整页水平/垂直微调（毫米），通过 SHIFT 指令发送；用于补偿纸路/打印头原点偏差。 */
  shiftXMm?: number
  shiftYMm?: number
  topOffsetMm: number
  mediaHandle: 'tear' | 'peel' | 'cut' | 'none'
  backfeedMm: number
  /** ESC/POS profile id; unknown ids fall back to the conservative generic profile. */
  escposProfile?: string
  escposPaperWidthMm?: EscPosPaperWidthMm
  escposCodePage?: string
  escposCut?: EscPosCut
  escposDrawer?: EscPosDrawer
  escposFeedLines?: number
  preCmd?: string
  contentCmd?: string
  postCmd?: string
  saveAsDefault?: boolean
  port: PortConfig
  /** Target Windows printer stored with the template, matching the original app's
   * printer binding. Only used when port.type === 'driver'. */
  printerName?: string
}

export function defaultPrinterConfig(): PrinterConfig {
  return {
    driver: 'tspl',
    dpi: 203,
    speed: 4,
    density: 8,
    printMode: 'thermal',
    labelType: 'gap',
    topOffsetMm: 0,
    mediaHandle: 'tear',
    backfeedMm: 0,
    port: { type: 'driver', encoding: 'utf8' }
  }
}

export type DbDriver = 'sqlserver' | 'mysql' | 'sqlite' | 'dsn'

export interface DbConnectionConfig {
  id: string
  name: string
  driver: DbDriver
  /** SQL Server authentication mode; Windows integrated auth is the default. */
  authMode?: 'windows' | 'sql'
  dsn?: string
  server?: string
  database?: string
  user?: string
  password?: string
  filePath?: string
  timeoutSec?: number
  datasetName?: string
  tableName?: string
  autoRefresh?: boolean
  sql?: string
  /** 导入生成的单个标签使用数据条数（原版导入数据库选项），默认 1。 */
  recordsPerLabel?: number
}

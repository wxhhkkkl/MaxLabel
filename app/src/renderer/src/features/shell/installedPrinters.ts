import type { PrinterCatalogEntry } from '../../../../shared/domain/printerCatalog.generated'
import { PRINTER_CATALOG_ALL, PRINTER_CATALOG_DEFAULTS } from '../../../../shared/domain/printerCatalog.supplement'
import type { CommandSet, PrinterConfig } from '../../../../shared/domain/printer'
import { commandSetForLanguageFamily, defaultPrinterConfig, printerLanguageFamily } from '../../../../shared/domain/printer'

/**
 * 「安装 内置驱动打印机」装出来的打印机（真机取证 `parity/reference/labelshop/probe-07-install-printer.png`
 * 与 `probe-08-install-list.txt`）：它们是原版自带的软件打印机条目（品牌 + 型号/指令集 + 分辨率），
 * 安装在软件里而不是 Windows 里，装完后会出现在「选择标签格式」页的「打印机」下拉里，
 * 并且把标签格式目录切到**卷筒标签**（品牌名带「 (卷筒标签)」）。
 *
 * 这里只做两件事：记住装了哪些条目（顺序 = 安装顺序），以及把条目翻译成打印用的 PrinterConfig。
 */
export const INSTALLED_PRINTERS_STORAGE_KEY = 'maxlabel.installedPrinters'

/** 下拉里用来区分「内置驱动打印机」与「Windows 打印机」的取值前缀。 */
export const BUILTIN_PRINTER_PREFIX = 'ls:'

export function builtInPrinterValue(id: string): string {
  return BUILTIN_PRINTER_PREFIX + id
}

export function parseBuiltInPrinterValue(value: string): string | null {
  return value.startsWith(BUILTIN_PRINTER_PREFIX) ? value.slice(BUILTIN_PRINTER_PREFIX.length) : null
}

export function builtInPrinterById(id: string): PrinterCatalogEntry | undefined {
  return PRINTER_CATALOG_ALL.find((entry) => entry.id === id)
}

export function readInstalledPrinterIds(): string[] {
  try {
    const raw = localStorage.getItem(INSTALLED_PRINTERS_STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    // 目录换代后可能留下无效 id：读的时候顺手过滤，避免下拉出现空条目。
    return parsed.filter((id): id is string => typeof id === 'string' && PRINTER_CATALOG_ALL.some((entry) => entry.id === id))
  } catch {
    return []
  }
}

export function writeInstalledPrinterIds(ids: string[]): void {
  try {
    localStorage.setItem(INSTALLED_PRINTERS_STORAGE_KEY, JSON.stringify([...new Set(ids)]))
  } catch {
    // 偏好项写不进去不应影响其它流程。
  }
}

/** 已安装的 内置驱动打印机（按安装顺序；真机里它们排在下拉的系统打印机之前）。 */
export function installedBuiltInPrinters(): PrinterCatalogEntry[] {
  return readInstalledPrinterIds()
    .map((id) => builtInPrinterById(id))
    .filter((entry): entry is PrinterCatalogEntry => Boolean(entry))
}

export function installBuiltInPrinter(id: string): string[] {
  if (!builtInPrinterById(id)) return readInstalledPrinterIds()
  const next = [...readInstalledPrinterIds(), id]
  writeInstalledPrinterIds(next)
  return readInstalledPrinterIds()
}

export function removeBuiltInPrinter(id: string): string[] {
  const next = readInstalledPrinterIds().filter((item) => item !== id)
  writeInstalledPrinterIds(next)
  return readInstalledPrinterIds()
}

/**
 * 「选择标签格式」页打印机下拉的初值。
 *
 * 只在本机**当前装着的**打印机里挑：偏好里记着的名字如果已经被卸载，就当作没有偏好，
 * 退回到第一台可用打印机，而不是把卸载掉的打印机当成「已保存打印机」再显示一次
 * （015 现场反馈）。
 */
export function pickInitialPrinterValue(
  builtInPrinters: Array<{ id: string; name: string }>,
  systemPrinterNames: string[],
  savedName: string
): string {
  const saved = savedName.trim()
  if (saved) {
    const catalogEntry = builtInPrinters.find((entry) => entry.name === saved)
    if (catalogEntry) return builtInPrinterValue(catalogEntry.id)
    if (systemPrinterNames.includes(saved)) return saved
  }
  if (builtInPrinters[0]) return builtInPrinterValue(builtInPrinters[0].id)
  return systemPrinterNames[0] ?? ''
}

/**
 * 真机列表里的型号段就是该品牌的原生指令集（GPLZ/TSPL/PPLA/CLNX…）。
 * 同族机型复用现有引擎；无法识别的型号先按 TSPL 兜底（打印链路会给出告警）。
 */
export function commandSetOfCatalogEntry(entry: PrinterCatalogEntry): CommandSet {
  const family = printerLanguageFamily(`${entry.model} ${entry.commandSet}`)
  return commandSetForLanguageFamily(family) ?? 'tspl'
}

/** 打印机品牌（用于字体页按品牌列出内建字库，对标 LabelShop 的按机型过滤）。 */
const PRINTER_BRAND_ALIASES: Array<[RegExp, string]> = [
  [/zebra|斑马/i, 'Zebra'],
  [/zenpert|\btsc\b/i, 'TSC'],
  [/toshiba|\btec\b|东芝/i, 'TOSHIBA-TEC'],
  [/gprinter|佳博/i, 'Gprinter'],
  [/xprinter|芯烨/i, 'XPrinter'],
  [/hprt|汉印/i, 'HPRT'],
  [/sato|clnx|佐藤/i, 'SATO'],
  [/argox|立象/i, 'Argox'],
  [/godex|科诚|ezpl/i, 'GoDEX'],
  [/postek|博思得|pple/i, 'Postek'],
  [/snbc|新北洋|bpla|bple|bplz/i, 'SNBC'],
  [/jqtek|济强|\bjpl\b/i, 'JQTEK'],
  [/zicox|芝柯/i, 'ZICOX'],
  [/aiyin|爱印互联/i, 'AIYIN'],
  [/\bizm\b|映之美/i, 'iZM'],
  [/rego|瑞工/i, 'REGO'],
  [/weiting|维庭/i, 'Weiting'],
  [/qirui|iprt|启锐/i, 'QIRUI'],
  [/leden|雷丹|\bapl\b/i, 'Leden'],
  [/sprt|斯普瑞特/i, 'SPRT'],
  [/\brta\b|rongta|容大/i, 'RTA'],
  [/\bzj\b|资江|ziji/i, 'ZJ'],
  [/printronix|普印力|\bpgl\b/i, 'Printronix']
]

export function printerBrandOf(printer: Pick<PrinterConfig, 'profile' | 'model' | 'printerName'>): string | undefined {
  const text = `${printer.profile ?? ''} ${printer.model ?? ''} ${printer.printerName ?? ''}`.trim()
  if (!text) return undefined
  for (const [pattern, brand] of PRINTER_BRAND_ALIASES) {
    if (pattern.test(text)) return brand
  }
  return undefined
}

/** 把已安装的 内置驱动打印机翻译成打印链路用的 PrinterConfig（分辨率/指令集/型号随条目走）。 */
export function configFromCatalogEntry(entry: PrinterCatalogEntry, base: PrinterConfig = defaultPrinterConfig(), usbPort?: string): PrinterConfig {
  return {
    ...base,
    ...(PRINTER_CATALOG_DEFAULTS[entry.id] ?? {}),
    driver: commandSetOfCatalogEntry(entry),
    dpi: entry.dpi || base.dpi,
    model: entry.model,
    profile: entry.brand,
    printerName: entry.name,
    // 真机默认端口 = USB 打印机端口（帮助 print_printer_cfg_port.html「打印输出端口类型默认为USB打印机端口」；
    // 真机 `Gprinter GPL-N (203 dpi) 属性 → 端口` 也确实是 类型=USB、端口(O)=USB001 (Gprinter GP-1324D)）。
    // 没有明确传入端口时必须清空：否则会沿用上一台打印机的 USB001，把 BTP-L630 的作业
    // 发进 Zenpert/HPRT 队列（现场「发送成功但打印机不动」）。
    port: { ...base.port, type: 'usb', usbPort: usbPort ?? undefined }
  }
}

/**
 * 指令集/语言族名称，不是可区分的机型号。
 *
 * 目录里很多机型的 `model` 就是指令集（XPrinter TSPL-N 的 model = "TSPL"），
 * 它不是设备标识；拿它去 `includes` 会把「HPRT TSPL-N」等别家队列误认成同一台。
 */
const GENERIC_MODEL_TOKENS = new Set([
  'TSPL', 'ZPL', 'CPCL', 'EZPL', 'EPL', 'ESCPOS',
  'GPL', 'GPLZ', 'BPLZ', 'APLZ', 'SPLZ', 'JPL',
  'PPLA', 'PPLB', 'PPLE', 'BPLE', 'BPLA', 'APL', 'MTPL', 'CLP', 'AMD',
  'RFID', 'FINGERPRINT', 'TPCL', 'PGL', 'SATO', 'CLNX', 'SBPL'
])

/**
 * 在已枚举的打印队列里找与该机型匹配的 USB 端口。
 * 例如 SNBC BTP-L630 → `BYUSBC_BTP-L630_1 (BTP-L630(U)1)`。
 * 找不到就返回 undefined，由用户手动选，绝不拿列表第一项顶替。
 */
export function usbPortForCatalogEntry(entry: Pick<PrinterCatalogEntry, 'model' | 'name' | 'brand'>, ports: readonly string[]): string | undefined {
  const lower = (value: string) => value.trim().toLowerCase()
  const model = GENERIC_MODEL_TOKENS.has(entry.model.trim().toUpperCase()) ? '' : lower(entry.model)
  const name = lower(entry.name)
  const shortName = lower(entry.name.replace(/\s*\([^)]*\)\s*$/, ''))
  const brand = lower(entry.brand)
  let best: { port: string; score: number } | undefined
  for (const port of ports) {
    const value = port.toLowerCase()
    const score = model && value.includes(model) ? 3
      : (name && value.includes(name)) || (shortName && value.includes(shortName)) ? 2
        : brand && value.includes(brand) ? 1
          : 0
    if (score > 0 && (!best || score > best.score)) best = { port, score }
  }
  return best?.port
}

/**
 * 当前文档绑定的打印机是不是「内置驱动打印机」（安装打印机装出来的那些，即原版的**内置驱动**）。
 *
 * 真机实测（`parity/reference/labelshop/probe-19-filemenu.png` vs `probe-20-filemenu-sheet.png`）：
 * 卷筒文档用 `Gprinter GPL-N (203 dpi)`（内置驱动）时，文件菜单里的**「打印预览(V)」是灰的**；
 * 换成 `Microsoft Print to PDF`（Windows 驱动端口）后同一项可用。这与帮助
 * `print_preview.html` 的「内置驱动打印机内置驱动不支持打印预览」一致。
 */
export function isBuiltInPrinter(printer: PrinterConfig | undefined | null): boolean {
  const name = printer?.printerName?.trim()
  if (!name) return false
  return installedBuiltInPrinters().some((entry) => entry.name === name)
}

/**
 * 常见**平张页式/虚拟打印机**的品牌与型号特征。
 *
 * 默认口径是「卷筒」：只有明确识别为页式打印机（激光/喷墨/PDF/虚拟打印）时才判平张；
 * 认不出的名称一律按卷筒，避免新装的标签机被默认成 A4。同品牌同时有卷筒系列的，
 * 只匹配页式系列：Brother HL/MFC/DCP（QL/TD 是标签机）、EPSON L/ET/WF/XP/SC/ST
 * （TM 是票据卷筒）、TOSHIBA e-STUDIO（B-EX/B-SA 是标签机）。
 */
const SHEET_PRINTER_PATTERN = /(\bhp\b|hp\d|惠普|laserjet|officejet|deskjet|designjet|pagewide|smart\s*tank|neverstop|canon|佳能|pixma|maxify|imageclass|imagerunner|imagepress|lbp|brother[-_\s]*(?:hl|mfc|dcp)|兄弟[-_\s]*(?:hl|mfc|dcp)|epson[-_\s]*(?:l|et|wf|xp|sc|st)[-_\s]*\d|爱普生[-_\s]*(?:l|et|wf|xp|sc|st)[-_\s]*\d|ecotank|workforce|stylus|surecolor|expression|ricoh|理光|kyocera|京瓷|xerox|施乐|lexmark|利盟|konica|minolta|美能达|sharp|夏普|samsung|三星|\bdell\b|pantum|奔图|lenovo|联想|fuji\s*xerox|富士施乐|e-?studio|print\s*to\s*pdf|xps\s*document|onenote|\bfax\b|\bpdf\b|virtual|虚拟)/i

/**
 * 打印机名称是否按**卷筒标签机**处理（默认口径）。
 * 「选择标签格式」页对 Windows 驱动安装的打印机按名称识别（真机帮助：
 * LabelShop 通过驱动程序识别平张页式 / 卷筒式标签打印机）；只有命中
 * `SHEET_PRINTER_PATTERN` 的才判平张，其余（含未知品牌）都按卷筒。
 */
export function isRollPrinterName(name: string | undefined | null): boolean {
  return !SHEET_PRINTER_PATTERN.test(name ?? '')
}

/**
 * 当前文档绑定的打印机是**卷筒式标签打印机**吗？
 * 真机（`PROBE-round112.md`）：卷筒格式的「标签格式设置 → 标签」页里 **`行数(R)` 是灰的**（`[1 列]`，没有行数），
 * 而 `列数(C)` 可设置 —— 与帮助一致（标签打印机下行数没有意义）。
 * 判定口径与「选择标签格式」页一致：内置驱动打印机（内置驱动）→ 卷筒；Windows 打印机默认卷筒，
 * 只有明确识别为平张页式打印机时才判平张。
 */
export function isRollPrinter(printer: PrinterConfig | undefined | null): boolean {
  if (!printer) return false
  if (isBuiltInPrinter(printer)) return true
  return isRollPrinterName(`${printer.printerName ?? ''} ${printer.model ?? ''} ${printer.profile ?? ''}`)
}

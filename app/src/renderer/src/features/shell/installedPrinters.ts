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

/** 卷筒式标签打印机的驱动名（装的是这类 Windows 驱动时同样按卷筒处理）。 */
const ROLL_PRINTER_PATTERN = /(佳博|gprinter|gp[-\s]*\d|zebra|斑马|xprinter|芯烨|hprt|汉印|tsc|argox|立象|zenpert|新北洋|北洋|snbc|btp|label)/i

/**
 * 打印机名称是否命中卷筒标签机品牌。
 * 「选择标签格式」页对 Windows 驱动安装的标签机也按名称命中判断（真机帮助：
 * LabelShop 通过驱动程序识别平张页式 / 卷筒式标签打印机）。
 */
export function isRollPrinterName(name: string | undefined | null): boolean {
  return ROLL_PRINTER_PATTERN.test(name ?? '')
}

/**
 * 当前文档绑定的打印机是**卷筒式标签打印机**吗？
 * 真机（`PROBE-round112.md`）：卷筒格式的「标签格式设置 → 标签」页里 **`行数(R)` 是灰的**（`[1 列]`，没有行数），
 * 而 `列数(C)` 可设置 —— 与帮助一致（标签打印机下行数没有意义）。
 * 判定口径与「选择标签格式」页一致：内置驱动打印机（内置驱动）→ 卷筒；Windows 打印机按驱动名识别。
 */
export function isRollPrinter(printer: PrinterConfig | undefined | null): boolean {
  if (!printer) return false
  if (isBuiltInPrinter(printer)) return true
  return isRollPrinterName(`${printer.printerName ?? ''} ${printer.model ?? ''} ${printer.profile ?? ''}`)
}

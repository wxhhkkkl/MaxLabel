import type { PrinterConfig } from '../../../../shared/domain/printer'
import { isRollPrinter, isRollPrinterName, parseBuiltInPrinterValue } from '../shell/installedPrinters'

/** Picker value meaning “use the already configured printer”. */
export const CONFIGURED_PRINTER_VALUE = '__maxlabel_configured_printer__'

/**
 * 没有可用打印机信息时的介质兜底：卷筒标签（0）。
 * 正常路径下介质由目标打印机类别决定（见 `mediaTypeOfSelection`）；
 * 只有在空环境、名称/型号/配置全都没有时才用它，避免标签软件默认成 A4 平张。
 */
export const DEFAULT_NEW_LABEL_MEDIA: 0 = 0

export interface MediaSupport {
  roll: boolean
  sheet: boolean
}

/**
 * 当前打印机**能打哪些介质**（020 现场：不能打的介质单选要置灰）。
 *
 * - 内置标签机：只有标签机固件，只支持卷筒
 * - 指令直连（TCP / COM / USB 等非驱动端口）：同样只支持卷筒
 * - **Windows 驱动打印机一律两种都放行** —— 驱动路径是按页面渲染的，页面尺寸可以任意，
 *   「Microsoft Print to PDF」这类虚拟打印机更是没有物理介质限制（020 现场：PDF 打印机
 *   为什么不能打卷筒标签）。
 * - 新建标签的默认介质由打印机类别决定（见 `mediaTypeOfSelection`），但两种都允许手动切换。
 */
export function mediaSupportOfSelection(printer: PrinterConfig, selectedPrinter: string): MediaSupport {
  if (parseBuiltInPrinterValue(selectedPrinter)) return { roll: true, sheet: false }
  if (selectedPrinter && selectedPrinter !== CONFIGURED_PRINTER_VALUE) return { roll: true, sheet: true }
  if (printer.port.type !== 'driver') return { roll: true, sheet: false }
  return { roll: true, sheet: true }
}

/**
 * 「选择标签格式」页的目标介质：由目标打印机类别决定（LabelShop 没有独立介质项）。
 *
 * - LabelShop/MaxLabel 内置打印机 → 卷筒（真机 probe-09）；
 * - Windows 打印队列 → **按打印机名称命中标签机品牌**：命中（佳博/斑马/TSC/芯烨/汉印/
 *   新北洋 BTP…）→ 卷筒，普通页式打印机（激光/喷墨/PDF/虚拟打印机）→ 平张（真机 probe-09/12）；
 * - 未选具体打印机 → 看已保存配置：直连端口 → 卷筒；驱动端口 → 同样按名称判断；
 *   连名称都没有时沿用卷筒兜底，避免标签软件在空环境默认成 A4 平张。
 */
export function mediaTypeOfSelection(printer: PrinterConfig, selectedPrinter: string): 0 | 1 {
  if (parseBuiltInPrinterValue(selectedPrinter)) return 0
  if (selectedPrinter && selectedPrinter !== CONFIGURED_PRINTER_VALUE) {
    return isRollPrinterName(selectedPrinter) ? 0 : 1
  }
  if (printer.port.type !== 'driver') return 0
  const identity = `${printer.printerName ?? ''} ${printer.model ?? ''} ${printer.profile ?? ''}`.trim()
  if (!identity) return DEFAULT_NEW_LABEL_MEDIA
  return isRollPrinter(printer) ? 0 : 1
}

import type { CommandSet, PortType } from '../../../../shared/domain/printer'
import { TWO_DIMENSIONAL_SYMBOLOGIES } from '../../../../shared/domain/objects'

/**
 * 「字体」页首行「字体类别」的三项。
 * 本程序不自带字体，`system` 与 `truetype` 共用同一份系统字体清单（`FONTS`）；
 * 只有 `printer` 的清单随打印机驱动变化。
 */
export type FontCategory = 'system' | 'truetype' | 'printer'

/** TSPL 内建字库：Font0–8 都是点阵；Font0 基准 8×12，Font1–8 各有固定格尺寸（按字号换算倍率）。 */
const TSPL_PRINTER_FONTS = ['Font0', 'Font1', 'Font2', 'Font3', 'Font4', 'Font5', 'Font6', 'Font7', 'Font8']
/** ZPL 内建字库：A–Z 与 0–9（同 shared/print/capabilities 与 zpl.ts）。 */
const ZPL_PRINTER_FONTS = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ', ...'0123456789']
/** CPCL 内建字库：Font0–Font7（TEXT / BARCODE-TEXT 的 font 参数就是数字 0–7）。 */
const CPCL_PRINTER_FONTS = ['Font0', 'Font1', 'Font2', 'Font3', 'Font4', 'Font5', 'Font6', 'Font7']
/** EPL2 内建点阵字库：A 指令的 font 参数 1–5。 */
const EPL_PRINTER_FONTS = ['1', '2', '3', '4', '5']
/** TPCL 内建字库：PC 指令的 font 参数（A=Helvetica bold、B=比例、C/D/E/F/K）。 */
const TPCL_PRINTER_FONTS = ['A', 'B', 'C', 'D', 'E', 'F', 'K']
/** SATO SBPL 内建字库：字库命令字母（U/S/M/WB/WL/XB/XL/XM/XS/XU + OCR-A/B）。 */
const SATO_PRINTER_FONTS = ['U', 'S', 'M', 'WB', 'WL', 'XB', 'XL', 'XM', 'XS', 'XU', 'OA', 'OB']

/** PGL 内建字库：LabelShop 只提供 Printronix OCR-A/OCR-B（ALPHA 命令 C10A/C10B）。 */
const PGL_PRINTER_FONTS = ['OA', 'OB']
/** BPLA 内建字库：点阵 0–8；字体 9 的 Courier 000–007 与 ASD P06–P18。 */
const BPLA_PRINTER_FONTS = [
  '0', '1', '2', '3', '4', '5', '6', '7', '8',
  '000', '001', '002', '003', '004', '005', '006', '007',
  'P06', 'P08', 'P10', 'P12', 'P14', 'P18'
]

/** 当前驱动可选的打印机内建字库标识；ESC-POS 没有内建字库，返回空数组。 */
export function printerFontOptions(driver: CommandSet | undefined): string[] {
  if (driver === 'tspl') return [...TSPL_PRINTER_FONTS]
  if (driver === 'zpl') return [...ZPL_PRINTER_FONTS]
  if (driver === 'cpcl') return [...CPCL_PRINTER_FONTS]
  if (driver === 'epl') return [...EPL_PRINTER_FONTS]
  if (driver === 'tpcl') return [...TPCL_PRINTER_FONTS]
  if (driver === 'sato') return [...SATO_PRINTER_FONTS]
  if (driver === 'pgl') return [...PGL_PRINTER_FONTS]
  if (driver === 'bpla') return [...BPLA_PRINTER_FONTS]
  return []
}

/**
 * 该码制能否使用打印机内建字体。
 * 二维条码整码强制位图（保证符号与画布一致），供人识读文字也画在位图里，只有系统 / TrueType 字体有效。
 */
export function supportsPrinterFont(symbology: string): boolean {
  return !TWO_DIMENSIONAL_SYMBOLOGIES.has(symbology.toLowerCase())
}

/** 打开对话框时的初始类别：已绑定打印机字体 → 打印机自建，否则系统。 */
export function initialFontCategory(printerFont: string | undefined): FontCategory {
  return printerFont ? 'printer' : 'system'
}

export type PrinterFontNotice = 'driver-port' | 'no-builtin-fonts' | 'ready'

/**
 * 「打印机自建」类别下方的说明该说哪一套。
 *
 * 驱动端口走 Chromium 图形输出，打印机内建字体根本不会被读取（`renderLabelSvg` 不认 `printerFont`），
 * 所以优先提示它；文件端口写的是指令流，字库照常生效，不在此列。
 */
export function printerFontNotice(portType: PortType | undefined, driver: CommandSet | undefined): PrinterFontNotice {
  if (portType === 'driver') return 'driver-port'
  return printerFontOptions(driver).length > 0 ? 'ready' : 'no-builtin-fonts'
}

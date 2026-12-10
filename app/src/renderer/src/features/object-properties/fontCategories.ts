import type { CommandSet, PortType } from '../../../../shared/domain/printer'
import { TWO_DIMENSIONAL_SYMBOLOGIES } from '../../../../shared/domain/objects'
import { printerFontCatalogValues, printerFontDisplayFamily as catalogDisplayFamily, printerFontEntry } from '../../../../shared/print/printerFontCatalog'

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
export function printerFontOptions(driver: CommandSet | undefined, brand?: string): string[] {
  // 品牌已知且目录里有该品牌的字库时，按 LabelShop 的口径只列品牌字库。
  const branded = brand ? printerFontCatalogValues(driver, brand) : []
  if (branded.length) return [...new Set(branded)]
  const base = driver === 'tspl' ? TSPL_PRINTER_FONTS
    : driver === 'zpl' ? ZPL_PRINTER_FONTS
      : driver === 'cpcl' ? CPCL_PRINTER_FONTS
        : driver === 'epl' ? EPL_PRINTER_FONTS
          : driver === 'tpcl' ? TPCL_PRINTER_FONTS
            : driver === 'sato' ? SATO_PRINTER_FONTS
              : driver === 'pgl' ? PGL_PRINTER_FONTS
                : driver === 'bpla' ? BPLA_PRINTER_FONTS
                  : []
  // 跨品牌目录里新增的点阵/CJK 字库（如 TSPL 的 TSS24.BF2）追加到列表末尾。
  const seen = new Set(base.map((value) => value.toLowerCase()))
  const extras = printerFontCatalogValues(driver).filter((value) => !seen.has(value.toLowerCase()))
  return [...base, ...extras]
}

/** 打印机字库的显示名（含品牌/中文点阵说明）；目录外的值返回 null。 */
export function printerFontLabel(font: string, driver: CommandSet | undefined, brand?: string): string | null {
  return printerFontEntry(font, driver, brand)?.label ?? null
}

/** 打印机字库对应的模拟显示字体（字体页/画布预览用）。 */
export function printerFontDisplayFamily(font: string | undefined, driver: CommandSet | undefined, brand?: string): string | null {
  return catalogDisplayFamily(font, driver, brand)
}

/** 是否为中文点阵字库（用于字体页提示文案）。 */
export function printerFontSupportsChinese(font: string | undefined, driver: CommandSet | undefined, brand?: string): boolean {
  return printerFontEntry(font, driver, brand)?.chinese === true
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

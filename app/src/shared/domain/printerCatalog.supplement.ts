import type { PrinterConfig } from './printer'
import { PRINTER_CATALOG, type PrinterCatalogEntry } from './printerCatalog.generated'

/**
 * MaxLabel 补充的打印机目录。
 *
 * `printerCatalog.generated.ts` 是按 LabelShop 真机取证生成的 125 行，保持逐行一致用于
 * parity 校验；这里只追加原版列表里没有、但现场确认可用的机型，避免改动取证数据。
 */
export const EXTRA_PRINTER_CATALOG: readonly PrinterCatalogEntry[] = [
  {
    // 新北洋 BTP-L630：203 dpi、80 mm 打印宽度，固件为 TSPL/CPCL（不支持 BPLA）。
    id: 'ml-snbc-btp-l630-203',
    name: 'SNBC BTP-L630 (203 dpi)',
    brand: 'SNBC',
    brandLabel: '新北洋 (SNBC)',
    model: 'BTP-L630',
    commandSet: 'N',
    dpi: 203
  }
]

/** 安装列表实际使用的完整目录（原版 125 行 + MaxLabel 补充机型）。 */
export const PRINTER_CATALOG_ALL: readonly PrinterCatalogEntry[] = [...PRINTER_CATALOG, ...EXTRA_PRINTER_CATALOG]

/**
 * 补充机型安装时的默认打印参数。
 *
 * BTP-L630 的 TSPL 固件把 DIRECTION 1 当反向/镜像，必须用 DIRECTION 0 + 整页位图
 * 转 180°；这是该机型确认过的默认值，用户仍可在打印机属性里改。
 */
export const PRINTER_CATALOG_DEFAULTS: Readonly<Record<string, Partial<PrinterConfig>>> = {
  'ml-snbc-btp-l630-203': { rotate180: true }
}

/**
 * 「条码属性 → 条码」页「尺寸」组里三个**下拉**的选项集，逐项照抄真机 原版。
 *
 * 证据（`parity/reference/labelshop/`）：
 * - `X 尺寸(&X):` 下拉**按打印机 DPI 生成**（帮助：X 尺寸与打印机精度相关）：
 *   600dpi 探针是 **61 项** = 60 个 mil 档 + `固定宽度`，步长 1/600 英寸 = 1.6667 mil；
 *   203dpi 则是 4.93mil 步长、300dpi 是 3.33mil 步长。具体生成与吸附见
 *   `shared/print/barcodeXSize.ts`。
 * - `层数(&R):`（PDF 417）= **89 项** = `自动` + `3`…`90`
 *   （combo[5]：`count=89 sel=0 cur='自动'`）。帮助原文：语义是**每层的高度**
 *   （X 尺寸的倍数，默认 3X），不是行数；对应 bwip-js 的 `rowmult`。
 * - `列数(&C):`（PDF 417）= **31 项** = `自动` + `1`…`30`（combo[6]：`count=31 sel=0 cur='自动'`）。
 *   对应 bwip-js 的 `columns`；`自动` 时由应用层按「宽高比接近 2:1」选定，见
 *   `shared/print/pdf417.ts`。
 *
 * 真机两个下拉的默认都是 `自动`（`sel=0`）；`自动` = 不指定。
 */

export {
  DEFAULT_X_SIZE_MIL,
  X_SIZE_FIXED_LABEL,
  X_SIZE_MIL_OPTION_LABELS,
  barcodeReductionLadder,
  snapXSizeMil,
  xSizeMilFromOptionLabel,
  xSizeMilOptionLabel,
  xSizeMilOptionLabels
} from '../../../shared/print/barcodeXSize'

/** `自动` 档的文本（真机原文，两个下拉的第 1 项都是它）。 */
export const BARCODE_AUTO_LABEL = '自动'

/** PDF 417 `层数(&R):`：`自动` + 3…90。 */
export const PDF417_ROW_OPTIONS: string[] = [
  BARCODE_AUTO_LABEL,
  ...Array.from({ length: 88 }, (_, index) => String(index + 3))
]

/** PDF 417 `列数(&C):`：`自动` + 1…30。 */
export const PDF417_COLUMN_OPTIONS: string[] = [
  BARCODE_AUTO_LABEL,
  ...Array.from({ length: 30 }, (_, index) => String(index + 1))
]

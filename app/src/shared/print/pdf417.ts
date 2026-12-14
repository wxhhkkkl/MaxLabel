/**
 * PDF 417 符号几何（与编码器无关）。
 *
 * 帮助 `label_object_page_barcode_pdf417.html`：
 * - 列数 = 数据区中列的数目，范围 1…30；
 * - 每层高默认是 X 尺寸的三倍；
 * - 列数为「自动」时，编码器调整层数与列数，使整个符号宽高比接近 2:1。
 *
 * bwip-js/BWIPP 的自动列数用的是 `round(sqrt((数据码字 + 纠错码字) / 3))`，
 * 小数据时实测宽高比可到 5:1，和 LabelShop 的 2:1 不一致；因此自动列数由
 * 应用层按下面的公式选择，再把结果显式传给 BWIPP。
 */

export const PDF417_MAX_COLUMNS = 30
export const PDF417_MAX_ROWS = 90
/** 每层高默认 = 3X（帮助原文）。 */
export const PDF417_DEFAULT_ROW_HEIGHT = 3
/** 自动列数的目标宽高比。 */
export const PDF417_TARGET_ASPECT = 2

/** 起始符 17 + 左指示符 17 + 右指示符 17 + 终止符 18（非截短型）。 */
export const PDF417_OVERHEAD_MODULES = 17 + 17 + 17 + 18

export function pdf417Rows(dataCodewords: number, ecCodewords: number, columns: number): number {
  const safeColumns = Math.max(1, Math.floor(columns))
  const codewords = Math.max(0, dataCodewords) + Math.max(0, ecCodewords) + 1
  return Math.max(3, Math.ceil(codewords / safeColumns))
}

export function pdf417SymbolWidthModules(columns: number): number {
  return 17 * columns + PDF417_OVERHEAD_MODULES
}

/** 自动列数：在 1…30 列里选择使「宽 / 高」最接近 2 的列数；超过 90 行的排除。 */
export function pdf417AutoColumns(
  dataCodewords: number,
  ecCodewords: number,
  rowHeight = PDF417_DEFAULT_ROW_HEIGHT
): number {
  const safeRowHeight = rowHeight > 0 ? rowHeight : PDF417_DEFAULT_ROW_HEIGHT
  let bestColumns = 1
  let bestScore = Number.POSITIVE_INFINITY
  for (let columns = 1; columns <= PDF417_MAX_COLUMNS; columns++) {
    const rows = pdf417Rows(dataCodewords, ecCodewords, columns)
    if (rows > PDF417_MAX_ROWS) continue
    const width = pdf417SymbolWidthModules(columns)
    const height = rows * safeRowHeight
    const score = Math.abs(width / height - PDF417_TARGET_ASPECT)
    if (score < bestScore - 1e-9) {
      bestScore = score
      bestColumns = columns
    }
  }
  return bestColumns
}

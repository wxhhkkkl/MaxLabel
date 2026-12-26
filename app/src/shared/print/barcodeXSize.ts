/**
 * 条码 X 尺寸（最窄条宽度）与打印机精度的关系。
 *
 * LabelShop 帮助原文：X 尺寸是条码最小单元的宽度（mil），为了保证输出精度，
 * 它和打印机的精度相关，只能按打印机支持的数值调整。
 * 打印机 DPI 决定 1 个横向打印点 = 1000/DPI mil；X 必须是整数个打印点：
 *
 *   X(mil) = n × 1000 / DPI
 *
 * 例如：600dpi → 1.67mil 步长，共 60 档到 100mil；300dpi → 3.33mil 步长；
 * 203dpi → 4.93mil 步长。
 */
export const DEFAULT_X_SIZE_MIL = 10
export const X_SIZE_FIXED_LABEL = '固定宽度'

function round2(value: number): number {
  return Math.round(value * 100) / 100
}

/** 1 个打印点对应的 mil。 */
export function xSizeMilStep(dpi: number): number {
  return 1000 / Math.max(1, dpi)
}

/** 100mil 以内可用的打印点档数。 */
export function xSizeMilCount(dpi: number): number {
  return Math.max(0, Math.floor(100 / xSizeMilStep(dpi) + 1e-9))
}

/** 当前 DPI 支持的 X 尺寸值（mil），按升序。 */
export function xSizeMilOptionValues(dpi: number): number[] {
  const step = xSizeMilStep(dpi)
  return Array.from({ length: xSizeMilCount(dpi) }, (_, index) => round2((index + 1) * step))
}

/** 当前 DPI 支持的 X 尺寸下拉文本（不含“固定宽度”）。 */
export function xSizeMilOptionLabels(dpi: number): string[] {
  return xSizeMilOptionValues(dpi).map((mil) => `${mil.toFixed(2)} mil`)
}

/** 600dpi 探针下拉：61 项 = 60 个 mil 档 + 固定宽度。 */
export const X_SIZE_MIL_OPTION_LABELS: string[] = [
  ...xSizeMilOptionLabels(600),
  X_SIZE_FIXED_LABEL
]

/** 把任意 X（mil）吸到当前打印机最近的支持档位（1..count 个点）。 */
export function snapXSizeMil(mil: number | undefined, dpi: number): number {
  const step = xSizeMilStep(dpi)
  const count = xSizeMilCount(dpi)
  if (count <= 0) return DEFAULT_X_SIZE_MIL
  const target = mil !== undefined && Number.isFinite(mil) && mil > 0 ? mil : DEFAULT_X_SIZE_MIL
  const dots = Math.max(1, Math.min(count, Math.round(target / step)))
  return round2(dots * step)
}

/** 当前 X 对应的下拉文本；未提供时取最接近默认值 10mil 的支持档位。 */
export function xSizeMilOptionLabel(mil: number | undefined, fixed: boolean, dpi = 600): string {
  if (fixed) return X_SIZE_FIXED_LABEL
  return `${snapXSizeMil(mil, dpi).toFixed(2)} mil`
}

/** 下拉文本 → mil；“固定宽度”返回 undefined。 */
export function xSizeMilFromOptionLabel(label: string): number | undefined {
  if (label === X_SIZE_FIXED_LABEL) return undefined
  const parsed = parseFloat(label)
  return Number.isFinite(parsed) ? parsed : DEFAULT_X_SIZE_MIL
}

// Preserve a majority of each DM module and at least 5 mil of ink.
export function dmReductionLimit(moduleDots: number, dpi: number): number {
  return Math.max(0, moduleDots - Math.max(Math.floor(moduleDots / 2) + 1, Math.round(0.005 * dpi)))
}

export function dmReductionDots(mil: number, moduleDots: number, dpi: number): number {
  // Use the same 0.01 mm precision as the saved document.
  return Math.min(dmReductionLimit(moduleDots, dpi), Math.round(round2(mil * 0.0254) * dpi / 25.4))
}

export function dmReductionLadder(moduleDots: number, dpi: number): number[] {
  const values = [0]
  const limit = dmReductionLimit(moduleDots, dpi)
  let previous = 0
  for (let mil = 5; mil <= 100 && previous < limit; mil += 5) {
    const dots = dmReductionDots(mil, moduleDots, dpi)
    if (dots > previous) values.push(mil)
    previous = dots
  }
  return values
}

/**
 * 缩减量阶梯：0、5、10…，上限 = 吸附后的最细条 − 5mil。
 * 例：X=15mil（600dpi）→ 0/5/10；X=10mil（203dpi，实际 9.85）→ 只有 0。
 */
export function barcodeReductionLadder(narrowMil: number, dpi: number): number[] {
  const snapped = snapXSizeMil(narrowMil, dpi)
  const max = Math.max(0, Math.floor((snapped - 5) / 5 + 1e-9) * 5)
  return Array.from({ length: Math.floor(max / 5) + 1 }, (_, index) => index * 5)
}

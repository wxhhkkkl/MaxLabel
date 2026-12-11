import { round2 } from '../../types'

export interface PdfPageSizeMm {
  widthMm: number
  heightMm: number
}

export interface PdfPlacementMm {
  x: number
  y: number
  w: number
  h: number
}

/**
 * PDF 页面等比缩放并居中放进当前标签。
 * 页面尺寸按 PDF 物理尺寸（72dpi 点 → mm）计算；返回对象框的毫米坐标。
 */
export function fitPdfPageIntoLabel(
  page: PdfPageSizeMm,
  label: PdfPageSizeMm,
  marginMm = 0
): PdfPlacementMm | null {
  const pageW = Number(page?.widthMm)
  const pageH = Number(page?.heightMm)
  const labelW = Number(label?.widthMm)
  const labelH = Number(label?.heightMm)
  if (!(pageW > 0) || !(pageH > 0) || !(labelW > 0) || !(labelH > 0)) return null
  const margin = Math.max(0, Number(marginMm) || 0)
  const availW = Math.max(0.1, labelW - margin * 2)
  const availH = Math.max(0.1, labelH - margin * 2)
  const scale = Math.min(availW / pageW, availH / pageH)
  const w = round2(pageW * scale)
  const h = round2(pageH * scale)
  return {
    x: round2((labelW - w) / 2),
    y: round2((labelH - h) / 2),
    w,
    h
  }
}

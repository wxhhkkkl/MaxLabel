import { encryptedLength } from '../../../../shared/hanxin'
import type { BarcodeObj, BarcodeOptions } from '../../types'
import { cachedQrModules, qrModuleGrid, renderBarcodeCanvasAtDpi, loadBwip, loadedBwipModule, resolveBarcode, toBwipOptions } from '../../editor/barcode'
import { dmVersionToSize, isSquareMatrixCode } from '../../editor/barcodeTypes'

type BwipModule = Awaited<ReturnType<typeof loadBwip>>

function qrModules(bwip: BwipModule, symbology: string, text: string, bo?: BarcodeOptions): number | null {
  if (!isSquareMatrixCode(symbology, bo) || !text.trim()) return null
  try {
    // Size the editor frame using a byte-mode payload of the encrypted length.
    if (symbology === 'hanxin' && bo?.hanxinKeyId) text = 'a'.repeat(Math.min(4351, encryptedLength(text)))
    const rb = resolveBarcode(symbology, text, bo)
    const raw = bwip.raw({
      bcid: rb.bcid,
      text: rb.text,
      ...toBwipOptions(rb.bcid, rb.text, { barcodeOptions: bo })
    }) as Array<{ pixx?: number }>
    const modules = raw?.[0]?.pixx
    return modules && modules >= 1 ? modules : null
  } catch {
    return null
  }
}

// Fixed square symbols depend on the record. Rectangular symbols are sized
// by BWIPP from their height, independently of the X-size dropdown.
export async function dmFrameModuleDots(bar: BarcodeObj, text: string, dpi: number): Promise<number | null> {
  const bo = bar.barcodeOptions
  if (!isSquareMatrixCode('datamatrix', bo)) {
    const size = dmVersionToSize(bo?.dmVersion)
    if (!size) return null
    const [rows, cols] = size.split('x').map(Number)
    const result = await renderBarcodeCanvasAtDpi({ ...bar, reductionMm: 0 }, text, dpi)
    return Math.max(1, Math.round(Math.min(result.symbolWidthPx / cols, result.symbolHeightPx / rows)))
  }
  const modules = cachedQrModules('datamatrix', text, bo) ?? qrModules(await loadBwip(), 'datamatrix', text, bo)
  return modules ? qrModuleGrid(modules, bar.w, bar.h, dpi / 25.4).moduleDots : null
}

function computeSide(bwip: BwipModule, symbology: string, text: string, bo: BarcodeOptions | undefined, dpi: number): number | null {
  if (!isSquareMatrixCode(symbology, bo) || !text.trim()) return null
  if (bo?.xSizeFixed) return null
  const moduleMm = bo?.xSizeMm && bo.xSizeMm > 0
    ? bo.xSizeMm
    : bo?.xSizeMil && bo.xSizeMil > 0
      ? bo.xSizeMil * 0.0254
      : null
  if (!moduleMm) return null
  try {
    const modules = qrModules(bwip, symbology, text, bo)
    if (!modules) return null
    // 对象框必须等于**实际打印点阵**的码区：X 尺寸先按打印机 DPI 取整到整数点。
    // 若按名义「模组数 × X」收框，203dpi 下 16.67mil 这类档位会被取整成 3 点，
    // 框比实际码区大出一截，画布上就会出现右侧/底部空白。
    const dpm = dpi / 25.4
    const moduleDots = Math.max(1, Math.round(moduleMm * dpm))
    return Math.round((modules * moduleDots / dpm) * 100) / 100
  } catch {
    return null
  }
}

/** 同步版：bwip-js 已加载时直接算（编辑器渲染过任意条码后就是这种情况）。 */
export function qrCodeSideMmSync(symbology: string, text: string, barcodeOptions?: BarcodeOptions, dpi = 203): number | null {
  const bwip = loadedBwipModule()
  return bwip ? computeSide(bwip, symbology, text, barcodeOptions, dpi) : null
}

/** 异步版：首次使用或测试环境尚未加载 bwip-js 时。 */
export async function qrCodeSideMm(symbology: string, text: string, barcodeOptions?: BarcodeOptions, dpi = 203): Promise<number | null> {
  const bwip = await loadBwip()
  return computeSide(bwip, symbology, text, barcodeOptions, dpi)
}

export interface QrXSize {
  xSizeMm: number
  xSizeMil: number
}

/** 由二维码对象框尺寸反算 X 尺寸：取最接近框宽的整数打印点模组。 */
function computeXForFrame(bwip: BwipModule, symbology: string, text: string, bo: BarcodeOptions | undefined, frameMm: number, dpi: number): QrXSize | null {
  if (!isSquareMatrixCode(symbology, bo) || !text.trim() || !(frameMm > 0)) return null
  const modules = qrModules(bwip, symbology, text, bo)
  if (!modules) return null
  const dpm = dpi / 25.4
  const raw = (frameMm * dpm) / modules
  // 框变大时向上取整，保证码区至少铺到框边；已经落在整数点上（±0.05 点）则不再跳一格。
  const moduleDots = Math.max(1, Math.abs(raw - Math.round(raw)) < 0.05 ? Math.round(raw) : Math.ceil(raw))
  const xMm = moduleDots / dpm
  return {
    xSizeMm: Math.round(xMm * 1000) / 1000,
    xSizeMil: Math.round((xMm / 0.0254) * 100) / 100
  }
}

/** 同步版：改对象框宽高时反算 X，让码区跟框走。 */
export function qrXSizeForFrameSync(symbology: string, text: string, barcodeOptions: BarcodeOptions | undefined, frameMm: number, dpi = 203): QrXSize | null {
  const bwip = loadedBwipModule()
  return bwip ? computeXForFrame(bwip, symbology, text, barcodeOptions, frameMm, dpi) : null
}

/** 异步版：bwip-js 尚未加载时补算一次。 */
export async function qrXSizeForFrame(symbology: string, text: string, barcodeOptions: BarcodeOptions | undefined, frameMm: number, dpi = 203): Promise<QrXSize | null> {
  const bwip = await loadBwip()
  return computeXForFrame(bwip, symbology, text, barcodeOptions, frameMm, dpi)
}

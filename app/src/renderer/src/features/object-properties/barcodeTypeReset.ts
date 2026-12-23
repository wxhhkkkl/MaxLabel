import type { BarcodeOptions } from '../../types'
import { TWO_DIMENSIONAL_SYMBOLOGIES } from '../../../../shared/domain/objects'
import { DEFAULT_X_SIZE_MIL } from '../../../../shared/print/barcodeXSize'

/** 新建条码的默认选项：默认 X = 10mil、供人识读文字在下方居中。 */
export const BARCODE_DEFAULT_OPTIONS: BarcodeOptions = {
  xSizeMil: DEFAULT_X_SIZE_MIL,
  xSizeMm: DEFAULT_X_SIZE_MIL * 0.0254,
  humanPosition: 'below',
  humanAlign: 'center',
  humanOffsetMm: 0
}

export interface BarcodeTypeResetPatch {
  symbology: string
  barcodeOptions: BarcodeOptions
  barcodeStretch: false
  showText: boolean
  barcodeAlign: 'left'
  reductionMm: 0
  /** 老模板可能残留的 1D 专用字段，切换码制时一并清掉。 */
  moduleWidthMm: undefined
  wideRatio: undefined
}

/**
 * 切换条码码制时恢复新码制的默认状态。
 *
 * 上一个码制的 GS1、字符集、校验字符、附加码、纠错级别、符号版本、
 * PDF417 行列/压缩模式、RSS 类型、ITF14 保护框等选项**都不跨码制继承**，
 * 否则例如 PDF417 的条宽比 9X / Code128 的 GS1 会悄悄影响新码制。
 */
export function barcodeTypeReset(symbology: string): BarcodeTypeResetPatch {
  return {
    symbology,
    barcodeOptions: {
      ...BARCODE_DEFAULT_OPTIONS,
      // ITF-14 默认带保护框（方框），与真机默认一致。
      ...(symbology === 'itf14' ? { itf14BearerMode: 'box' as const, itf14Bearer: true } : {})
    },
    barcodeStretch: false,
    showText: !TWO_DIMENSIONAL_SYMBOLOGIES.has(symbology),
    barcodeAlign: 'left',
    reductionMm: 0,
    moduleWidthMm: undefined,
    wideRatio: undefined
  }
}

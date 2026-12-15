import type { CommandSet, PrinterConfig } from '../domain/printer'
import { TWO_DIMENSIONAL_SYMBOLOGIES, lineDashPatternMm, type BarcodeObj, type LabelObject, type LineObj, type RectObj, type TableObj, type TextObj } from '../domain/objects'
import { isPrimitiveFullyWithinLabel, type ResolvedPrintPrimitive, type ResolvedPrintScene } from './scene'
import { rotatedObjectBounds } from './bounds'
import { escposProfileFor } from './escposProfiles'
import { EPL_NATIVE_BARCODES, eplNativeBarcodeEligible, eplNativeTextEligible } from './epl'
import { TPCL_NATIVE_BARCODES, tpclNativeBarcodeEligible, tpclNativeTextEligible } from './tpcl'
import { SATO_NATIVE_BARCODES, SATO_NATIVE_FONTS, satoNativeBarcodeEligible, satoNativeTextEligible } from './sato'
import { PGL_NATIVE_BARCODES, pglNativeBarcodeEligible, pglNativeTextEligible } from './pgl'
import { BPLA_NATIVE_BARCODES, bplaNativeBarcodeEligible } from './bplaBarcodes'
import { BPLA_NATIVE_FONTS, bplaNativeTextEligible } from './bplaFonts'
import { bplaNativeLineEligible, bplaNativeRectEligible } from './bpla'
import { escPos1DData } from './escpos'
import { roundRectRadiusMm } from '../domain/paper'
import { printerFontEntry } from './printerFontCatalog'

export interface PrinterCapabilities {
  driver: PrinterConfig['driver']
  profile: string
  coordinateDpi: number
  nativeBarcodes: ReadonlySet<string>
  supportsBitmap: boolean
  supportsEllipse: boolean
  supportsRfid: boolean
  supportsTable: boolean
  supportsRotation: boolean
  supportsNativeChinese: boolean
  maxCopies: number
}

const TSPL_NATIVE_BARCODES = new Set(['code128', 'ean13', 'ean8', 'upca', 'upce', 'code39', 'code93', 'itf14', 'interleaved2of5', 'codabar', 'qrcode', 'datamatrix', 'pdf417'])
const ZPL_NATIVE_BARCODES = new Set(['code128', 'ean13', 'ean8', 'upca', 'upce', 'code39', 'code93', 'itf14', 'interleaved2of5', 'codabar', 'qrcode', 'datamatrix', 'pdf417'])
const CPCL_NATIVE_BARCODES = new Set(['code128', 'ean13', 'ean8', 'upca', 'upce', 'code39', 'code93', 'itf14', 'interleaved2of5', 'codabar', 'qrcode', 'datamatrix', 'pdf417'])

/** Central capability profile; brand-specific quirks belong in future profiles, not UI branches. */
export function printerCapabilities(printer: PrinterConfig): PrinterCapabilities {
  if (printer.driver === 'escpos') {
    const profile = escposProfileFor(printer)
    const barcodes = new Set<string>()
    if (profile.supports1D) {
      for (const symbology of ['code128', 'ean13', 'ean8', 'upca', 'upce', 'code39', 'itf14', 'interleaved2of5']) barcodes.add(symbology)
    }
    if (profile.supportsQR) barcodes.add('qrcode')
    if (profile.supportsPDF417) barcodes.add('pdf417')
    if (profile.supportsDataMatrix) barcodes.add('datamatrix')
    return { driver: 'escpos', profile: profile.id, coordinateDpi: printer.dpi, nativeBarcodes: barcodes, supportsBitmap: true, supportsEllipse: false, supportsRfid: false, supportsTable: false, supportsRotation: false, supportsNativeChinese: profile.codePages.some((page) => page === 'CP936' || page === 'CP932' || page === 'CP950' || page === 'CP949'), maxCopies: 99999 }
  }
  if (printer.driver === 'cpcl') {
    return { driver: 'cpcl', profile: printer.profile ?? 'generic', coordinateDpi: printer.dpi, nativeBarcodes: CPCL_NATIVE_BARCODES, supportsBitmap: true, supportsEllipse: false, supportsRfid: false, supportsTable: true, supportsRotation: false, supportsNativeChinese: false, maxCopies: 9999 }
  }
  if (printer.driver === 'zpl') {
    return { driver: 'zpl', profile: printer.profile ?? 'generic', coordinateDpi: printer.dpi, nativeBarcodes: ZPL_NATIVE_BARCODES, supportsBitmap: true, supportsEllipse: false, supportsRfid: true, supportsTable: true, supportsRotation: true, supportsNativeChinese: false, maxCopies: 99999 }
  }
  if (printer.driver === 'tpcl') {
    // TPCL 首版位图优先：全部图元走 SG 点阵。
    return { driver: 'tpcl', profile: printer.profile ?? 'generic', coordinateDpi: printer.dpi, nativeBarcodes: TPCL_NATIVE_BARCODES, supportsBitmap: true, supportsEllipse: false, supportsRfid: false, supportsTable: false, supportsRotation: false, supportsNativeChinese: false, maxCopies: 9999 }
  }
  if (printer.driver === 'epl') {
    // EPL2：1D 条码走原生 B（HRI 仍由画布位图叠加）；文字/图形/图片继续位图。
    return { driver: 'epl', profile: printer.profile ?? 'generic', coordinateDpi: printer.dpi, nativeBarcodes: EPL_NATIVE_BARCODES, supportsBitmap: true, supportsEllipse: false, supportsRfid: false, supportsTable: false, supportsRotation: false, supportsNativeChinese: false, maxCopies: 99999 }
  }
  if (printer.driver === 'sato') {
    // SATO：Code128 走原生 BG，显式 SATO 字库走原生文字；其余图元走 PCX 位图。
    return { driver: 'sato', profile: printer.profile ?? 'generic', coordinateDpi: printer.dpi, nativeBarcodes: SATO_NATIVE_BARCODES, supportsBitmap: true, supportsEllipse: false, supportsRfid: false, supportsTable: false, supportsRotation: false, supportsNativeChinese: false, maxCopies: 9999 }
  }
  if (printer.driver === 'pgl') {
    // PGL：偶数位纯数字 Code128 走原生 BARCODE，其余图元走 PCX LOGO。
    return { driver: 'pgl', profile: printer.profile ?? 'generic', coordinateDpi: printer.dpi, nativeBarcodes: PGL_NATIVE_BARCODES, supportsBitmap: true, supportsEllipse: false, supportsRfid: false, supportsTable: false, supportsRotation: false, supportsNativeChinese: false, maxCopies: 9999 }
  }
  if (printer.driver === 'bpla') {
    // BPLA：原生文字/一维码/二维码/线框；V1.9 手册标注椭圆记录不支持，必须走位图。
    return { driver: 'bpla', profile: printer.profile ?? 'generic', coordinateDpi: printer.dpi, nativeBarcodes: BPLA_NATIVE_BARCODES, supportsBitmap: true, supportsEllipse: false, supportsRfid: false, supportsTable: false, supportsRotation: true, supportsNativeChinese: false, maxCopies: 9999 }
  }
  return { driver: 'tspl', profile: printer.profile ?? 'generic', coordinateDpi: printer.dpi, nativeBarcodes: TSPL_NATIVE_BARCODES, supportsBitmap: true, supportsEllipse: false, supportsRfid: true, supportsTable: true, supportsRotation: true, supportsNativeChinese: false, maxCopies: 99999 }
}

/**
 * 帮助 getstart_color.html：内置驱动 会根据打印机自动判断是否支持可变颜色打印。
 * 复刻版判据：经 Windows 打印机驱动输出时，目标机型可能是平张页式的激光/喷墨打印机，
 * 具备彩色输出能力；其余端口（USB / TCP-IP / COM / LPT / 蓝牙 / 文件）都是指令集直接
 * 驱动的卷筒式条码标签打印机，按帮助「普通条码标签打印机无法选择彩色打印」处理。
 */
export function printerSupportsVariableColor(printer: PrinterConfig | undefined): boolean {
  if (!printer) return true
  return printer.port?.type === 'driver'
}

function rightAngle(value: number): boolean {
  const normalized = ((value % 360) + 360) % 360
  return Math.abs(normalized % 90) < 0.001
}

function hasRotation(value: number): boolean {
  return Math.abs(((value % 360) + 360) % 360) > 0.001
}

function isBlack(value: string): boolean {
  const color = value.trim().toLowerCase()
  return color === '#000' || color === '#000000' || color === 'black' || color === 'rgb(0,0,0)'
}

function isPaperFill(value: string): boolean {
  const color = value.trim().toLowerCase()
  return color === 'transparent' || color === '#fff' || color === '#ffffff' || color === 'white'
}

function hasDynamicColor(object: unknown): boolean {
  if (!object || typeof object !== 'object') return false
  const colorChange = (object as { colorChange?: { mode?: string } }).colorChange
  return colorChange?.mode !== undefined && colorChange.mode !== 'fixed'
}

/** 条码选项里「指令输出不读、但默认值与指令行为一致」的键：只有偏离默认值才算不支持。 */
const NATIVE_BARCODE_OPTION_DEFAULTS: Record<string, unknown> = {
  humanPosition: 'below',
  humanAlign: 'center',
  humanOffsetMm: 0,
  // 「无校验 / 自动字符集」是语义上的默认值，写入选项不代表需要位图。
  code39Check: 'none',
  codabarCheck: 'none',
  charset: 'auto'
}

function hasUnsupportedBarcodeOptions(object: BarcodeObj, printer: PrinterConfig): boolean {
  const options = object.barcodeOptions
  if (!options) return false
  // xSizeMil 只是 UI 的密耳表示，指令输出一律用 xSizeMm。
  const allowed = new Set(['xSizeMm', 'xSizeMil', 'w2n'])
  // 人读文字的位置/对齐/偏移不改变条码柱体：TSPL/ZPL 用独立 TEXT/^FO，
  // 其余驱动把文字裁成位图叠加，条码本体仍走原生。
  allowed.add('humanPosition')
  allowed.add('humanAlign')
  allowed.add('humanOffsetMm')
  if (object.symbology === 'qrcode' || object.symbology === 'datamatrix' || object.symbology === 'pdf417') allowed.add('eclevel')
  if (printer.driver === 'zpl' && object.symbology === 'pdf417') allowed.add('truncated')
  // EPL2 的 EAN/UPC 附加码是 B 指令 type 后缀（E32/E35、UA2/UA5…）。
  if (printer.driver === 'epl' && ['ean13', 'ean8', 'upca', 'upce'].includes(object.symbology)) allowed.add('eanAddon')
  return Object.entries(options).some(([key, value]) =>
    !allowed.has(key) && !(key in NATIVE_BARCODE_OPTION_DEFAULTS && NATIVE_BARCODE_OPTION_DEFAULTS[key] === value)
  )
}

/** Built-in printer fonts intentionally opt out of browser font metrics. */
export function sceneNeedsNativeFontRasterization(scene: ResolvedPrintScene): boolean {
  return scene.primitives.some((primitive) => primitive.kind === 'text' && Boolean((primitive.object as TextObj).fontFamily) && !(primitive.object as TextObj).printerFont)
}

/**
 * Native commands intentionally cover only primitives whose visual semantics are
 * portable between printer firmwares.  Returning true here makes the renderer
 * produce one exact page bitmap instead of silently dropping styles or transforms.
 */
/** 条码供人识读文字的默认样式，与 `createLabelObject('barcode')` 的新建默认值一致。 */
const DEFAULT_BARCODE_TEXT_FONT = 'Arial'
const DEFAULT_BARCODE_TEXT_SIZE_MM = (8 * 25.4) / 72

/** 选中的打印机内建字库在当前驱动下是否有效（TSPL Font0-8 / ZPL A-Z、0 / CPCL Font0-7）。 */
export function barcodePrinterFontValid(font: string | undefined, driver: CommandSet): boolean {
  if (!font) return false
  // 目录里的品牌字库（TSS24.BF2 / TEC Font A / Postek Font 6 …）直接按指令发出。
  if (printerFontEntry(font, driver)) return true
  if (driver === 'tspl') return /^Font[0-8]$/i.test(font)
  if (driver === 'zpl') return /^[A-Z0-9]$/i.test(font)
  if (driver === 'cpcl') return /^Font[0-7]$/i.test(font)
  if (driver === 'epl') return /^[1-5]$/.test(font)
  if (driver === 'tpcl') return /^(?:[A-F]|K)$/.test(font)
  if (driver === 'sato') return SATO_NATIVE_FONTS.has(font)
  if (driver === 'bpla') return BPLA_NATIVE_FONTS.has(font)
  return false
}

/** 打印机字库不支持粗体/斜体/下划线/删除线/反白，也不能连续缩放或加字距。 */
function barcodePrinterFontUnsupportedStyle(bar: BarcodeObj): boolean {
  return (bar.fontWidthScale ?? 1) !== 1 ||
    (bar.charSpacing ?? 0) !== 0 ||
    bar.bold === true || bar.italic === true || bar.underline === true || bar.strikeout === true || bar.reverse === true
}

function barcodeRotationIsZero(bar: BarcodeObj): boolean {
  return Math.abs(((bar.rotation % 360) + 360) % 360) < 0.001
}

/**
 * 条码供人识读文字是否交给打印机内建字库原生输出。
 * 旋转、非 ASCII 内容、驱动不认的字库或不支持的样式都退回位图/固件默认，避免发出错指令。
 */
export function barcodeNativeHumanText(bar: BarcodeObj, driver: CommandSet, value: string): boolean {
  if (bar.showText !== true || bar.barcodeOptions?.humanPosition === 'none') return false
  if (!barcodePrinterFontValid(bar.printerFont, driver)) return false
  if (!barcodeRotationIsZero(bar)) return false
  if (/[^\x00-\x7F]/.test(value)) return false
  return !barcodePrinterFontUnsupportedStyle(bar)
}

/**
 * 条码的可读文字是否被**改过**字体样式。
 *
 * 新建条码总会带上 Arial / 8pt / 缩放 1 / 字间距 0 —— 那是编辑器自己的默认值，
 * 不能算「自定义」。只有偏离这些默认值的样式才需要整页位图来保证所见即所得。
 * 选中打印机内建字库时只看驱动是否认识该字库、是否旋转、是否有字库不支持的样式。
 */
/**
 * 选了打印机字体却只能退回固件默认字库时，给用户一个可读原因；原生路径可用时返回 null。
 * 这些降级以前是静默的，印刷结果看起来「换字体没反应」。
 */
export function barcodePrinterFontFallbackReason(bar: BarcodeObj, driver: CommandSet, value: string): string | null {
  if (!bar.printerFont || bar.showText !== true || bar.barcodeOptions?.humanPosition === 'none') return null
  if (!barcodePrinterFontValid(bar.printerFont, driver)) return `打印机字体「${bar.printerFont}」当前驱动不支持，已改用打印机默认字库`
  if (!barcodeRotationIsZero(bar)) return '条码旋转后打印机字体不生效，已改用打印机默认字库'
  if (/[^\x00-\x7F]/.test(value)) return '打印机字体不能输出中文，已改用打印机默认字库'
  if (barcodePrinterFontUnsupportedStyle(bar)) return '打印机字体不支持粗体、下划线、字宽缩放或字距，已改用打印机默认字库'
  return null
}

function barcodeHasCustomTextStyle(bar: BarcodeObj, driver: CommandSet): boolean {
  if (bar.showText !== true || bar.barcodeOptions?.humanPosition === 'none') return false
  // SATO/PGL/BPLA 的人读文字由画布位图单独叠加，条码柱体仍可保持原生/独立位图。
  if (driver === 'sato' || driver === 'pgl' || driver === 'bpla') return false
  if (bar.printerFont) {
    // 目标驱动不认识该字库时按固件默认字库输出（适配器会给出 barcodePrinterFontFallbackReason），
    // 不要因为换了机型/指令族就把整条码位图化 —— LabelShop 也继续发原生条码。
    // 但旋转和字库不支持的样式仍然只能用位图表达。
    return !barcodeRotationIsZero(bar) || barcodePrinterFontUnsupportedStyle(bar)
  }
  return (bar.fontFamily ?? DEFAULT_BARCODE_TEXT_FONT) !== DEFAULT_BARCODE_TEXT_FONT ||
    Math.abs((bar.fontSize ?? DEFAULT_BARCODE_TEXT_SIZE_MM) - DEFAULT_BARCODE_TEXT_SIZE_MM) > 0.001 ||
    (bar.fontWidthScale ?? 1) !== 1 ||
    (bar.charSpacing ?? 0) !== 0 ||
    bar.bold === true || bar.italic === true || bar.underline === true || bar.strikeout === true || bar.reverse === true
}

/**
 * 文本能否单独裁成对象位图。
 * 弧形/圆形文字虽然由整组单字拼成，但可以按 fabric 量出的真实包围盒裁图（见 bitmapSource）。
 */
export function textIsolatable(_text: TextObj): boolean {
  return true
}

/**
 * 这段文本是否必须走位图（原生 TEXT 指令会丢字形或样式）。
 * 任何一条成立都不该交给原生文本指令：
 * 浏览器字体 / 非法内建字库 / 非黑颜色 / 非 90° 旋转 / 原生不支持的样式 /
 * 两端对齐或非顶部垂直对齐 / 行距 / 控制字符 / 动态颜色 / 翻转 / 中文没有原生字库。
 */
/**
 * 文字选了打印机内建字库、但内容含中文（字库没有中文字形）时的说明。
 * 这类文字会退回对象位图，位图用的是屏幕字体，所选字库不生效 ——
 * 现场表现为「换 Font1~Font8 打印结果完全一样」。
 */
export function textPrinterFontFallbackReason(printerFont: string | undefined, value: string): string | null {
  if (!printerFont) return null
  if (/[^\x00-\x7F]/.test(value)) return '打印机内建字库没有中文字形：这段文字打印时会按屏幕字体输出（位图），所选字库不会生效。'
  return null
}

export function textNeedsBitmap(text: TextObj, value: string, printer: PrinterConfig): boolean {
  // EPL2：显式打印机字体 + 简单 ASCII 可走原生 A，其余位图。
  if (printer.driver === 'epl') return !eplNativeTextEligible(text, value)
  if (printer.driver === 'tpcl') return !tpclNativeTextEligible(text, value)
  if (printer.driver === 'sato') return !satoNativeTextEligible(text, value)
  if (printer.driver === 'pgl') return !pglNativeTextEligible(text, value)
  if (printer.driver === 'bpla') return !bplaNativeTextEligible(text, value)
  if (!textIsolatable(text)) return true
  if (/[\u0000-\u001f\u007f]/.test(value)) return true
  if (hasDynamicColor(text)) return true
  if (text.flipX || text.flipY) return true
  // 浏览器字体 / 中文没有原生字库：这是「字体」原因，位图才能保住字形。
  if (text.fontFamily && !text.printerFont) return true
  // TSPL 中文点阵固件字库（TSS*/TST*）本身能打印中文，按指令直出。
  const nativeCjkFont = printer.driver === 'tspl' && printerFontEntry(text.printerFont, 'tspl')?.chinese === true
  if (/[^\x00-\x7F]/.test(value) && !nativeCjkFont && !printerCapabilities(printer).supportsNativeChinese) return true
  return textStyleNeedsRaster(text, printer)
}

/** 文本的样式/几何是否原生指令无法还原（不含「浏览器字体」与「中文」两条字体原因）。 */
function textStyleNeedsRaster(text: TextObj, printer: PrinterConfig): boolean {
  if (!rightAngle(text.rotation)) return true
  if (hasRotation(text.rotation) && !printerCapabilities(printer).supportsRotation) return true
  if (!isBlack(text.color)) return true
  if (text.printerFont) {
    const validFont = Boolean(printerFontEntry(text.printerFont, printer.driver)) || (printer.driver === 'tspl'
      ? /^Font[0-8]$/i.test(text.printerFont)
      : printer.driver === 'zpl'
        ? /^[A-Z0-9]$/i.test(text.printerFont)
        : printer.driver === 'cpcl'
          ? /^Font[0-7]$/i.test(text.printerFont)
          : printer.driver === 'epl'
            ? /^[1-5]$/.test(text.printerFont)
            : printer.driver === 'tpcl'
              ? /^(?:[A-F]|K)$/.test(text.printerFont)
              : false)
    if (!validFont) return true
  }
  const escposStyles = printer.driver === 'escpos' && (text.bold || text.underline || text.reverse)
  if ((!escposStyles && (text.bold || text.underline || text.reverse)) || text.italic || text.strikeout || text.backgroundColor) return true
  if (text.align === 'justify' || text.verticalAlign === 'middle' || text.verticalAlign === 'bottom') return true
  if (text.vertical || text.textType === 'multi' || text.lineWidth !== undefined ||
      (text.charSpacing ?? 0) !== 0 || (text.fontWidthScale ?? 1) !== 1 ||
      (text.lineSpacingMm ?? 0) !== 0) return true
  if (text.lineSpacing !== undefined && printer.driver !== 'escpos') return true
  if (text.arc || text.textType === 'circle') return true
  return false
}

/** 单个图元是否不能用原生指令还原（需要位图）。文本这里保持旧口径：不含浏览器字体原因。 */
export function primitiveNeedsRasterization(primitive: ResolvedPrintPrimitive, printer: PrinterConfig): boolean {
  const capabilities = printerCapabilities(printer)
  const object = primitive.object
  // 原生直线指令都是实线：虚线/点线等线型必须走对象位图。
  if (primitive.kind === 'line' && lineDashPatternMm((primitive.object as LineObj).dash)) return true
  // 反白（白码黑底）无法用原生 1D 条码命令表达，整条对象走位图。
  if (primitive.kind === 'barcode' && (primitive.object as BarcodeObj).barcodeOptions?.inverse === true) return true
  // 缩减量（BWR）只能按位图缩黑条；原生 1D 指令没有这个参数。
  if (primitive.kind === 'barcode' &&
    !TWO_DIMENSIONAL_SYMBOLOGIES.has((primitive.object as BarcodeObj).symbology) &&
    ((primitive.object as BarcodeObj).reductionMm ?? 0) > 0) return true
  // 用户横向拉伸的一维码：码宽是连续值，原生 BARCODE 只能按整数点，改走对象位图。
  // 「X 尺寸 = 固定宽度」同理：宽度由对象框决定，原生 BARCODE 没有对应参数。
  if (primitive.kind === 'barcode' &&
    !TWO_DIMENSIONAL_SYMBOLOGIES.has((primitive.object as BarcodeObj).symbology)) {
    const bar = primitive.object as BarcodeObj
    if (bar.barcodeStretch === true || bar.barcodeOptions?.xSizeFixed === true) return true
  }
  // ESC/POS 的 GS k 不画人读文字；要保证可见即所得，整条码走位图。
  if (printer.driver === 'escpos' && primitive.kind === 'barcode') {
    const bar = primitive.object as BarcodeObj
    if (bar.showText === true && bar.barcodeOptions?.humanPosition !== 'none') return true
  }
  // TPCL：原生字体文字走 PC，1D 条码走 XB；图形/图片继续位图（RFID 不支持）。
  if (printer.driver === 'tpcl') {
    if (primitive.kind === 'text') return !tpclNativeTextEligible(primitive.object as TextObj, primitive.value)
    if (primitive.kind === 'barcode') return !tpclNativeBarcodeEligible(primitive.object as BarcodeObj, primitive.value)
    return primitive.kind !== 'rfid'
  }
  // EPL2：文字满足原生 A 条件时不位图；图形/图片继续位图；1D 条码走通用判断（原生 B 或位图）。
  if (printer.driver === 'epl') {
    if (primitive.kind === 'text') return !eplNativeTextEligible(primitive.object as TextObj, primitive.value)
    if (primitive.kind === 'barcode') return !eplNativeBarcodeEligible(primitive.object as BarcodeObj, primitive.value)
    return primitive.kind !== 'rfid'
  }
  // SATO：原生 SATO 字库文字走 U/S/M/XL…，Code128 走 BG；其余位图。
  if (printer.driver === 'sato') {
    if (primitive.kind === 'text') return !satoNativeTextEligible(primitive.object as TextObj, primitive.value)
    if (primitive.kind === 'barcode') return !satoNativeBarcodeEligible(primitive.object as BarcodeObj, primitive.value)
    return primitive.kind !== 'rfid'
  }
  // PGL：原生 Code128 之外的图元全部走 PCX LOGO。
  if (printer.driver === 'pgl') {
    if (primitive.kind === 'text') return !pglNativeTextEligible(primitive.object as TextObj, primitive.value)
    if (primitive.kind === 'barcode') return !pglNativeBarcodeEligible(primitive.object as BarcodeObj, primitive.value)
    return primitive.kind !== 'rfid'
  }
  // BPLA：原生文字/一维码/二维码/线框圆；其余（表格、图片、复杂样式）走位图。
  if (printer.driver === 'bpla') {
    if (primitive.kind === 'text') return !bplaNativeTextEligible(primitive.object as TextObj, primitive.value)
    if (primitive.kind === 'barcode') return !bplaNativeBarcodeEligible(primitive.object as BarcodeObj, primitive.value)
    if (primitive.kind === 'rect') return !bplaNativeRectEligible(primitive.object as RectObj)
    if (primitive.kind === 'line') return !bplaNativeLineEligible(primitive.object as LineObj)
    return primitive.kind !== 'rfid'
  }
  if (primitive.kind === 'text') {
    const text = primitive.object as TextObj
    return /[\u0000-\u001f\u007f]/.test(primitive.value) || hasDynamicColor(text) || text.flipX === true || text.flipY === true || textStyleNeedsRaster(text, printer)
  }
  if (primitive.kind === 'barcode') {
    const bar = primitive.object as BarcodeObj
    // 人读文字的字号/字体/样式由独立 TEXT 或位图叠加，不改变条码柱体。
    // 只有「选了打印机字体 + 条码旋转」时独立文字无法跟随旋转，才把整条码位图化。
    if (bar.printerFont && !barcodeRotationIsZero(bar)) return true
  }
  // 打印机内建字库没有中文字形：条码人读文字含中文时退回对象位图。
  if (primitive.kind === 'barcode' && (primitive.object as BarcodeObj).printerFont && /[^\x00-\x7F]/.test(primitive.value)) return true
  // 二维码：原生 QRCODE/DMATRIX 指令既不按对象框定尺寸，也不会画供人识读文字 → 用对象位图，
  // 保证打印和画布完全一致（尺寸、人读内容都在）。
  if (primitive.kind === 'barcode' && TWO_DIMENSIONAL_SYMBOLOGIES.has((primitive.object as BarcodeObj).symbology)) return true
  if (printer.driver === 'escpos' && primitive.kind === 'barcode' &&
    !escPos1DData(primitive.object.symbology.toLowerCase(), primitive.value)) return true
  // CodaBar 隐藏起始符/终止符只影响“供人识读文字”，原生指令的文字由打印机按数据生成 → 退回对象位图。
  if (primitive.kind === 'barcode') {
    const bar = primitive.object as BarcodeObj
    if (bar.symbology === 'codabar' && bar.showText === true && bar.barcodeOptions?.codabarShowStartStop === false) return true
  }
  if (object.flipX || object.flipY) return true
  if (primitive.kind === 'barcode' && /[\u0000-\u001f\u007f]/.test(primitive.value)) return true
  if ((primitive.kind === 'rect' || primitive.kind === 'ellipse' || primitive.kind === 'barcode' || primitive.kind === 'line') && hasDynamicColor(object)) return true
  if ((printer.driver === 'tspl' || printer.driver === 'zpl') && primitive.kind === 'line') {
    const line = primitive.object as LineObj
    if (Math.abs(line.w) > 0.001 && Math.abs(line.h) > 0.001) return true
  }
  if (hasRotation(object.rotation) && !capabilities.supportsRotation) return true
  if (primitive.kind === 'ellipse' && !capabilities.supportsEllipse) return true
  if (printer.driver === 'escpos' && (primitive.kind === 'rect' || primitive.kind === 'line')) return true
  if (primitive.kind === 'image' && !capabilities.supportsBitmap) return true
  if (primitive.kind === 'table' && !capabilities.supportsTable) return true
  if (primitive.kind === 'rfid' && !capabilities.supportsRfid) return true
  if ((primitive.kind === 'rect' || primitive.kind === 'line' || primitive.kind === 'table' || primitive.kind === 'image') && Math.abs(object.rotation) > 0.001) return true
  if (primitive.kind === 'rect') {
    const rect = primitive.object as RectObj
    // 原生 BOX/^GB 只有直角：圆角矩形、椭圆及图形库里的其它形状必须用位图。
    if ((rect.shape ?? 'rect') !== 'rect') return true
    if (!isPaperFill(rect.fill) || !isBlack(rect.stroke)) return true
  }
  if (primitive.kind === 'line' && !isBlack((primitive.object as LineObj).stroke)) return true
  if (primitive.kind === 'table' && !isBlack((primitive.object as TableObj).borderColor)) return true
  if (primitive.kind === 'barcode' && (!capabilities.nativeBarcodes.has(primitive.object.symbology.toLowerCase()) || !rightAngle(object.rotation) || (printer.driver === 'cpcl' && [180, 270].includes(((Math.round(object.rotation / 90) % 4) + 4) % 4 * 90)))) return true
  if (primitive.kind === 'barcode' && hasUnsupportedBarcodeOptions(primitive.object, printer)) return true
  return false
}

export function sceneNeedsRasterization(scene: ResolvedPrintScene, printer: PrinterConfig): boolean {
  if ((scene.paperGeometry?.innerDiameterMm ?? 0) > 0) return true
  if ((scene.paperGeometry?.jointWidthMm ?? 0) > 0) return true
  return scene.primitives.some((primitive) => primitiveNeedsRasterization(primitive, printer))
}

/**
 * 图元能否单独裁成对象位图。
 *
 * - 弧形/圆形文字依赖整组布局；
 * - RFID 是写入指令，位图替代不了；
 * - ESC/POS 的栅格是顺序输出、没有坐标定位，非文本图元只能整页。
 */
export function primitiveIsolatable(primitive: ResolvedPrintPrimitive, printer: PrinterConfig): boolean {
  if (primitive.kind === 'rfid') return false
  if (primitive.kind === 'text') return textIsolatable(primitive.object as TextObj)
  return printer.driver !== 'escpos'
}

/** 这个图元最终会不会走对象位图（决定它是否受可打印区域裁剪约束）。 */
function plannedAsBitmap(primitive: ResolvedPrintPrimitive, printer: PrinterConfig): boolean {
  if (primitive.kind === 'rfid') return false
  if (!primitiveIsolatable(primitive, printer)) return false
  return primitive.kind === 'text'
    ? textNeedsBitmap(primitive.object as TextObj, primitive.value, printer)
    : primitiveNeedsRasterization(primitive, printer)
}

/**
 * 对象是否完整落在「可打印区域」内（带内径的光盘：外圆内、且不压住中心孔）。
 * 原生指令没有裁剪能力，只有对象位图能被遮罩裁掉；越界的原生图元只能整页位图。
 */
export function insidePrintableArea(scene: ResolvedPrintScene, object: LabelObject): boolean {
  const geometry = scene.paperGeometry
  const shape = scene.labelShape ?? geometry?.shape ?? 'rect'
  const hole = geometry?.innerDiameterMm ?? (shape === 'disc' ? 15 : 0)
  const joint = geometry?.jointWidthMm ?? 0
  const style = object as { strokeWidth?: number; borderWidth?: number }
  const box = rotatedObjectBounds(object, Math.max(style.strokeWidth ?? 0, style.borderWidth ?? 0) / 2)
  const points: Array<[number, number]> = [
    [box.x, box.y], [box.x + box.w, box.y], [box.x, box.y + box.h], [box.x + box.w, box.y + box.h]
  ]
  const cells = scene.labelCells?.length ? scene.labelCells : [{ x: 0, y: 0, widthMm: scene.widthMm, heightMm: scene.heightMm }]
  return cells.some((cell) => {
    const a = cell.widthMm / 2
    const b = cell.heightMm / 2
    const cx = cell.x + a
    const cy = cell.y + b
    if (!points.every(([x, y]) => Math.abs(x - cx) <= a + 1e-6 && Math.abs(y - cy) <= b + 1e-6)) return false
    if (shape === 'ellipse' || shape === 'disc') {
      const rx = shape === 'disc' ? Math.min(a, b) : a
      const ry = shape === 'disc' ? rx : b
      if (!points.every(([x, y]) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1 + 1e-6)) return false
    }
    if (shape === 'roundRect') {
      const r = roundRectRadiusMm(cell.widthMm, cell.heightMm, geometry?.cornerRadiusMm)
      if (!points.every(([x, y]) =>
        Math.hypot(Math.max(0, Math.abs(x - cx) - (a - r)), Math.max(0, Math.abs(y - cy) - (b - r))) <= r + 1e-6)) return false
    }
    if (joint > 0) {
      const horizontal = geometry?.jointOrientation === 'horizontal'
      const center = horizontal ? cy : cx
      const start = horizontal ? box.y : box.x
      const span = horizontal ? box.h : box.w
      if (start < center + joint / 2 && start + span > center - joint / 2) return false
    }
    if (hole <= 0) return true
    const dx = Math.abs(Math.max(box.x, Math.min(cx, box.x + box.w)) - cx)
    const dy = Math.abs(Math.max(box.y, Math.min(cy, box.y + box.h)) - cy)
    return (geometry?.innerShape === 'rectangle' ? Math.max(dx, dy) : Math.hypot(dx, dy)) > hole / 2
  })
}

/**
 * 场景是否**只能**整页位图。
 *
 * 除弧形/圆形文字、RFID、ESC/POS 的非文本图元外，所有「原生还原不了」的图元
 * （旋转/斜线/椭圆/不支持的码制…）都只把自己转成对象位图，不再拖累其它图元。
 */
/**
 * 同一页里是否出现同一逻辑标签的多个实例（例如多联拼版用拷贝铺满槽位）。
 * 这些实例的 `labelIndex` + 对象 id 相同，对象位图/占位符会互相覆盖，
 * 必须退回整页位图才能保证每个槽位都印出来。
 */
export function sceneHasRepeatedObjectInstances(scene: ResolvedPrintScene): boolean {
  const seen = new Set<string>()
  for (const primitive of scene.primitives) {
    const key = `${primitive.labelIndex}:${primitive.object.id}`
    if (seen.has(key)) return true
    seen.add(key)
  }
  return false
}

export function sceneNeedsPageBitmap(scene: ResolvedPrintScene, printer: PrinterConfig): boolean {
  // TSPL 软件 180° 旋转：整页位图才能保证所有图元一起旋转，避免逐对象锚点误差。
  if (printer.driver === 'tspl' && printer.rotate180 === true) return true
  // ESC/POS standard mode streams fields from the current position. An isolated
  // bitmap (or native barcode) carries neither the label X/Y nor field stacking.
  if (printer.driver === 'escpos' && (scene.primitives.length > 1 || scene.primitives.some((primitive) =>
    primitive.kind === 'image' || Math.abs(primitive.object.x) > 0.001 || Math.abs(primitive.object.y) > 0.001 ||
    plannedAsBitmap(primitive, printer)))) return true
  // 多联单元里越界的图元：可隔离的裁成对象位图，只有不可隔离的才整页。
  if (scene.primitives.some((primitive) => primitive.clipCell && !primitiveIsolatable(primitive, printer))) return true
  // 单标签里越界的图元：可隔离的走「对象位图 + 裁到标签」，不再整页位图；
  // 这样同页其它原生条码/文字仍保持原生。不可隔离的（RFID、ESC/POS 非文本）才整页。
  const outOfLabel = scene.primitives.filter((primitive) =>
    primitive.kind !== 'rfid' && !isPrimitiveFullyWithinLabel(scene, primitive)
  )
  if (outOfLabel.some((primitive) => !primitiveIsolatable(primitive, printer))) return true
  const needsPageForIsolation = scene.primitives.some((primitive) =>
    primitiveNeedsRasterization(primitive, printer) && !primitiveIsolatable(primitive, printer)
  )
  if (needsPageForIsolation) return true
  // 带内径的光盘 / 双联中缝：原生图元压到不可打印区域时无法裁剪，退回整页位图。
  const shape = scene.labelShape ?? scene.paperGeometry?.shape ?? 'rect'
  const hasHoleOrJoint = (scene.paperGeometry?.innerDiameterMm ?? 0) > 0 || (scene.paperGeometry?.jointWidthMm ?? 0) > 0
  if (hasHoleOrJoint) {
    // 光盘/双联：原生图元压到不可打印区无法用对象位图裁剪，必须整页。
    return scene.primitives.some((primitive) =>
      primitive.kind !== 'rfid' && !insidePrintableArea(scene, primitive.object) && !plannedAsBitmap(primitive, printer)
    )
  }
  if (shape !== 'rect') {
    // 圆角/椭圆纸型：会走对象位图的图元可用同一纸型 mask 裁剪；原生图元仍整页。
    const goesToBitmap = (primitive: ResolvedPrintPrimitive): boolean =>
      plannedAsBitmap(primitive, printer) ||
      (!primitive.clipCell && !isPrimitiveFullyWithinLabel(scene, primitive) && primitiveIsolatable(primitive, printer))
    return scene.primitives.some((primitive) =>
      primitive.kind !== 'rfid' && !insidePrintableArea(scene, primitive.object) && !goesToBitmap(primitive)
    )
  }
  return false
}

export interface PrintModeHint {
  /**
   * native = 全部原生指令；mixed = 指令直连 + 个别元素单独位图；
   * raster = 只能整页位图；driver = Windows 驱动打印；file = 输出指令文件。
   */
  mode: 'native' | 'mixed' | 'raster' | 'driver' | 'file'
  /** 走位图的原因（native / mixed / driver / file 时为 null）。 */
  reason: string | null
}

/**
 * 供界面展示的「当前打印方式 + 原因」。
 *
 * 判定与 `sceneNeedsRasterization` 共用同一批条件，这里只是把最常见的触发点
 * 翻译成人话；顺序与真正打印时的判定一致，保证提示和实际行为不打架。
 */
export function printModeHint(scene: ResolvedPrintScene, printer: PrinterConfig): PrintModeHint {
  // 端口类型先决定走哪条链路，跟版面能否用指令还原无关：
  // 驱动端口由 Chromium 交给 Windows 驱动（会弹系统打印对话框），文件端口写指令文件（会弹保存对话框）。
  if (printer.port.type === 'driver') return { mode: 'driver', reason: null }
  if (printer.port.type === 'file') return { mode: 'file', reason: null }
  if (printer.driver === 'tspl' && printer.rotate180 === true) return { mode: 'raster', reason: 'TSPL 180° 软件旋转需要整页位图' }
  // 只有整页位图才是「清晰度较低」；个别元素走对象位图时其余仍是原生指令。
  if (!sceneNeedsPageBitmap(scene, printer)) return { mode: sceneNeedsRasterization(scene, printer) ? 'mixed' : 'native', reason: null }
  const capabilities = printerCapabilities(printer)
  if ((scene.paperGeometry?.jointWidthMm ?? 0) > 0) return { mode: 'raster', reason: '标签带中缝' }
  if ((scene.paperGeometry?.innerDiameterMm ?? 0) > 0) return { mode: 'raster', reason: '标签带内径' }
  for (const primitive of scene.primitives) {
    const object = primitive.object
    const bar = primitive.kind === 'barcode' ? (object as BarcodeObj) : null
    if (bar?.barcodeOptions?.inverse === true) return { mode: 'raster', reason: '条码反白需要位图输出' }
    if (bar && barcodeHasCustomTextStyle(bar, printer.driver)) {
      return { mode: 'raster', reason: '条码的可读文字用了自定义字体样式' }
    }
    if (object.flipX || object.flipY) return { mode: 'raster', reason: '对象被翻转' }
    if ((primitive.kind === 'text' || primitive.kind === 'rect' || primitive.kind === 'ellipse' || primitive.kind === 'barcode' || primitive.kind === 'line') && hasDynamicColor(object)) {
      return { mode: 'raster', reason: '对象使用了动态/渐变颜色' }
    }
    if (primitive.kind === 'text') {
      const text = primitive.object as TextObj
      if (!isBlack(text.color)) return { mode: 'raster', reason: '文字不是黑色' }
      if (text.printerFont) {
        const validFont = printer.driver === 'tspl' ? /^Font[0-8]$/i.test(text.printerFont) : printer.driver === 'zpl' ? /^[A-Z0-9]$/i.test(text.printerFont) : printer.driver === 'cpcl' ? /^Font[0-7]$/i.test(text.printerFont) : printer.driver === 'epl' ? /^[1-5]$/.test(text.printerFont) : printer.driver === 'tpcl' ? /^(?:[A-F]|K)$/.test(text.printerFont) : printer.driver === 'sato' ? SATO_NATIVE_FONTS.has(text.printerFont) : printer.driver === 'bpla' ? BPLA_NATIVE_FONTS.has(text.printerFont) : printer.driver === 'pgl' ? true : false
        if (!validFont) return { mode: 'raster', reason: `打印机字体「${text.printerFont}」当前驱动不支持` }
      }
      if (!rightAngle(object.rotation)) return { mode: 'raster', reason: '文字有非 90° 的旋转' }
      if (text.italic || text.strikeout || text.backgroundColor) return { mode: 'raster', reason: '文字带打印机不支持的样式' }
      if (printer.driver !== 'escpos' && (text.bold || text.underline || text.reverse)) return { mode: 'raster', reason: '文字带打印机不支持的样式' }
    }
    if (primitive.kind === 'barcode' && (!capabilities.nativeBarcodes.has((object as BarcodeObj).symbology.toLowerCase()) || !rightAngle(object.rotation))) {
      return { mode: 'raster', reason: '该码制或旋转角度打印机不支持原生绘制' }
    }
    if (primitive.kind === 'image' && !capabilities.supportsBitmap) return { mode: 'raster', reason: '打印机不支持位图' }
  }
  return { mode: 'raster', reason: '当前驱动无法用指令还原版面' }
}

import type { DataCtx, DataSource, LengthLimit, Substr, TextFormat } from './datasource'
import type { RectShape } from './shapes'
import { round2 } from './units'
import { applyAffine, identityAffine, multiplyAffine, rotationAround } from './transform'

export type ObjType = 'text' | 'barcode' | 'rfid' | 'rect' | 'line' | 'ellipse' | 'table' | 'image' | 'group'

/** 帮助 color_main.html：对象的颜色变化模式有以下几种。 */
export type ColorChangeMode = 'fixed' | 'random' | 'indexByContent' | 'indexVar' | 'valueVar' | 'index' | 'rgb'

/** 帮助 color_main.html：直线/矩形/图片整体变色；文字整体或逐字符；条码整体/按行列（区块）/渐变。 */
export type ColorChangeGranularity = 'solid' | 'char' | 'block' | 'gradient'

export interface ColorChangeConfig {
  mode: ColorChangeMode
  tableSource: 'shared' | 'private'
  privateTable: string[]
  changeMode: ColorChangeGranularity
  blockRows: number
  blockCols: number
  variableName: string
  /** 「颜色索引」「RGB颜色值」模式下直接输入的内容（`示例：1,2,3` / `#FF0000 | #00FF00`）。 */
  inputValue?: string
}

/**
 * 帮助 color_main.html：颜色索引表包括十个预先定义的颜色，分别对应索引 0 到 9。
 * 新建对象与空索引表都以此表起手（DIFF-27 ②）。
 */
export const DEFAULT_COLOR_INDEX_TABLE: string[] = [
  '#000000', '#FF0000', '#00FF00', '#0000FF', '#FFFF00',
  '#FF00FF', '#00FFFF', '#808080', '#FF8000', '#8000FF'
]

export const COLOR_CHANGE_MODES: { value: ColorChangeMode; label: string }[] = [
  { value: 'fixed', label: '固定颜色' },
  { value: 'random', label: '随机颜色' },
  { value: 'indexByContent', label: '以数据源内容为索引' },
  { value: 'indexVar', label: '颜色索引变量' },
  { value: 'valueVar', label: '颜色值变量' },
  { value: 'index', label: '颜色索引' },
  { value: 'rgb', label: 'RGB颜色值' }
]

export const COLOR_GRANULARITY_LABELS: Record<ColorChangeGranularity, string> = {
  solid: '整体变色',
  char: '逐字符变色',
  block: '按区块变色',
  gradient: '渐变变色'
}

const GRANULARITY_BY_TYPE: Partial<Record<ObjType, ColorChangeGranularity[]>> = {
  text: ['solid', 'char'],
  barcode: ['solid', 'block', 'gradient'],
  line: ['solid'],
  rect: ['solid'],
  ellipse: ['solid'],
  image: ['solid']
}

/** 该对象类型允许的变色粒度（帮助 color_main.html）。不支持可变颜色的类型返回空数组。 */
export function colorGranularityOptions(type: ObjType): ColorChangeGranularity[] {
  return GRANULARITY_BY_TYPE[type] ?? []
}

export function supportsColorChange(type: ObjType): boolean {
  return colorGranularityOptions(type).length > 0
}

/**
 * 帮助 color_main.html：图片只有单色的黑白图片支持可变颜色。
 * 数据源图片在 原版 中是单色位图；嵌入/链接的彩色图片不支持。
 */
export function imageSupportsVariableColor(obj: { imgType?: string; src?: string }, ctx?: DataCtx): boolean {
  if (obj.imgType === 'datasource') return true
  const src = obj.src ?? ''
  if (ctx?.images && src && ctx.images[src]) return true
  return false
}

/**
 * 帮助 color_main.html：多个颜色数值需要使用“,”或者“|”分隔开。
 * 索引值同样支持这两种写法（DIFF-27 ③）。
 */
export function parseColorValues(text: string | undefined | null): string[] {
  return (text ?? '').split(/[,|]/).map((part) => part.trim()).filter((part) => part.length > 0)
}

/**
 * 帮助 color_main.html 的颜色索引值计算方法：
 * 数字 0~9 以数字本身；字母 A~Z / a~z 以（内码 - A) Mod 10；其它字符以内码 Mod 10。
 */
export function colorIndexForChar(ch: string): number {
  const code = ch.charCodeAt(0)
  if (!Number.isFinite(code)) return 0
  if (code >= 48 && code <= 57) return code - 48
  if ((code >= 65 && code <= 90) || (code >= 97 && code <= 122)) return Math.abs(code - 65) % 10
  return code % 10
}

interface BaseObj {
  id: string
  type: ObjType
  x: number
  y: number
  w: number
  h: number
  rotation: number
  visible?: boolean
  locked?: boolean
  /** 所属图层 id（019）。缺失/未知一律归默认图层。 */
  layerId?: string
  suppressPrint?: boolean
  flipX?: boolean
  flipY?: boolean
  note?: string
  /**
   * 对象名称标识（真机「常规」页的 `对象名称标识：`，见 probe-44-two-objects-tree.txt）。
   * 只是模板里的一个可读标识，不参与渲染/打印。
   */
  name?: string
  backgroundTransparent?: boolean
}

export interface TextObj extends BaseObj {
  type: 'text'
  colorChange?: ColorChangeConfig
  fontFamily: string
  fontSize: number
  bold: boolean
  italic?: boolean
  underline?: boolean
  strikeout?: boolean
  reverse?: boolean
  align: 'left' | 'center' | 'right' | 'justify'
  color: string
  backgroundColor?: string
  source: DataSource
  format?: TextFormat
  substr?: Substr
  lengthLimit?: LengthLimit
  charTemplate?: string
  printerFont?: string
  fontWidthScale?: number
  charSpacing?: number
  textDock?: 'both' | 'left' | 'right' | 'center'
  arc?: boolean
  textType?: 'single' | 'multi' | 'circle'
  /** 竖排（020）：字符从上到下排布；单行 / 多行有效，圆形不适用 */
  vertical?: boolean
  verticalAlign?: 'top' | 'middle' | 'bottom'
  /** 文本行宽度（毫米）；多行文字使用它作为换行边界。 */
  lineWidth?: number
  /** 行间距（毫米），缺省按字号的 20% 计算。 */
  lineSpacingMm?: number
  lineSpacing?: number
  arcAngle?: number
  arcExtent?: number
  arcRadius?: number
  arcDir?: 'cw' | 'ccw'
  arcTextDir?: 'out' | 'in'
  subSources?: DataSource[]
}

/** 文字类型缺省为单行（与真机属性页默认一致）；单行不支持换行。 */
export function isSingleLineText(text: Pick<TextObj, 'textType'>): boolean {
  return text.textType === undefined || text.textType === 'single'
}

/** 圆形文字的默认弧度：整圆 360°。 */
export const DEFAULT_ARC_EXTENT_DEG = 360

/** 单行文本值：去掉回车/换行符（含 <CR>/<LF> 解码后的字符），保证只占一行。 */
export function singleLineTextValue(value: string): string {
  return value.replace(/[\r\n]+/g, '')
}

/**
 * 横向多行文本：宽度由用户设定/拉伸，高度随折行自动计算，不能被纵向拉伸。
 * 与渲染分支保持一致（`textType === 'multi' || lineWidth !== undefined` 走 Textbox）。
 */
export function isHorizontalMultilineText(text: Pick<TextObj, 'textType' | 'lineWidth' | 'vertical' | 'arc'>): boolean {
  return !text.vertical && !text.arc && text.textType !== 'circle' && (text.textType === 'multi' || text.lineWidth !== undefined)
}

export interface BarcodeOptions {
  gs1?: boolean
  /** 原版 exposes X size in mil; xSizeMm is retained as the print-unit mirror. */
  xSizeMil?: number
  xSizeMm?: number
  /**
   * 真机 `X 尺寸(&X):` 下拉的**最后一项 `固定宽度`**（`probe-sym-pdf417-combos.txt` combo[2]）：
   * 不指定窄条宽度，由对象宽度决定 —— 与「给了 mil 值」是互斥的两种状态。
   */
  xSizeFixed?: boolean
  w2n?: number
  charset?: 'auto' | 'a' | 'b' | 'c' | 'manual'
  eclevel?: string
  encoding?: 'ansi' | 'utf8'
  /**
   * QR Code 的「图标区域：」——真机是 31 项下拉（`无` + `1`…`30`，默认 `无`），值是留白的模块数，
   * 不是布尔开关（`probe-sym-qrcode-combos.txt` combo[5]：`count=31 sel=0 cur='无'`）。
   * 旧文档里的 `qrIconArea: true` 在归一化时迁移为 `qrIconAreaSize: 1`。
   */
  qrIconAreaSize?: number
  /** QR / 微型二维码的中心图标：内嵌 PNG data URL（已二值化、背景透明）。 */
  qrIconImage?: string
  /** 中心图标宽度占码宽的百分比（5–40，默认 20）。 */
  qrIconSizePct?: number
  truncated?: boolean
  code39Stars?: boolean
  code39Check?: 'none' | 'mod10' | 'mod43' | 'library'
  eanAddon?: 'none' | '2' | '5'
  itf14Check?: boolean
  itf14Bearer?: boolean
  /** 真机 ITF 14 的「保护框(&R)」是 3 项下拉（无/方框/保护条）；保留 itf14Bearer 兼容旧文档 */
  itf14BearerMode?: 'none' | 'box' | 'bar'
  itf14BearerRatio?: number
  itf14QuietRatio?: number
  hanxinVersion?: string
  hanxinKeyId?: string
  /** 二维码/矩阵码的「符号版本」：真机 QR 41 项、Data Matrix 31 项、Micro QR 5 项（都含「自动」） */
  qrVersion?: string
  dmVersion?: string
  microQrVersion?: string
  itf25Check?: boolean
  codabarCheck?: 'none' | 'mod10' | 'library'
  codabarStart?: 'a' | 'b' | 'c' | 'd'
  codabarStop?: 'a' | 'b' | 'c' | 'd'
  /** 供人识读文字里是否显示 CodaBar 的起始符/终止符（编码本身始终带起始符/终止符）。缺省 = 显示。 */
  codabarShowStartStop?: boolean
  /** Pharmacode 双轨（Two-track）编码；缺省 = 单轨。 */
  pharmacodeTwoTrack?: boolean
  /** 反白（白码黑底）：Data Matrix 等码制按反相输出。 */
  inverse?: boolean
  rssGs1?: boolean
  rssType?: 'omni' | 'truncated' | 'stacked' | 'stackedomni' | 'limited' | 'expanded' | 'expandedstacked'
  /** 层排类（层排式/全向层排式/层排扩展式）的行分隔符高度，单位 X。 */
  rssSep?: number
  humanPosition?: 'default' | 'below' | 'above' | 'none'
  humanAlign?: 'left' | 'center' | 'right' | 'justify'
  humanOffsetMm?: number
  datamatrixEcc?: 'ECC200'
  /**
   * PDF 417 `层数(&R):` = 符号的**行数**（真机 89 项下拉 `自动` + 3…90，默认 `自动`）。
   * 帮助 `label_object_page_barcode_pdf417.html`：层数 = 每层的高度（默认 X 的三倍），
   * 不是行数；转发 bwip-js 的 `rowmult`，实际行数由编码器按数据/纠错/列数自动计算。
   */
  pdf417Rows?: number
  /** PDF 417 `列数(&C):` = 符号的**列数**（真机 31 项下拉 `自动` + 1…30，默认 `自动`），转发 bwip-js `columns`。 */
  pdf417Columns?: number
  /** PDF417 数据压缩模式（复刻版调试项；LabelShop 本身由引擎自动选择）。 */
  pdf417Compaction?: 'auto' | 'text' | 'byte' | 'numeric'
}

/** 二维码（矩阵码）：原生条码指令画不出供人识读文字，尺寸也不按对象框走 —— 打印统一用对象位图。 */
export const TWO_DIMENSIONAL_SYMBOLOGIES: ReadonlySet<string> = new Set([
  'qrcode', 'microqrcode', 'datamatrix', 'pdf417', 'hanxin'
])

/** ITF-14 保护框模式：未设置时默认「方框」；旧文档显式 itf14Bearer=false 视为无。 */
export function itf14BearerModeOf(options?: Pick<BarcodeOptions, 'itf14BearerMode' | 'itf14Bearer'>): 'none' | 'box' | 'bar' {
  if (options?.itf14BearerMode) return options.itf14BearerMode
  return options?.itf14Bearer === false ? 'none' : 'box'
}

export interface BarcodeObj extends BaseObj {
  type: 'barcode'
  symbology: string
  showText: boolean
  /** 人读字符的字体属性；模型单位与 TextObj 一致（字号、字间距均为毫米）。 */
  fontFamily?: string
  /** 供人识读文字使用打印机内建字库（TSPL Font0-8 / ZPL A-Z、0 / CPCL Font0-7）时的字库标识。 */
  printerFont?: string
  fontSize?: number
  bold?: boolean
  italic?: boolean
  underline?: boolean
  strikeout?: boolean
  reverse?: boolean
  fontWidthScale?: number
  charSpacing?: number
  color?: string
  /** 缩减量（毫米）：真机条码页在 EAN/UPC 码制下的「缩减量」，用于压低条码高度
   *  （.lsdx 里就是 barcode 元素的 reduction 属性）。 */
  reductionMm?: number
  colorChange?: ColorChangeConfig
  source: DataSource
  format?: TextFormat
  substr?: Substr
  lengthLimit?: LengthLimit
  charTemplate?: string
  subSources?: DataSource[]
  barcodeOptions?: BarcodeOptions
  /**
   * 可变长度数据的对齐（帮助 label_object_barcode.html）：条码数据长度不一致时
   * 控制条码在对象框内的摆位，居中对齐时长度变化后仍保持中间对齐。
   */
  barcodeAlign?: 'left' | 'center' | 'right'
  /**
   * 一维码横向被用户拉伸：码区按对象框宽度连续缩放，而不是按 X 尺寸的整数打印点跳变。
   * 打印时该对象转位图，保证所见即所得。
   */
  barcodeStretch?: boolean
}

/**
 * 条码 HRI 文字行高（相对字号）。LabelShop 实测：8pt 的文字块约 1.1×字号 + 垂直偏移
 * （s001 框高 14.13 − 码高 10.00 = 4.13mm，8pt=2.82mm → 1.1× + 1mm）。复刻版原来用 1.5×，
 * 导致框高/柱高比 LabelShop 少 1mm、HRI 位图多出无谓留白。
 */
export const BARCODE_HRI_LINE_HEIGHT = 1.1

/**
 * 一维码供人识读文字占用的高度（毫米）。对象框高度是**含文字**的整高：
 * 画布上柱体只占「框高 − 这一段」，打印指令也必须给文字让出同样的高度，
 * 否则打印出来的条码/数字会比画布整体偏下。
 */
const EAN_UPC_SYMBOLOGIES = new Set(['ean13', 'ean8', 'upca', 'upce'])

/** 是否走 EAN/UPC 标准人读文字布局（首位在静区、数字贴柱体、保护条延伸到文字区）。 */
export function isEanUpcStandardHumanText(
  symbology: string | undefined,
  options?: { humanPosition?: string; inverse?: boolean }
): boolean {
  return Boolean(symbology && EAN_UPC_SYMBOLOGIES.has(symbology)) &&
    options?.humanPosition !== 'above' &&
    options?.humanPosition !== 'none' &&
    options?.inverse !== true
}

/**
 * 供人识读文字相对柱体的实际垂直偏移（毫米）。
 * EAN/UPC 标准布局里数字始终贴住柱体、填满保护条脚区间，不受旧模板遗留的垂直偏移影响。
 */
export function barcodeHumanTextOffsetMm(
  style: { symbology?: string },
  options?: { humanOffsetMm?: number; humanPosition?: string; inverse?: boolean }
): number {
  if (isEanUpcStandardHumanText(style.symbology, options)) return 0
  return Math.max(0, options?.humanOffsetMm ?? 0)
}

export function barcodeHumanTextBlockMm(
  style: { fontSize?: number; symbology?: string },
  options?: { humanOffsetMm?: number; humanPosition?: string; inverse?: boolean }
): number {
  const fontSizeMm = style.fontSize ?? (8 * 25.4) / 72
  return fontSizeMm * BARCODE_HRI_LINE_HEIGHT + barcodeHumanTextOffsetMm(style, options)
}

/**
 * 一维码 X 尺寸（或对象宽/高）变化时同步缩放供人识读文字：
 * - 字号随 X 尺寸等比放大，让数字字组保持充满两侧保护条脚之间的区间；
 * - 字宽按横向拉伸倍数缩放（纵向拉伸时反向补偿，避免单方向拉伸把字压扁/拉高）；
 * - 对象框高度补上文字块的高度差，码高（柱体高度）保持不变。
 */
export function scaleBarcodeHri(
  bar: BarcodeObj,
  widthFactor: number,
  heightFactor = 1
): { fontSize: number; fontWidthScale: number; h: number } | null {
  if (!(widthFactor > 0) || !(heightFactor > 0) || !Number.isFinite(widthFactor) || !Number.isFinite(heightFactor)) return null
  if (Math.abs(widthFactor - 1) < 1e-6 && Math.abs(heightFactor - 1) < 1e-6) return null
  // 文字大小跟随变化幅度更大的方向：横向拉宽（X 尺寸）时跟随宽度，拉伸/压缩高度时跟随高度，
  // 角手柄等比拉伸时两者一致；忽略另一个方向因 0.1mm 吸附产生的极小抖动。
  const scale = Math.abs(widthFactor - 1) >= Math.abs(heightFactor - 1) ? widthFactor : heightFactor
  const oldFontSize = bar.fontSize ?? (8 * 25.4) / 72
  const oldBlock = barcodeHumanTextBlockMm(bar, bar.barcodeOptions)
  const fontSize = round2(Math.max(0.1, oldFontSize * scale))
  if (Math.abs(fontSize - oldFontSize) < 1e-6 && Math.abs(widthFactor - 1) < 1e-6) return null
  const newBlock = barcodeHumanTextBlockMm({ fontSize }, bar.barcodeOptions)
  const oldWidthScale = bar.fontWidthScale ?? 1
  const fontWidthScale = round2(Math.max(0.1, Math.min(10, oldWidthScale * widthFactor / scale)))
  const h = round2(Math.max(0.1, (bar.h - oldBlock) * heightFactor + newBlock))
  return { fontSize, fontWidthScale, h }
}

export interface RfidObj extends BaseObj {
  type: 'rfid'
  bank: 'EPC' | 'USER' | 'TID'
  source: DataSource
  subSources?: DataSource[]
  lock: boolean
  accessPwd?: string
  killPwd?: string
  readerType?: string
  startBlock?: number
  dataType?: 'hex' | 'ascii' | 'auto'
  pcWord?: string
  codeHead?: string
  codeLen?: number
  lockOp?: 'lock' | 'unlock' | 'permanent'
  /** 五个 RFID 存储/口令区各自的访问控制；none/lock/unlock 与 原版 对齐。 */
  accessControl?: {
    epc: 'none' | 'lock' | 'unlock'
    user: 'none' | 'lock' | 'unlock'
    tid: 'none' | 'lock' | 'unlock'
    accessPassword: 'none' | 'lock' | 'unlock'
    killPassword: 'none' | 'lock' | 'unlock'
  }
  format?: TextFormat
  substr?: Substr
  lengthLimit?: LengthLimit
  charTemplate?: string
}

export interface RectObj extends BaseObj {
  type: 'rect'
  colorChange?: ColorChangeConfig
  fill: string
  stroke: string
  strokeWidth: number
  /** 图形对象统一模型：矩形、圆角矩形、椭圆或图形库中的其它形状。 */
  shape?: RectShape
  cornerRadius?: number
  fillEnabled?: boolean
}

export type LineDashStyle = 'solid' | 'dash' | 'dot' | 'dashDot' | 'dashDotDot' | 'longDash'

/** 直线/斜线可选的线型；patternMm 是「实线段, 空白段…」的毫米长度（实线为空）。 */
export const LINE_DASH_PRESETS: ReadonlyArray<{
  value: LineDashStyle
  label: string
  patternMm: readonly number[]
}> = [
  { value: 'solid', label: '实线', patternMm: [] },
  { value: 'dash', label: '虚线', patternMm: [3, 2] },
  { value: 'dot', label: '点线', patternMm: [0.5, 1.5] },
  { value: 'dashDot', label: '点划线', patternMm: [3, 1.5, 0.5, 1.5] },
  { value: 'dashDotDot', label: '双点划线', patternMm: [3, 1.5, 0.5, 1.5, 0.5, 1.5] },
  { value: 'longDash', label: '长虚线', patternMm: [6, 2] }
]

export function isLineDashStyle(value: unknown): value is LineDashStyle {
  return value === 'solid' || value === 'dash' || value === 'dot' || value === 'dashDot' || value === 'dashDotDot' || value === 'longDash'
}

/** 线型对应的虚线节距（毫米）；实线/未设置返回 undefined。 */
export function lineDashPatternMm(dash: LineDashStyle | undefined): readonly number[] | undefined {
  if (!dash || dash === 'solid') return undefined
  const pattern = LINE_DASH_PRESETS.find((preset) => preset.value === dash)?.patternMm
  return pattern && pattern.length ? pattern : undefined
}

export interface LineObj extends BaseObj {
  type: 'line'
  colorChange?: ColorChangeConfig
  stroke: string
  strokeWidth: number
  /** 线型：缺省为实线。 */
  dash?: LineDashStyle
}

export interface EllipseObj extends BaseObj {
  type: 'ellipse'
  colorChange?: ColorChangeConfig
  fill: string
  stroke: string
  strokeWidth: number
  /** 旧版 ellipse 类型保留用于导入兼容，新对象统一使用 RectObj.shape。 */
  shape?: 'ellipse'
  cornerRadius?: number
  fillEnabled?: boolean
}

export interface TableObj extends BaseObj {
  type: 'table'
  rows: number
  cols: number
  borderWidth: number
  borderColor: string
  colWidths?: number[]
  rowHeights?: number[]
  keepSize?: boolean
  merges?: Array<{ r: number; c: number; r2: number; c2: number }>
}

export interface ImageObj extends BaseObj {
  type: 'image'
  colorChange?: ColorChangeConfig
  src: string
  imgType?: 'embed' | 'link' | 'datasource' | 'directory'
  linkPath?: string
  /** 导入时识别出的 LabelShop 云图片文件名；另存为本地模板时据此把图片复制到用户目录。 */
  cloudImage?: string
  /** 帮助 label_object_page_picture.html：打印时未找到图片该如何处理。
   *  error=按原样中止输出（默认，保持「缺图必须报错」的既有语义）；
   *  skip=忽略该对象不输出；placeholder=画占位框。 */
  missingImage?: 'error' | 'skip' | 'placeholder'
  source?: DataSource
  /** 数据源图片的附加子串（与文字/条码子串一致，按顺序连接成图片路径）。 */
  subSources?: DataSource[]
  imageFit?: 'original' | 'scale' | 'fit' | 'fitBox'
  keepAspect?: boolean
  imageAlign?: 'center' | 'topLeft' | 'topCenter' | 'topRight' | 'middleRight' | 'bottomRight' | 'bottomCenter' | 'bottomLeft' | 'middleLeft'
  widthPercent?: number
  heightPercent?: number
  /**
   * 单色打印时的转换方式：
   * - dither（默认）：照片/灰度图用抖动保留明暗层次；
   * - threshold：文档/PDF 页等以细线和小字为主的内容按自适应阈值转为纯黑白，避免抖动把线条打碎。
   */
  monoMode?: 'dither' | 'threshold'
}

export interface GroupObj extends BaseObj { type: 'group'; children: LabelObject[] }

export function directoryImageAt(paths: readonly string[], labelIndex: number): string {
  if (!paths.length) return ''
  return paths[(Math.max(1, labelIndex) - 1) % paths.length] ?? ''
}

/** 数据源图片的文件地址：数据源给出完整路径时直接使用；给出文件名时拼到图片目录后。 */
export function resolveImageDataSourcePath(directory: string | undefined, name: string): string {
  const value = name.trim()
  if (!value) return ''
  if (/^(?:[A-Za-z]:[\\/]|\\\\|\/)/.test(value)) return value
  const dir = (directory ?? '').trim().replace(/[\\/]+$/, '')
  return dir ? `${dir}/${value}` : value
}

export type LabelObject = TextObj | BarcodeObj | RfidObj | RectObj | LineObj | EllipseObj | TableObj | ImageObj | GroupObj

export function findObjectById(objects: LabelObject[], id: string | null | undefined): LabelObject | undefined {
  if (!id) return undefined
  for (const object of objects) {
    if (object.id === id) return object
    if (object.type === 'group') {
      const nested = findObjectById(object.children, id)
      if (nested) return nested
    }
  }
  return undefined
}

function translateObject(object: LabelObject, dx: number, dy: number): LabelObject {
  if (object.type !== 'group') return { ...object, x: round2(object.x + dx), y: round2(object.y + dy) }
  return { ...object, x: round2(object.x + dx), y: round2(object.y + dy), children: object.children.map((child) => translateObject(child, dx, dy)) }
}

/** Update a nested object without flattening the group model. */
/** 把同一份补丁应用到多个对象（多选格式操作：字体/加粗等）。未知 id 忽略。 */
export function updateObjectsById(objects: LabelObject[], ids: readonly string[], patch: Partial<LabelObject>): LabelObject[] {
  if (!ids.length) return objects
  return ids.reduce((list, id) => updateObjectById(list, id, patch), objects)
}

export function updateObjectById(objects: LabelObject[], id: string, patch: Partial<LabelObject>): LabelObject[] {
  return objects.map((object) => {
    if (object.id === id) {
      let merged = { ...object, ...patch } as LabelObject
      if (object.type === 'group') {
        const dx = typeof patch.x === 'number' ? patch.x - object.x : 0
        const dy = typeof patch.y === 'number' ? patch.y - object.y : 0
        if (dx || dy) merged = { ...merged, children: object.children.map((child) => translateObject(child, dx, dy)) } as LabelObject
      }
      return merged
    }
    return object.type === 'group' ? { ...object, children: updateObjectById(object.children, id, patch) } : object
  })
}

export function removeObjectById(objects: LabelObject[], id: string): LabelObject[] {
  return objects.filter((object) => object.id !== id).map((object) => object.type === 'group' ? { ...object, children: removeObjectById(object.children, id) } : object)
}

/**
 * Remove the dataset binding from every object in a document, including
 * objects nested in groups and secondary data sources. Keeping this operation
 * in the domain layer prevents UI code from accidentally updating only the
 * top-level object array.
 */
export function replaceDatasetReferences(objects: LabelObject[], datasetName: string): LabelObject[] {
  let changed = false
  const replaceSource = (source: unknown): unknown => {
    if (!source || typeof source !== 'object') return source
    const value = source as { kind?: string; dataset?: string }
    if (value.kind !== 'database' || value.dataset !== datasetName) return source
    changed = true
    return { kind: 'constant', value: '' }
  }
  const walk = (items: LabelObject[]): LabelObject[] => items.map((object) => {
    let next = object as LabelObject
    if ('source' in object && object.source) {
      const source = replaceSource(object.source)
      if (source !== object.source) next = { ...next, source } as LabelObject
    }
    if ('subSources' in object && object.subSources) {
      const subSources = object.subSources.map((source) => replaceSource(source) as typeof source)
      if (subSources.some((source, index) => source !== object.subSources?.[index])) next = { ...next, subSources } as LabelObject
    }
    if (object.type === 'group') {
      const children = walk(object.children)
      if (children !== object.children) next = { ...object, children } as LabelObject
    }
    return next
  })
  const result = walk(objects)
  return changed ? result : objects
}

/**
 * 新引入一个数据集时，把「绑定还悬空」的数据库数据源接上它。
 *
 * 导入 lsdx 时保留的绑定（如 Database1 / 商品名称）在数据集引进来之前是悬空的；
 * 新数据集里有同名字段就改绑过去，用户不必逐个对象重选。已经绑在有效数据集上的对象不动。
 */
/** 原版 LabelShop 对没有列名的数据库字段使用「字段 1 / 字段 2 …」默认名。 */
function unnamedDatabaseColumnIndex(field: string): number | null {
  const match = /^(?:字段|field)\s*(\d+)$/i.exec(field.trim())
  if (!match) return null
  const index = Number.parseInt(match[1], 10) - 1
  return Number.isInteger(index) && index >= 0 ? index : null
}

/** 无首行列名的文件数据集由 normalizeDataset / fileToDataset 自动命名为「列1 / 列2 …」。 */
function looksHeaderlessGeneratedColumns(columns: readonly string[]): boolean {
  return columns.length > 0 && columns.every((column, index) => column === `列${index + 1}`)
}

export function rebindMissingSources(
  objects: LabelObject[],
  datasetName: string,
  columns: readonly string[],
  existingDatasets: readonly string[],
  hasHeader?: boolean
): LabelObject[] {
  const fields = new Set(columns)
  const living = new Set(existingDatasets)
  // 模版默认列无名字（如 .lsdx 的「字段 1」），新数据集也排除了首行列名时，
  // 按列序号把模板绑定接到新数据集对应列上。
  const headerless = hasHeader === false || (hasHeader === undefined && looksHeaderlessGeneratedColumns(columns))
  const resolveField = (field: string | undefined): string | undefined => {
    if (!field) return undefined
    if (fields.has(field)) return field
    if (!headerless) return undefined
    const index = unnamedDatabaseColumnIndex(field)
    return index !== null ? columns[index] : undefined
  }
  let changed = false
  const rebind = (source: unknown): unknown => {
    if (!source || typeof source !== 'object') return source
    const value = source as { kind?: string; dataset?: string; field?: string }
    if (value.kind !== 'database' || !value.dataset || value.dataset === datasetName || living.has(value.dataset)) return source
    const field = resolveField(value.field)
    if (!field) return source
    changed = true
    return { ...value, dataset: datasetName, field }
  }
  const walk = (items: LabelObject[]): LabelObject[] => items.map((object) => {
    let next = object as LabelObject
    if ('source' in object && object.source) {
      const source = rebind(object.source)
      if (source !== object.source) next = { ...next, source } as LabelObject
    }
    if ('subSources' in object && object.subSources) {
      const subSources = object.subSources.map((source) => rebind(source) as typeof source)
      if (subSources.some((source, index) => source !== object.subSources?.[index])) next = { ...next, subSources } as LabelObject
    }
    if (object.type === 'group') {
      const children = walk(object.children)
      if (children !== object.children) next = { ...object, children } as LabelObject
    }
    return next
  })
  const result = walk(objects)
  return changed ? result : objects
}

/** Rename a database field binding recursively, including group descendants
 * and secondary sources. */
export function renameDatasetFieldReferences(objects: LabelObject[], datasetName: string, field: string, nextField: string): LabelObject[] {
  let changed = false
  const renameSource = (source: unknown): unknown => {
    if (!source || typeof source !== 'object') return source
    const value = source as { kind?: string; dataset?: string; field?: string }
    if (value.kind !== 'database' || value.dataset !== datasetName || value.field !== field) return source
    changed = true
    return { ...value, field: nextField }
  }
  const walk = (items: LabelObject[]): LabelObject[] => items.map((object) => {
    let next = object as LabelObject
    if ('source' in object && object.source) {
      const source = renameSource(object.source)
      if (source !== object.source) next = { ...next, source } as LabelObject
    }
    if ('subSources' in object && object.subSources) {
      const subSources = object.subSources.map((source) => renameSource(source) as typeof source)
      if (subSources.some((source, index) => source !== object.subSources?.[index])) next = { ...next, subSources } as LabelObject
    }
    if (object.type === 'group') {
      const children = walk(object.children)
      if (children !== object.children) next = { ...object, children } as LabelObject
    }
    return next
  })
  const result = walk(objects)
  return changed ? result : objects
}

/** Reorder an object in the array that owns it, including nested groups. */
export function reorderObjectById(objects: LabelObject[], id: string, direction: -1 | 1): LabelObject[] {
  const index = objects.findIndex((object) => object.id === id)
  if (index >= 0) {
    const target = index + direction
    if (target < 0 || target >= objects.length) return objects
    const next = [...objects]
    ;[next[index], next[target]] = [next[target], next[index]]
    return next
  }
  let changed = false
  const next = objects.map((object) => {
    if (object.type !== 'group') return object
    const children = reorderObjectById(object.children, id, direction)
    if (children === object.children) return object
    changed = true
    return { ...object, children }
  })
  return changed ? next : objects
}

/** 展平分组对象：子对象保持绝对毫米坐标，组旋转围绕组中心。 */
/**
 * 竖排：每行文字成为**一竖列**，列内字符从上到下。
 *
 * 做法是把「行」当列做一次转置：`AB\nCD` → `AC\nBD`（读每一列仍是 AB / CD）。
 * 这样画布、位图与矢量打印都只需处理普通的换行文本（原生指令无法还原时会自动退回位图）；
 * 短列用全角空格补齐，宽度不一致的字符仍可能略有错位，但不会串行。
 * 单行时退化成"一个字一行"，与原先一致。
 */
export function verticalText(text: string): string {
  const lines = text.split(/[\r][\n]|[\r]|[\n]/)
  // 结尾的空行只是文档结尾，不是空的一列：留着会让每行末尾多一个补位空格，
  // 进而被文本框宽度二次折行（现场表现为首字"顶头"、列错位）
  while (lines.length > 1 && lines[lines.length - 1].trim() === '') lines.pop()
  if (lines.length <= 1) return Array.from(lines[0] ?? '').join('\n')
  const columns = lines.map((line) => Array.from(line))
  const height = Math.max(...columns.map((column) => column.length))
  const rows: string[] = []
  for (let index = 0; index < height; index += 1) {
    rows.push(columns.map((column) => column[index] ?? '\u3000').join(''))
  }
  return rows.join('\n')
}

export function flattenObjects(objects: LabelObject[], options: { includeSuppressed?: boolean } = {}): LabelObject[] {
  const out: LabelObject[] = []
  const walk = (arr: LabelObject[], parentTransform = identityAffine, parentRotation = 0) => {
    for (const o of arr) {
      if (o.visible === false || (o.suppressPrint && !options.includeSuppressed)) continue
      const point = applyAffine(parentTransform, { x: o.x, y: o.y })
      const rotation = round2((o.rotation || 0) + parentRotation)
      if (o.type !== 'group') {
        out.push({ ...o, x: round2(point.x), y: round2(point.y), rotation } as LabelObject)
        continue
      }
      // Group coordinates are the center, while child coordinates remain
      // absolute in the document. Compose the ancestor transform before
      // applying this group's rotation around its own center.
      const localTransform = rotationAround(o.x, o.y, o.rotation || 0)
      walk(o.children, multiplyAffine(parentTransform, localTransform), rotation)
    }
  }
  walk(objects)
  return out
}

export interface ColorChangePlan {
  /** solid：单一颜色；chars：逐字符颜色；block/gradient：按区块循环的颜色。 */
  kind: 'solid' | 'chars' | 'block' | 'gradient'
  colors: string[]
  rows: number
  cols: number
}

/** 命名变量取值：键盘输入优先，其次数据库当前记录行（帮助 color_main.html）。 */
export function resolveNamedVariable(name: string, ctx: DataCtx | undefined): string | undefined {
  if (!name || !ctx) return undefined
  const kv = ctx.keyboardValues?.[name]
  if (kv) return kv
  const ds = ctx.activeDataset ? ctx.datasets?.[ctx.activeDataset] : undefined
  if (ds) {
    const col = ds.columns.indexOf(name)
    if (col >= 0 && ctx.recordRow && ctx.recordRow[col] != null) return ctx.recordRow[col] || undefined
  }
  return undefined
}

function colorTableFor(cc: ColorChangeConfig, sharedTable: string[] | undefined): string[] {
  const table = cc.tableSource === 'shared' ? (sharedTable ?? []) : (cc.privateTable ?? [])
  return table.length ? table : DEFAULT_COLOR_INDEX_TABLE
}

function pickColor(table: string[], index: number, fallback: string): string {
  if (!table.length) return fallback
  const i = ((index % table.length) + table.length) % table.length
  return table[i] || fallback
}

/** 随机颜色模式：按标签序号与位置派生，保证预览与指令输出得到同一结果。 */
function pseudoRandomIndex(seed: number, position: number, tableSize: number): number {
  if (tableSize <= 0) return 0
  const mixed = Math.abs(Math.imul(seed * 2654435761 + position * 40503 + 1013904223, 2246822519)) >>> 0
  return mixed % tableSize
}

function labelSeed(ctx: DataCtx | undefined): number {
  return ctx ? ctx.labelIndex * 7919 + ctx.copy * 104729 + (ctx.recordIndex >= 0 ? ctx.recordIndex : 0) : 0
}

function interpolateColor(from: string, to: string, t: number): string {
  const parse = (value: string): [number, number, number] | null => {
    const m = /^#([0-9a-f]{6})$/i.exec(value.trim())
    if (!m) return null
    const n = parseInt(m[1], 16)
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
  }
  const a = parse(from)
  const b = parse(to)
  if (!a || !b) return t < 0.5 ? from : to
  const mix = a.map((v, i) => Math.round(v + (b[i] - v) * t))
  return '#' + mix.map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase()
}

/**
 * 统一解析对象可变颜色，产出渲染/指令输出共用的取色方案。
 * 预览、位图输出与指令输出都走这里，保证三处颜色一致（架构红线）。
 */
export function resolveColorChangePlan(
  obj: { type: ObjType; colorChange?: ColorChangeConfig },
  ctx: DataCtx | undefined,
  fallback: string,
  sharedTable?: string[],
  content?: string
): ColorChangePlan {
  const solid: ColorChangePlan = { kind: 'solid', colors: [fallback], rows: 1, cols: 1 }
  const cc = obj.colorChange
  if (!cc || cc.mode === 'fixed') return solid
  const allowed = colorGranularityOptions(obj.type)
  if (!allowed.length) return solid
  // 粒度按对象类型收敛（帮助：直线/矩形/图片仅整体变色）
  const changeMode: ColorChangeGranularity = allowed.includes(cc.changeMode) ? cc.changeMode : 'solid'
  const table = colorTableFor(cc, sharedTable)

  let chars: string
  let values: string[]
  switch (cc.mode) {
    case 'indexByContent':
      chars = obj.type === 'text' || obj.type === 'barcode' ? (content ?? '') : ''
      if (!chars) return { kind: 'solid', colors: [pickColor(table, 0, fallback)], rows: 1, cols: 1 }
      values = []
      break
    case 'indexVar':
      values = []
      chars = resolveNamedVariable(cc.variableName, ctx) ?? ''
      if (!chars) return solid
      break
    case 'index':
      values = []
      chars = cc.inputValue ?? ''
      if (!chars) return solid
      break
    case 'valueVar': {
      chars = ''
      const raw = resolveNamedVariable(cc.variableName, ctx)
      values = parseColorValues(raw)
      if (!values.length) return solid
      break
    }
    case 'rgb':
      chars = ''
      values = parseColorValues(cc.inputValue)
      if (!values.length) return solid
      break
    case 'random':
    default:
      // 随机颜色按逐字符/区块位置各取一色，位置个数沿用对象内容长度
      chars = content ?? ''
      values = []
      break
  }

  const hasValues = values.length > 0
  const unit = hasValues ? values.length : table.length
  /** 取第 position 个基本颜色（字符索引 / 颜色值 / 随机）。 */
  const unitColor = (position: number): string => {
    if (cc.mode === 'random') return pickColor(table, pseudoRandomIndex(labelSeed(ctx), position, table.length), fallback)
    if (hasValues) return values[position % values.length] || fallback
    const ch = chars[position % Math.max(1, chars.length)] ?? ''
    return pickColor(table, colorIndexForChar(ch), fallback)
  }

  if (changeMode === 'solid') {
    // 整体变色：内容索引模式取第一个字符；颜色值模式取第一个颜色值
    const first = hasValues ? unitColor(0) : (chars ? unitColor(0) : (cc.mode === 'random' ? unitColor(0) : fallback))
    return { kind: 'solid', colors: [first], rows: 1, cols: 1 }
  }
  if (changeMode === 'char') {
    const count = hasValues ? values.length : Math.max(1, Array.from(chars).length)
    return { kind: 'chars', colors: Array.from({ length: count }, (_, i) => unitColor(i)), rows: 1, cols: count }
  }
  const rows = Math.max(1, cc.blockRows || 1)
  const cols = Math.max(1, cc.blockCols || 1)
  const count = rows * cols
  if (changeMode === 'gradient') {
    const first = unitColor(0)
    const last = unitColor(Math.max(1, unit - 1))
    const colors = Array.from({ length: count }, (_, i) => (count <= 1 ? first : interpolateColor(first, last, i / (count - 1))))
    return { kind: 'gradient', colors, rows, cols }
  }
  return { kind: 'block', colors: Array.from({ length: count }, (_, i) => unitColor(i)), rows, cols }
}

/** 兼容入口：返回对象可变颜色的代表色（整体/首字符）。 */
export function resolveObjectColor(obj: { type?: ObjType; colorChange?: ColorChangeConfig }, ctx: DataCtx | undefined, fallback: string, sharedTable?: string[], content?: string): string {
  const plan = resolveColorChangePlan({ type: obj.type ?? 'text', colorChange: obj.colorChange }, ctx, fallback, sharedTable, content)
  return plan.colors[0] ?? fallback
}

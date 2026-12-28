// ---------- 原生 GDI 打印作业（Windows 驱动端口） ----------
//
// 渲染层把标签页拆成绘图操作，主进程用 Windows 打印栈（Win32/GDI+）
// 直接画到打印机 DC，不再经过 Chromium 的图片页。坐标单位统一毫米，由主进程
// 按目标打印机 DPI 换算成设备像素。

export type GdiAlign = 'left' | 'center' | 'right'

export interface GdiTextOp {
  kind: 'text'
  text: string
  xMm: number
  yMm: number
  wMm: number
  hMm: number
  fontFamily: string
  /** 磅值；主进程按打印机 DPI 使用。 */
  fontSizePt: number
  bold: boolean
  italic: boolean
  underline: boolean
  strikeout: boolean
  align: GdiAlign
  rotation: number
  color: string
  /** true = 多行/按框宽折行；false = 单行，绝对不能自动换行。 */
  wrap: boolean
  /** 单行字间距（毫米）：非 0 时主进程逐字绘制并加上字符间距。 */
  charSpacingMm?: number
  /** 字体宽度方向缩放倍数（1 = 原始宽度）；对应模型 fontWidthScale。 */
  fontWidthScale?: number
  lineSpacingMm?: number
  lineSpacing?: number
}

export interface GdiRectOp {
  kind: 'rect'
  xMm: number
  yMm: number
  wMm: number
  hMm: number
  strokeWidthMm: number
  color: string
  filled: boolean
  /** 圆角矩形半径（毫米）；缺省 = 直角矩形。 */
  radiusMm?: number
  /** 打印标签边框：绘制前按驱动实际可打印区域重新定位，避免越界被裁。 */
  printBorder?: boolean
  /** printBorder 距可打印区域的内缩（毫米）。 */
  insetMm?: number
}

export interface GdiLineOp {
  kind: 'line'
  x1Mm: number
  y1Mm: number
  x2Mm: number
  y2Mm: number
  strokeWidthMm: number
  color: string
  /** 虚线节距（毫米）：实线段/空白段交替；缺省为实线。 */
  dashMm?: number[]
}

export interface GdiEllipseOp {
  kind: 'ellipse'
  xMm: number
  yMm: number
  wMm: number
  hMm: number
  strokeWidthMm: number
  color: string
  filled: boolean
}

export interface GdiImageOp {
  kind: 'image'
  /** data:image/bmp;base64,... 的 1-bit 位图（单色打印机使用，也是彩色位图的回退）。 */
  dataUrl: string
  /** 可选的彩色 PNG（图片对象）：仅彩色打印机使用，尺寸必须与单色位图一致。 */
  colorDataUrl?: string
  /** 位图带不透明底色（实心矩形/反白文字等）：白色像素要覆盖下层内容；缺省时白色透明。 */
  opaque?: boolean
  barcode?: boolean
  xMm: number
  yMm: number
  wMm: number
  hMm: number
}

export type GdiOp = GdiTextOp | GdiRectOp | GdiLineOp | GdiEllipseOp | GdiImageOp

export interface GdiPrintPage {
  ops: GdiOp[]
}

export interface GdiPrintJob {
  printerName: string
  /** 每个物理页的纸张尺寸（毫米）。 */
  widthMm: number
  heightMm: number
  /** 整页 180° 补偿（BTP-L630 等基础方向为 180° 的机型）。 */
  rotate180?: boolean
  /** 每个页面重复份数（已展开到 pages）。 */
  pages: GdiPrintPage[]
}

export interface GdiPrintResult {
  ok: boolean
  message?: string
  status?: import('../ipcContract').PrintTransportStatus
  canceled?: boolean
  retryWithChromium?: boolean
  printedPages?: number
}

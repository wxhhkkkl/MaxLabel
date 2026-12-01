// ---------- 新北洋 BPLA V1.7 指令构造 ----------
//
// 纯函数层：只负责把已校验的参数拼成 BPLA 指令/记录，不读取数据源、不访问端口。
// 手册：docs/BPLA编程手册.pdf（印刷页码见各节注释）。

export const BPLA_SOH = '\x01'
export const BPLA_STX = '\x02'
export const BPLA_CR = '\r'

export type BplaUnit = 'dot' | 'metric' | 'imperial'
export type BplaByteFormat = 'F' | 'f' | 'B' | 'b' | 'I' | 'i' | 'P' | 'p'
export type BplaModule = 'A' | 'B'
export type BplaFileKind = 'G' | 'L' | 'F'
export type BplaSpeedIndex = 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G' | 'H' | 'I' | 'J' | 'K' | 'L' | 'M' | 'N' | 'O' | 'P' | 'Q' | 'R' | 'S' | 'T'

export type BplaCommandErrorCode = 'range' | 'format' | 'unsupported'

export class BplaCommandError extends Error {
  readonly code: BplaCommandErrorCode
  readonly field: string
  readonly value: unknown

  constructor(code: BplaCommandErrorCode, field: string, value: unknown, message?: string) {
    super(message ?? `BPLA 指令参数无效：${field}=${String(value)}`)
    this.name = 'BplaCommandError'
    this.code = code
    this.field = field
    this.value = value
  }
}

function integer(value: unknown, field: string, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw new BplaCommandError('range', field, value)
  }
  return value
}

function pad(value: number, width: number, field: string, min: number, max: number): string {
  return String(integer(value, field, min, max)).padStart(width, '0')
}

function signed(value: number, width: number, field: string, min: number, max: number): string {
  integer(Math.abs(value), field, min, max)
  return `${value < 0 ? '-' : '+'}${String(Math.abs(value)).padStart(width, '0')}`
}

function hexByte(value: number, field: string): string {
  return integer(value, field, 0, 0xff).toString(16).toUpperCase().padStart(2, '0')
}

function textValue(value: string, field: string, maxLength: number): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > maxLength || /[\r\n]/.test(value)) {
    throw new BplaCommandError('format', field, value)
  }
  return value
}

function unitCommand(unit: BplaUnit): string {
  if (unit === 'metric') return 'm'
  if (unit === 'dot') return 'N'
  if (unit === 'imperial') return 'n'
  throw new BplaCommandError('format', 'unit', unit)
}

// ---------- 实时指令 <SOH>（手册 p4–7） ----------

export function bplaSoftReset(): string { return `${BPLA_SOH}#` }
export function bplaStatusQueryA(): string { return `${BPLA_SOH}A` }
export function bplaPause(): string { return `${BPLA_SOH}B` }
export function bplaStop(): string { return `${BPLA_SOH}C` }
export function bplaDisableRealtime(): string { return `${BPLA_SOH}D` }
export function bplaBatchCountQuery(): string { return `${BPLA_SOH}E` }
export function bplaStatusQueryF(): string { return `${BPLA_SOH}F` }
export function bplaStatusQueryG(): string { return `${BPLA_SOH}G` }
export function bplaStatusQueryH(): string { return `${BPLA_SOH}H` }

// ---------- 系统指令 <STX>（手册 p8–23） ----------

export function bplaInitFlag(flag: 0 | 1): string {
  if (flag !== 0 && flag !== 1) throw new BplaCommandError('range', 'initFlag', flag)
  return `${BPLA_STX}#C${flag}`
}

export function bplaPaperLength(dots: number): string {
  return `${BPLA_STX}c${pad(dots, 4, 'paperLength', 0, 9999)}`
}

export function bplaPrintCopies(copies: number): string {
  return `${BPLA_STX}E${pad(copies, 4, 'printCopies', 1, 9999)}`
}

export function bplaFeedLabel(): string { return `${BPLA_STX}F` }
export function bplaPrintStored(): string { return `${BPLA_STX}G` }
export function bplaEnableRealtime(): string { return `${BPLA_STX}H` }

export function bplaHorizontalCopy(copies: number, gapDots: number): string {
  return `${BPLA_STX}h${integer(copies, 'horizontalCopies', 0, 9)}${pad(gapDots, 4, 'horizontalGap', 0, 9999)}`
}

export function bplaEnterFormat(): string { return `${BPLA_STX}L\r` }
export function bplaMirrorLabel(): string { return `${BPLA_STX}l` }
export function bplaUnit(unit: BplaUnit): string { return `${BPLA_STX}${unitCommand(unit)}` }
export function bplaPrintPaused(): string { return `${BPLA_STX}p` }
export function bplaClearAllModules(): string { return `${BPLA_STX}Q` }

export function bplaClearModule(module: BplaModule): string {
  if (module !== 'A' && module !== 'B') throw new BplaCommandError('format', 'module', module)
  return `${BPLA_STX}q${module}`
}

export function bplaPositionAdjust(): string { return `${BPLA_STX}%` }

export function bplaFeedBack(distance: number, pauseMs: number): string {
  return `${BPLA_STX}&${pad(distance, 4, 'feedBack.distance', 0, 9999)}${pad(pauseMs, 4, 'feedBack.pauseMs', 0, 9999)}`
}

export function bplaSmoothScaling(enabled: boolean): string {
  return `${BPLA_STX}:${enabled ? 0 : 1}`
}

export function bplaLcdCount(enabled: boolean): string {
  return `${BPLA_STX}A${enabled ? 1 : 0}`
}

export function bplaAutoStatus(): string { return `${BPLA_STX}a` }
export function bplaDoubleBuffer(): string { return `${BPLA_STX}d` }
export function bplaSingleBuffer(): string { return `${BPLA_STX}s` }

export function bplaAutoCalibrate(enabled: boolean, persist = false): string {
  return `${BPLA_STX}${persist ? 'JB' : 'Jb'}${enabled ? 0 : 1}`
}

export function bplaManualCalibrate(): string { return `${BPLA_STX}JC` }

export function bplaLcdLanguage(english: boolean): string {
  return `${BPLA_STX}JD${english ? 1 : 0}`
}

export function bplaErrorReprint(enabled: boolean): string {
  return `${BPLA_STX}JE${enabled ? 1 : 0}`
}

export function bplaCalibrationGraph(enabled: boolean): string {
  return `${BPLA_STX}JG${enabled ? 1 : 0}`
}

export function bplaBuzzer(enabled: boolean): string {
  return `${BPLA_STX}JZ${enabled ? 1 : 0}`
}

export function bplaRs232Test(): string { return `${BPLA_STX}k` }
export function bplaPrintHeadTest(): string { return `${BPLA_STX}T` }

export function bplaTransmissiveSensor(): string { return `${BPLA_STX}e` }
export function bplaReflectiveSensor(): string { return `${BPLA_STX}r` }
export function bplaCutterTest(): string { return `${BPLA_STX}o` }
export function bplaRamTest(): string { return `${BPLA_STX}t` }
export function bplaFlashTest(): string { return `${BPLA_STX}w` }
export function bplaSelfTest(): string { return `${BPLA_STX}Z` }
export function bplaSensorValuesQuery(): string { return `${BPLA_STX}Y` }
export function bplaVersionQuery(): string { return `${BPLA_STX}v` }
export function bplaMemoryQuery(): string { return `${BPLA_STX}KQ` }
export function bplaResetMemoryConfig(): string { return `${BPLA_STX}KR` }

export function bplaFeedSpeed(index: BplaSpeedIndex): string {
  return `${BPLA_STX}S${speedIndex(index)}`
}

export function bplaStopPosition(dots: number): string {
  return `${BPLA_STX}f${pad(dots, 3, 'stopPosition', 0, 999)}`
}

export function bplaBufferWidth(dots: number): string {
  return `${BPLA_STX}Kw${pad(dots, 4, 'bufferWidth', 0, 9999)}\r`
}

export function bplaMaxLabelLength(dots: number): string {
  return `${BPLA_STX}M${pad(dots, 4, 'maxLabelLength', 0, 9999)}`
}

export function bplaRotateLabel(rotated?: 0 | 1): string {
  if (rotated !== undefined && rotated !== 0 && rotated !== 1) throw new BplaCommandError('range', 'rotateLabel', rotated)
  return `${BPLA_STX}u${rotated ?? ''}`
}

export function bplaComment(text: string): string {
  return `*${textValue(text, 'comment', 512)}\r`
}

export function bplaFieldReplace(field: number, data: string, expectedLength?: number): string {
  const value = textValue(data, 'fieldReplace.data', 1024)
  if (expectedLength !== undefined && value.length !== expectedLength) {
    throw new BplaCommandError('format', 'fieldReplace.data', value.length, `域替换数据长度必须与原域一致（期望 ${expectedLength}，实际 ${value.length}）`)
  }
  return `${BPLA_STX}U${pad(field, 2, 'fieldReplace.field', 1, 99)}${value}\r`
}

export function bplaDeleteFile(module: BplaModule, kind: BplaFileKind, name: string): string {
  if (module !== 'A' && module !== 'B') throw new BplaCommandError('format', 'module', module)
  if (kind !== 'G' && kind !== 'L' && kind !== 'F') throw new BplaCommandError('format', 'fileKind', kind)
  return `${BPLA_STX}x${module}${kind}${textValue(name, 'fileName', 8)}\r`
}

export function bplaMemoryFileList(kind: BplaFileKind): string {
  if (kind !== 'G' && kind !== 'L' && kind !== 'F') throw new BplaCommandError('format', 'fileKind', kind)
  return `${BPLA_STX}W${kind}`
}

export function bplaCompressModule(module: BplaModule = 'A'): string {
  if (module !== 'A') throw new BplaCommandError('unsupported', 'module', module, 'BPLA 只允许压缩 RAM（模块 A）')
  return `${BPLA_STX}z${module}`
}

/** 下载二进制位图到 RAM（#I），data 需自带 2 字节宽 + 2 字节高 + 行编码。 */
export function bplaBinaryBitmapDownload(id: number, data: Uint8Array): { text: string; binary: Uint8Array } {
  integer(id, 'bitmapId', 1, 999)
  if ([13, 269, 525, 781].includes(id)) throw new BplaCommandError('unsupported', 'bitmapId', id, '该位图 ID 被 BPLA 保留')
  if (data.length < 4) throw new BplaCommandError('format', 'bitmapData', data.length)
  return { text: `${BPLA_STX}#IAf${String(id).padStart(4, '0')}\r`, binary: data }
}

/** 下载点阵字体（STX b）：元数据为 ASCII，随后紧跟二进制字形数据。 */
export function bplaDownloadDotsFont(input: {
  module: BplaModule
  type: 0 | 1 | 2 | 3
  name: string
  id: number
  width: number
  height: number
  startZone: string
  startBit: string
  count: number
  data: Uint8Array
}): { text: string; binary: Uint8Array } {
  if (input.module !== 'A' && input.module !== 'B') throw new BplaCommandError('format', 'font.module', input.module)
  integer(input.type, 'font.type', 0, 3)
  integer(input.id, 'font.id', 0, 99)
  const width = pad(input.width, 4, 'font.width', 0, 9999)
  const height = pad(input.height, 4, 'font.height', 0, 9999)
  if (!/^[0-9A-F]{2}$/i.test(input.startZone) || !/^[0-9A-F]{2}$/i.test(input.startBit)) {
    throw new BplaCommandError('format', 'font.encoding', `${input.startZone}/${input.startBit}`)
  }
  if (input.type === 0 && input.startZone.toUpperCase() !== '00') {
    throw new BplaCommandError('format', 'font.startZone', input.startZone, '单字节字体的起始区码必须为 00')
  }
  const count = input.type >= 2
    ? String(integer(input.count, 'font.count', 0, 999999)).padStart(6, '0')
    : pad(input.count, 4, 'font.count', 0, 9999)
  const expected = Math.ceil(input.width / 8) * input.height * input.count
  if (input.type <= 1 && input.data.length !== expected) {
    throw new BplaCommandError('format', 'font.data', input.data.length, `字形数据应为 ${expected} 字节，实际 ${input.data.length}`)
  }
  return {
    text: `${BPLA_STX}b${input.module}${input.type}${String(input.id).padStart(2, '0')}${textValue(input.name, 'font.name', 8)}\r${width}${height}${input.startZone.toUpperCase()}${input.startBit.toUpperCase()}${count}`,
    binary: input.data
  }
}

/** 下载图片/字体/格式文件（STX I）。ascii=true 时使用 7 位十六进制文件格式。 */
export function bplaImageDownload(module: BplaModule, format: BplaByteFormat, name: string, data: Uint8Array, ascii = false): { text: string; binary: Uint8Array } {
  if (module !== 'A' && module !== 'B') throw new BplaCommandError('format', 'module', module)
  if (!/^[FfBbIiPp]$/.test(format)) throw new BplaCommandError('format', 'format', format)
  return { text: `${BPLA_STX}I${module}${ascii ? 'A' : ''}${format}${textValue(name, 'fileName', 8)}\r`, binary: data }
}

// ---------- 系统扩展指令 <STX>K（手册 p24–28） ----------

export function bplaPrintOffset(dots: number): string {
  return `${BPLA_STX}K${signed(dots, 2, 'printOffset', 0, 99)}`
}

export function bplaFeedOffset(dots: number): string {
  return `${BPLA_STX}Kf${signed(dots, 2, 'feedOffset', 0, 99)}`
}

export function bplaCalibrationMaxLength(dots: number): string {
  return `${BPLA_STX}Km${pad(dots, 4, 'calibrationMaxLength', 0, 9999)}`
}

export function bplaBufferWidthSet(dots: number): string {
  return `${BPLA_STX}KW${pad(dots, 4, 'bufferWidthSet', 0, 9999)}`
}

export function bplaSystemBuffer(kb: number): string {
  return `${BPLA_STX}KS${pad(kb, 4, 'systemBuffer', 32, 9999)}`
}

export function bplaMemoryConfig(config: { systemKb?: number; widthDots?: number }): string {
  const parts: string[] = []
  if (config.systemKb !== undefined) parts.push(`S${pad(config.systemKb, 4, 'systemKb', 32, 9999)}`)
  if (config.widthDots !== undefined) parts.push(`W${pad(config.widthDots, 4, 'widthDots', 0, 9999)}`)
  if (!parts.length) throw new BplaCommandError('format', 'memoryConfig', config)
  return `${BPLA_STX}KM${parts.join(':')}\r`
}

export function bplaSoftDip(dip: number, mask: number, value: number, persist = false): string {
  integer(dip, 'dip', 0, 4)
  return `${BPLA_STX}${persist ? 'KD' : 'j'}${dip}${hexByte(mask, 'dipMask')}${hexByte(value, 'dipValue')}\r`
}

export function bplaVerticalAdjust(dots: number): string {
  return `${BPLA_STX}JY${signed(dots, 2, 'verticalAdjust', 0, 99)}`
}

// ---------- 标签格式指令（手册 p29–37） ----------

export function bplaEndPrint(): string { return 'E\r' }
export function bplaEndNoFeed(): string { return 'e\r' }
export function bplaEndNoPrint(): string { return 'X\r' }

export function bplaCopies(copies: number): string {
  return `Q${pad(copies, 4, 'copies', 1, 9999)}\r`
}

export function bplaFeedEvery(labels: number): string {
  return `:${pad(labels, 4, 'feedEvery', 1, 9999)}\r`
}

export function bplaFeedEveryShort(labels: number): string {
  return `c${pad(labels, 2, 'feedEveryShort', 1, 99)}\r`
}

export function bplaBitMode(mode: 1 | 2 | 3 | 4): string {
  if (![1, 2, 3, 4].includes(mode)) throw new BplaCommandError('range', 'bitMode', mode)
  return `A${mode}\r`
}

export function bplaColumnOffset(dots: number): string {
  return `C${pad(dots, 4, 'columnOffset', 0, 9999)}\r`
}

export function bplaRowOffset(dots: number): string {
  return `R${pad(dots, 4, 'rowOffset', 0, 9999)}\r`
}

export function bplaDarkness(value: number): string {
  return `H${pad(value, 2, 'darkness', 0, 30)}\r`
}

export function bplaSpeed(index: BplaSpeedIndex): string {
  return `P${speedIndex(index)}\r`
}

export function bplaBackSpeed(index: BplaSpeedIndex): string {
  return `p${speedIndex(index)}\r`
}

export function bplaForwardSpeed(index: BplaSpeedIndex): string {
  return `S${speedIndex(index)}\r`
}

export function bplaCharSpacing(dots: number): string {
  return `g${signed(dots, 2, 'charSpacing', 0, 99)}\r`
}

export function bplaMirrorFields(): string { return 'M\r' }

export function bplaUnitInFormat(unit: BplaUnit): string {
  return `${unitCommand(unit)}\r`
}

export function bplaSlashedZero(): string { return 'z\r' }

export function bplaOrientation(vertical: boolean): string {
  return `t${vertical ? 1 : 0}\r`
}

export function bplaFieldTerminator(hex: number): string {
  return `T${hexByte(hex, 'fieldTerminator')}\r`
}

export function bplaGlobalRegisterStore(name: string): string {
  return `G${registerName(name)}\r`
}

export function bplaGlobalRegisterCall(name: string): string {
  return `${BPLA_STX}S${registerName(name)}\r`
}

export function bplaConsecutive(direction: '+' | '-' | '>' | '<', step: number): string {
  return `${direction}${pad(step, 2, 'consecutiveStep', 0, 99)}\r`
}

export function bplaConsecutivePosition(start: number, length: number): string {
  return `&${pad(start, 2, 'consecutiveStart', 0, 99)}${pad(length, 2, 'consecutiveLength', 0, 99)}\r`
}

export function bplaConsecutiveCopies(copies: number): string {
  return `^${pad(copies, 2, 'consecutiveCopies', 1, 99)}\r`
}

export function bplaEnglishFont(code: string): string {
  const value = textValue(code, 'englishFont', 6)
  if (!/^[0-9A-Z]+$/.test(value)) throw new BplaCommandError('format', 'englishFont', code)
  return `#A${value}\r`
}

export function bplaEnglishOffset(dots: number): string {
  return `#B${signed(dots, 3, 'englishOffset', 0, 999)}\r`
}

export function bplaClearRegion(x: number, y: number, width: number, height: number): string {
  return `#Q${pad(x, 4, 'clearRegion.x', 0, 9999)}${pad(y, 4, 'clearRegion.y', 0, 9999)}${pad(width, 4, 'clearRegion.width', 0, 9999)}${pad(height, 4, 'clearRegion.height', 0, 9999)}\r`
}

export function bplaCommentLine(text: string): string {
  return `*${textValue(text, 'commentLine', 512)}\r`
}

export function bplaStoreFormat(module: BplaModule, name: string): string {
  if (module !== 'A' && module !== 'B') throw new BplaCommandError('format', 'module', module)
  return `s${module}${textValue(name, 'formatName', 8)}\r`
}

export function bplaRecallFormat(name: string): string {
  return `r${textValue(name, 'formatName', 8)}\r`
}

// ---------- 记录（手册 p38–46） ----------

export type BplaRotation = 1 | 2 | 3 | 4

function rotation(value: number): BplaRotation {
  if (value !== 1 && value !== 2 && value !== 3 && value !== 4) throw new BplaCommandError('range', 'rotation', value)
  return value
}

function coordinate(value: number, field: string): string {
  return pad(value, 4, field, 0, 9999)
}

/** 内建点阵字体 0–8，或平滑/下载字体代号（000–007、P06/P08/P10/P12/P14/P18、A00–B99）。 */
const SMOOTH_FONT_RE = /^(?:00[0-7]|P(?:06|08|10|12|14|18)|[AB]\d{2})$/

export interface BplaTextRecordInput {
  rotation: BplaRotation
  font: string
  xScale: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8
  yScale: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8
  row: number
  col: number
  data: string
}

export function bplaTextRecord(input: BplaTextRecordInput): string {
  const rot = rotation(input.rotation)
  const x = integer(input.xScale, 'text.xScale', 1, 8)
  const y = integer(input.yScale, 'text.yScale', 1, 8)
  const data = textValue(input.data, 'text.data', 1024)
  if (/[^\x20-\x7e]/.test(data)) throw new BplaCommandError('format', 'text.data', input.data)
  const row = coordinate(input.row, 'text.row')
  const col = coordinate(input.col, 'text.col')
  if (/^[0-8]$/.test(input.font)) return `${rot}${input.font}${x}${y}000${row}${col}${data}\r`
  if (SMOOTH_FONT_RE.test(input.font)) return `${rot}9${x}${y}${input.font}${row}${col}${data}\r`
  throw new BplaCommandError('unsupported', 'text.font', input.font)
}

export interface BplaBarcodeRecordInput {
  rotation: BplaRotation
  code: string
  wide: string
  narrow: string
  height: number
  row: number
  col: number
  data: string
}

export function bplaBarcodeRecord(input: BplaBarcodeRecordInput): string {
  const rot = rotation(input.rotation)
  if (!/^[A-Ta-tuzvw]$/.test(input.code)) throw new BplaCommandError('format', 'barcode.code', input.code)
  if (!/^[1-9A-O]$/.test(input.wide)) throw new BplaCommandError('format', 'barcode.wide', input.wide)
  if (!/^[1-9A-O]$/.test(input.narrow)) throw new BplaCommandError('format', 'barcode.narrow', input.narrow)
  const height = pad(input.height, 3, 'barcode.height', 1, 999)
  const data = textValue(input.data, 'barcode.data', 3000)
  if (/[^\x00-\x7e]/.test(data)) throw new BplaCommandError('format', 'barcode.data', input.data)
  return `${rot}${input.code}${input.wide}${input.narrow}${height}${coordinate(input.row, 'barcode.row')}${coordinate(input.col, 'barcode.col')}${data}\r`
}

export interface BplaImageRecordInput {
  row: number
  col: number
  width: number
  height: number
  /** 行编码位图，1=黑；长度必须为 ceil(width/8)*height。 */
  bytes: Uint8Array
}

/** 直接下载到打印缓冲区的位图负载：2 字节宽 + 2 字节高（低位在前）+ 行编码。 */
export function bplaImagePayload(width: number, height: number, bytes: Uint8Array): Uint8Array {
  integer(width, 'image.width', 1, 9999)
  integer(height, 'image.height', 1, 9999)
  const expected = Math.ceil(width / 8) * height
  if (bytes.length !== expected) {
    throw new BplaCommandError('format', 'image.bytes', bytes.length, `位图字节数应为 ${expected}，实际 ${bytes.length}`)
  }
  const payload = new Uint8Array(4 + bytes.length)
  payload[0] = width & 0xff
  payload[1] = (width >> 8) & 0xff
  payload[2] = height & 0xff
  payload[3] = (height >> 8) & 0xff
  payload.set(bytes, 4)
  return payload
}

export function bplaImageRecord(input: BplaImageRecordInput): { text: string; binary: Uint8Array } {
  return {
    text: `1Y11001${coordinate(input.row, 'image.row')}${coordinate(input.col, 'image.col')}\r`,
    binary: bplaImagePayload(input.width, input.height, input.bytes)
  }
}

// ---------- 图形记录（手册 p43–46） ----------

export interface BplaLineRecordInput { row: number; col: number; width: number; height: number }

export function bplaLineRecord(input: BplaLineRecordInput): string {
  return `1X11000${coordinate(input.row, 'line.row')}${coordinate(input.col, 'line.col')}L${pad(input.width, 3, 'line.width', 0, 999)}${pad(input.height, 3, 'line.height', 0, 999)}\r`
}

export interface BplaBoxRecordInput extends BplaLineRecordInput { topBottom: number; leftRight: number }

export function bplaBoxRecord(input: BplaBoxRecordInput): string {
  return `1X11000${coordinate(input.row, 'box.row')}${coordinate(input.col, 'box.col')}B${pad(input.width, 3, 'box.width', 0, 999)}${pad(input.height, 3, 'box.height', 0, 999)}${pad(input.topBottom, 3, 'box.topBottom', 0, 999)}${pad(input.leftRight, 3, 'box.leftRight', 0, 999)}\r`
}

export interface BplaCircleRecordInput { thickness: number; row: number; col: number; radius: number }

export function bplaCircleRecord(input: BplaCircleRecordInput): string {
  return `1X11${pad(input.thickness, 3, 'circle.thickness', 0, 999)}${coordinate(input.row, 'circle.row')}${coordinate(input.col, 'circle.col')}C0010001${coordinate(input.radius, 'circle.radius')}\r`
}

export interface BplaPolygonRecordInput { thickness: number; row: number; col: number; points: Array<[number, number]> }

export function bplaPolygonRecord(input: BplaPolygonRecordInput): string {
  if (!input.points.length) throw new BplaCommandError('format', 'polygon.points', input.points)
  const points = input.points
    .map(([row, col]) => `${coordinate(row, 'polygon.row')}${coordinate(col, 'polygon.col')}`)
    .join('')
  return `1X11${pad(input.thickness, 3, 'polygon.thickness', 0, 999)}${coordinate(input.row, 'polygon.row')}${coordinate(input.col, 'polygon.col')}P0010001${points}\r`
}

export interface BplaEllipseRecordInput { thickness: number; row: number; col: number; radA: number; radB: number; position?: 1 | 2 | 3 | 4 | 5; clear?: 0 | 1 }

export function bplaEllipseRecord(input: BplaEllipseRecordInput): string {
  const position = input.position ?? 5
  const clear = input.clear ?? 0
  if (![1, 2, 3, 4, 5].includes(position)) throw new BplaCommandError('range', 'ellipse.position', position)
  if (clear !== 0 && clear !== 1) throw new BplaCommandError('range', 'ellipse.clear', clear)
  return `1X11${pad(input.thickness, 3, 'ellipse.thickness', 0, 999)}${coordinate(input.row, 'ellipse.row')}${coordinate(input.col, 'ellipse.col')}E${coordinate(input.radA, 'ellipse.radA')}${coordinate(input.radB, 'ellipse.radB')}${position}${clear}\r`
}

// ---------- 矢量字体记录（手册 p42） ----------

export interface BplaVectorTextRecordInput {
  rotation: BplaRotation
  xScale: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8
  yScale: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8
  /** 数据类型：S00–Szz / s00–szz / U00–Uzz / u00–uzz。 */
  fontType: string
  row: number
  col: number
  /** 004–999（磅，P 前缀）或 4 位点值。 */
  height: string | number
  width: string | number
  data: string
}

function vectorDimension(value: string | number, field: string): string {
  const text = typeof value === 'number' ? String(value).padStart(4, '0') : value
  if (!/^(?:P\d{3}|\d{4})$/.test(text)) throw new BplaCommandError('format', field, value)
  return text
}

export function bplaVectorTextRecord(input: BplaVectorTextRecordInput): string {
  const rot = rotation(input.rotation)
  if (!/^[SsUu][0-9A-Za-z]{2}$/.test(input.fontType)) throw new BplaCommandError('format', 'vector.fontType', input.fontType)
  const data = textValue(input.data, 'vector.data', 1024)
  if (/[^\x20-\x7e]/.test(data)) throw new BplaCommandError('format', 'vector.data', input.data)
  return `${rot}9${integer(input.xScale, 'vector.xScale', 1, 8)}${integer(input.yScale, 'vector.yScale', 1, 8)}${input.fontType}${coordinate(input.row, 'vector.row')}${coordinate(input.col, 'vector.col')}${vectorDimension(input.height, 'vector.height')}${vectorDimension(input.width, 'vector.width')}${data}\r`
}

// ---------- 内部校验 ----------

function speedIndex(index: BplaSpeedIndex): BplaSpeedIndex {
  if (!/^[A-T]$/.test(index)) throw new BplaCommandError('range', 'speed', index)
  return index
}

function registerName(name: string): string {
  if (!/^[A-P]$/.test(name)) throw new BplaCommandError('range', 'register', name)
  return name
}

// ---------- 数据集导入：CSV / Excel ----------
import { MAX_DATASET_CELL_LENGTH, MAX_DATASET_COLUMNS, MAX_DATASET_ROWS, normalizeDataset } from '../../../shared/domain/document'
import type { Dataset } from '../types'
import { SINGLE_BYTE_TABLES } from './encodingCatalog'

const MAX_IMPORT_BYTES = 64 * 1024 * 1024

/** 手写 CSV 解析（支持引号转义、逗号/制表符分隔） */
export function parseCSV(text: string, delimiter = ','): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cur = ''
  let inQ = false
  const assertCell = (value: string) => {
    if (value.length > MAX_DATASET_CELL_LENGTH) throw new Error(`CSV 单元格超过 ${MAX_DATASET_CELL_LENGTH} 个字符限制`)
  }
  const pushCell = () => {
    assertCell(cur)
    row.push(cur)
    cur = ''
    if (row.length > MAX_DATASET_COLUMNS) throw new Error(`CSV 字段数量超过 ${MAX_DATASET_COLUMNS} 列限制`)
  }
  const pushRow = () => {
    if (row.some((x) => x !== '')) {
      rows.push(row)
      if (rows.length > MAX_DATASET_ROWS + 1) throw new Error(`CSV 数据行数超过 ${MAX_DATASET_ROWS} 行限制`)
    }
    row = []
  }
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (inQ) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          cur += '"'
          i++
        } else inQ = false
      } else {
        cur += c
        assertCell(cur)
      }
    } else if (c === '"') {
      inQ = true
    } else if (c === delimiter) {
      pushCell()
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      pushCell()
      pushRow()
    } else {
      cur += c
      assertCell(cur)
    }
  }
  if (inQ) throw new Error('CSV 文件包含未闭合的引号')
  if (cur !== '' || row.length) {
    pushCell()
    pushRow()
  }
  return rows
}

/** Prefer a separator that gives multiple columns consistently across records. */
export function detectDelimiter(text: string): ',' | '\t' | ';' {
  const candidates: Array<',' | '\t' | ';'> = [',', '\t', ';']
  const sample: number[][] = []
  let counts = [0, 0, 0]
  let quoted = false
  let populated = false
  const record = () => {
    if (populated || counts.some(Boolean)) sample.push(counts)
    counts = [0, 0, 0]
    populated = false
  }
  for (let index = 0; index < text.length && sample.length < 12; index++) {
    const char = text[index]
    if (char === '"') {
      populated = true
      if (quoted && text[index + 1] === '"') index++
      else quoted = !quoted
    } else if (!quoted && (char === '\r' || char === '\n')) {
      record()
      if (char === '\r' && text[index + 1] === '\n') index++
    } else if (!quoted && (char === ',' || char === '\t' || char === ';')) {
      counts[candidates.indexOf(char)]++
    } else if (!populated && char.trim()) {
      populated = true
    }
  }
  if (sample.length < 12) record()

  let best: ',' | '\t' | ';' = ','
  let bestScore = 0
  for (const [index, delimiter] of candidates.entries()) {
    const frequencies = new Map<number, number>()
    for (const row of sample) {
      const count = row[index]
      if (count > 0) frequencies.set(count, (frequencies.get(count) ?? 0) + 1)
    }
    const matchingRows = Math.max(0, ...frequencies.values())
    const firstIsConsistent = (frequencies.get(sample[0]?.[index]) ?? 0) === matchingRows
    const score = matchingRows * 2 + (matchingRows > 0 && firstIsConsistent ? 1 : 0)
    if (score > bestScore) {
      best = delimiter
      bestScore = score
    }
  }
  return best
}

/**
 * Decode a delimited text file using the original app's encoding precedence:
 * UTF-8/UTF-16 BOMs are authoritative; legacy files without a BOM use the
 * Simplified-Chinese system code page (GB18030).  TextDecoder is available in
 * Chromium and avoids routing file contents through a lossy DOM string first.
 */
/** 文本文件编码；`auto` = 按 BOM 猜测，没 BOM 就按 GB18030（兼容 GBK），再兜底 UTF-8。 */
export type TextEncoding = 'auto' | 'local' | 'utf-8' | 'gb18030' | 'utf-16le' | 'utf-16be' | number

function decodeWith(encoding: string, bytes: Uint8Array, start: number, strict = false): string {
  return new TextDecoder(encoding, strict ? { fatal: true } : undefined).decode(bytes.subarray(start)).replace(/^\uFEFF/, '')
}

/** \u591A\u5B57\u8282\u7801\u9875\u5230 TextDecoder \u6807\u7B7E\u7684\u6620\u5C04\uFF1B\u5355\u5B57\u8282\u7801\u9875\u8D70 encodingCatalog \u7684\u7801\u8868\u3002 */
const MULTIBYTE_LABELS: Readonly<Record<number, string>> = {
  932: 'shift_jis', 936: 'gbk', 949: 'euc-kr', 950: 'big5',
  10001: 'shift_jis', 10002: 'big5', 10003: 'euc-kr', 10008: 'gbk',
  1200: 'utf-16le', 1201: 'utf-16be', 1361: 'euc-kr',
  20000: 'big5', 20001: 'big5', 20002: 'big5', 20003: 'big5', 20004: 'big5', 20005: 'big5',
  20932: 'euc-jp', 20936: 'gbk', 20949: 'euc-kr',
  50220: 'iso-2022-jp', 50221: 'iso-2022-jp', 50222: 'iso-2022-jp',
  51932: 'euc-jp', 51936: 'gbk', 51949: 'euc-kr',
  52936: 'gb18030', 54936: 'gb18030', 65001: 'utf-8', 20127: 'windows-1252'
}

function decodeUtf32(bytes: Uint8Array, start: number, littleEndian: boolean): string {
  const out: string[] = []
  for (let i = start; i + 3 < bytes.length; i += 4) {
    const cp = littleEndian
      ? bytes[i] | (bytes[i + 1] << 8) | (bytes[i + 2] << 16) | (bytes[i + 3] << 24)
      : (bytes[i] << 24) | (bytes[i + 1] << 16) | (bytes[i + 2] << 8) | bytes[i + 3]
    out.push(cp >= 0 && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff) ? String.fromCodePoint(cp) : '\uFFFD')
  }
  return out.join('')
}

function decodeCodepage(code: number, bytes: Uint8Array, start: number): string {
  const table = SINGLE_BYTE_TABLES[code]
  if (table) {
    let out = ''
    for (let i = start; i < bytes.length; i += 1) out += table[bytes[i]] ?? '\uFFFD'
    return out
  }
  if (code === 12000 || code === 12001) return decodeUtf32(bytes, start, code === 12000)
  const label = MULTIBYTE_LABELS[code]
  if (label) return decodeWith(label, bytes, start)
  throw new Error(`\u4E0D\u652F\u6301\u7684\u5B57\u7B26\u96C6 ${code}`)
}

export function decodeDelimitedText(input: ArrayBuffer | Uint8Array, requested: TextEncoding = 'auto'): string {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input)
  let start = 0
  let bomEncoding: 'utf-8' | 'utf-16le' | 'utf-16be' | null = null
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    bomEncoding = 'utf-8'
    start = 3
  } else if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    bomEncoding = 'utf-16le'
    start = 2
  } else if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    bomEncoding = 'utf-16be'
    start = 2
  }

  if (requested === 'local') {
    try { return decodeWith('gb18030', bytes, start) }
    catch { return decodeWith('utf-8', bytes, start) }
  }
  if (typeof requested === 'number') {
    try { return decodeCodepage(requested, bytes, start) }
    catch { return decodeWith('utf-8', bytes, start) }
  }
  if (requested !== 'auto') {
    try { return decodeWith(requested, bytes, start) }
    catch { return decodeWith('utf-8', bytes, start) }
  }
  if (bomEncoding) return decodeWith(bomEncoding, bytes, start)

  // \u6CA1\u6709 BOM\uFF1A\u5148\u6309**\u4E25\u683C** UTF-8 \u8BD5\uFF0C\u89E3\u7801\u5931\u8D25\u624D\u5F53 GB18030\uFF08\u517C\u5BB9 GBK\uFF09\u3002
  // \u53CD\u8FC7\u6765\uFF08\u9ED8\u8BA4 GBK\uFF09\u4F1A\u628A\u7EDD\u5927\u591A\u6570 UTF-8 \u7684 CSV \u8BFB\u6210\u4E71\u7801\u2014\u2014\u300C\u5B57\u6BB5 1\u300D\u53D8\u300C\u701B\u6941 1\u300D\u3002
  try {
    return decodeWith('utf-8', bytes, start, true)
  } catch {
    try { return decodeWith('gb18030', bytes, start) }
    catch { return decodeWith('utf-8', bytes, start) }
  }
}

export interface FileImportOptions {
  /** 文本分隔符；未指定时沿用自动探测。 */
  delimiter?: ',' | '\t' | ';'
  /** 首行是否作为字段名；原版 导入向导默认开启。 */
  hasHeader?: boolean
  /** Excel 工作表名称；未指定时使用第一张表。 */
  sheetName?: string
  /** 文本文件编码；默认自动检测。 */
  encoding?: TextEncoding
  /** 导入时文件的真实路径（Electron webUtils 取得）；随数据集保存，供「查看文件」使用。 */
  sourcePath?: string
  /** 单个标签上使用的数据记录条数（原版导入数据库选项），默认 1。 */
  recordsPerLabel?: number
}

/** 将上传文件转为数据集（首行为列名）。 */
export async function fileToDataset(file: File, options: FileImportOptions = {}): Promise<Dataset> {
  if (file.size > MAX_IMPORT_BYTES) throw new Error('数据文件超过 64 MB 限制')
  const name = file.name.replace(/\.(csv|tsv|tab|xlsx|xls)$/i, '').slice(0, 255) || '导入数据'
  if (/\.(xlsx|xls)$/i.test(file.name)) {
    const XLSX = await import('@e965/xlsx')
    const hasHeader = options.hasHeader !== false
    const rowLimit = MAX_DATASET_ROWS + (hasHeader ? 1 : 0)
    const wb = XLSX.read(await file.arrayBuffer(), { type: 'array', sheetRows: rowLimit + 1, cellText: true })
    if (!wb.SheetNames.length) throw new Error('Excel 文件没有可读取的工作表')
    const sheetName = options.sheetName && wb.SheetNames.includes(options.sheetName) ? options.sheetName : wb.SheetNames[0]
    const ws = wb.Sheets[sheetName]
    if (ws['!fullref'] && ws['!fullref'] !== ws['!ref']) throw new Error(`Excel 数据范围超过 ${MAX_DATASET_ROWS} 行限制`)
    const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, defval: '', blankrows: false }) as string[][]
    if (aoa.length > rowLimit) throw new Error(`Excel 数据行数超过 ${MAX_DATASET_ROWS} 行限制`)
    if ((aoa[0]?.length ?? 0) > MAX_DATASET_COLUMNS) throw new Error(`Excel 字段数量超过 ${MAX_DATASET_COLUMNS} 列限制`)
    if (aoa.some((row) => row.length > MAX_DATASET_COLUMNS || row.some((cell) => String(cell).length > MAX_DATASET_CELL_LENGTH))) throw new Error('Excel 数据规模超过限制')
    const firstRow = aoa[0] ?? []
    const cols = hasHeader ? firstRow.map(String) : Array.from({ length: firstRow.length }, (_, index) => `列${index + 1}`)
    return normalizeDataset({
      name,
      columns: cols,
      rows: aoa.slice(hasHeader ? 1 : 0),
      recordsPerLabel: options.recordsPerLabel ?? 1,
      ...(options.sourcePath ? { sourcePath: options.sourcePath } : {}),
      sourceFormat: { hasHeader, ...(sheetName ? { sheetName } : {}) }
    }, name)
  }
  const text = decodeDelimitedText(await file.arrayBuffer(), options.encoding ?? 'auto')
  const ext = file.name.toLowerCase().split('.').pop()
  const delimiter = options.delimiter ?? (ext === 'tsv' || ext === 'tab' ? '\t' : detectDelimiter(text))
  const rows = parseCSV(text, delimiter)
  const hasHeader = options.hasHeader !== false
  const firstRow = rows[0] ?? []
  const width = rows.reduce((max, row) => Math.max(max, row.length), 0)
  const cols = Array.from({ length: width }, (_, index) => hasHeader ? firstRow[index] ?? '' : `列${index + 1}`)
  return normalizeDataset({
    name,
    columns: cols,
    rows: rows.slice(hasHeader ? 1 : 0),
    recordsPerLabel: options.recordsPerLabel ?? 1,
    ...(options.sourcePath ? { sourcePath: options.sourcePath } : {}),
    sourceFormat: { delimiter, encoding: options.encoding ?? 'auto', hasHeader }
  }, name)
}

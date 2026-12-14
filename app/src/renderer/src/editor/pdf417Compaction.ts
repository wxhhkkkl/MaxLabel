/**
 * PDF417 数据压缩模式（复刻版调试项）。
 *
 * PDF417 支持三种数据压缩模式：Text（文本）、Byte（字节）、Numeric（数字）。
 * BWIPP 默认自动混用；这里按用户选择强制生成数据码字（不含纠错码/符号长度），
 * 以 `^NNN` 原始码字交给 BWIPP（raw），便于和 LabelShop 的输出对比。
 */

export type Pdf417CompactionMode = 'auto' | 'text' | 'byte' | 'numeric'

const ALPHA: Record<string, number> = {}
for (let i = 0; i < 26; i += 1) ALPHA[String.fromCharCode(65 + i)] = i
ALPHA[' '] = 26

const LOWER: Record<string, number> = {}
for (let i = 0; i < 26; i += 1) LOWER[String.fromCharCode(97 + i)] = i
LOWER[' '] = 26

const MIXED: Record<string, number> = {
  '0': 0, '1': 1, '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7, '8': 8, '9': 9,
  '&': 10, '\r': 11, '\t': 12, ',': 13, ':': 14, '#': 15, '-': 16, '.': 17,
  '$': 18, '/': 19, '+': 20, '%': 21, '*': 22, '=': 23, '^': 24, ' ': 26
}

const PUNCT: Record<string, number> = {
  ';': 0, '<': 1, '>': 2, '@': 3, '[': 4, '\\': 5, ']': 6, '_': 7, '`': 8, '~': 9,
  '!': 10, '\r': 11, '\t': 12, ',': 13, ':': 14, '\n': 15, '-': 16, '.': 17,
  '$': 18, '/': 19, '"': 20, '|': 21, '*': 22, '(': 23, ')': 24, '?': 25,
  '{': 26, '}': 27, "'": 28
}

type TextSubmode = 'alpha' | 'lower' | 'mixed'

/** Text 压缩：逐字符选择 Alpha/Lower/Mixed 子模式，Punct 用 PS 单字符切换。 */
function textValues(text: string): number[] | null {
  const values: number[] = []
  let current: TextSubmode = 'alpha'
  for (const char of Array.from(text)) {
    const maps = current === 'alpha' ? ALPHA : current === 'lower' ? LOWER : MIXED
    if (maps[char] !== undefined) {
      values.push(maps[char])
      continue
    }
    // Punct 只能 PS 切换（单字符），不改变当前子模式。
    if (PUNCT[char] !== undefined) {
      values.push(29, PUNCT[char])
      continue
    }
    if (MIXED[char] !== undefined) {
      // 从 Alpha/Lower 切到 Mixed 都是 28 (ML)。
      values.push(28)
      current = 'mixed'
      values.push(MIXED[char])
      continue
    }
    if (LOWER[char] !== undefined) {
      if (current === 'alpha') {
        values.push(27) // LL
        current = 'lower'
      } else {
        values.push(28) // ML
        current = 'lower'
      }
      values.push(LOWER[char])
      continue
    }
    if (ALPHA[char] !== undefined) {
      if (current === 'lower') {
        values.push(27) // AS 单字符切 Alpha
        values.push(ALPHA[char])
        continue
      }
      // 从 Mixed 切 Alpha 是 27 (AL)
      values.push(27)
      current = 'alpha'
      values.push(ALPHA[char])
      continue
    }
    return null
  }
  return values
}

function textCodewords(text: string): number[] | null {
  if (!text) return null
  const values = textValues(text)
  if (!values) return null
  const out: number[] = [900]
  for (let index = 0; index < values.length; index += 2) {
    out.push(30 * values[index] + (values[index + 1] ?? 29))
  }
  return out
}

function byteCodewords(bytes: number[]): number[] | null {
  if (!bytes.length) return null
  const out: number[] = [924]
  let index = 0
  for (; index + 6 <= bytes.length; index += 6) {
    let value = 0n
    for (let offset = 0; offset < 6; offset += 1) value = (value << 8n) | BigInt(bytes[index + offset])
    const group = [0, 0, 0, 0, 0]
    for (let slot = 4; slot >= 0; slot -= 1) {
      group[slot] = Number(value % 900n)
      value /= 900n
    }
    out.push(...group)
  }
  for (; index < bytes.length; index += 1) out.push(bytes[index])
  return out
}

function numericCodewords(text: string): number[] | null {
  if (!/^\d+$/.test(text)) return null
  const out: number[] = [902]
  for (let start = 0; start < text.length; start += 44) {
    const group = text.slice(start, start + 44)
    const count = Math.floor(group.length / 3) + 1
    let value = BigInt(`1${group}`)
    const codewords = new Array<number>(count).fill(0)
    for (let slot = count - 1; slot >= 0; slot -= 1) {
      codewords[slot] = Number(value % 900n)
      value /= 900n
    }
    if (value !== 0n) return null
    out.push(...codewords)
  }
  return out
}

/**
 * 生成 PDF417 raw 数据码字串（`^NNN`）；返回 null 表示该模式不适用，
 * 调用方应回退到 BWIPP 自动压缩。
 */
export function pdf417RawCodewords(mode: Pdf417CompactionMode, text: string, bytes: number[]): string | null {
  let codewords: number[] | null = null
  if (mode === 'text') codewords = textCodewords(text)
  else if (mode === 'byte') codewords = byteCodewords(bytes)
  else if (mode === 'numeric') codewords = numericCodewords(text)
  if (!codewords) return null
  return codewords.map((value) => `^${String(value).padStart(3, '0')}`).join('')
}

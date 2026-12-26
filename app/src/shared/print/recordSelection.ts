export type PrintRecordRange = 'all' | 'selected'
export type RecordSelectionError = 'empty' | 'invalid' | 'out-of-range'

export interface ParsedRecordSelection {
  /** 0-based dataset row indexes, in first-seen input order. */
  indices: number[]
  error?: RecordSelectionError
}

/**
 * 解析「所选记录」：支持逗号分隔单条与 `2-5` 闭区间范围，例如 `1,2,5-10,30`。
 * 输出按输入顺序去重后的 0 基记录下标；任何非法项都会让整段输入报错。
 */
export function parseRecordSelection(input: string, total: number): ParsedRecordSelection {
  const tokens = input.split(/[,，、]/).map((token) => token.trim()).filter(Boolean)
  if (!tokens.length) return { indices: [], error: 'empty' }
  const indices: number[] = []
  const seen = new Set<number>()
  const push = (row: number) => {
    const index = row - 1
    if (!seen.has(index)) {
      seen.add(index)
      indices.push(index)
    }
  }
  for (const token of tokens) {
    const single = /^(\d+)$/.exec(token)
    if (single) {
      const row = parseInt(single[1], 10)
      if (row < 1) return { indices: [], error: 'invalid' }
      if (row > total) return { indices: [], error: 'out-of-range' }
      push(row)
      continue
    }
    const range = /^(\d+)\s*-\s*(\d+)$/.exec(token)
    if (!range) return { indices: [], error: 'invalid' }
    const start = parseInt(range[1], 10)
    const end = parseInt(range[2], 10)
    if (start < 1 || end < start) return { indices: [], error: 'invalid' }
    if (end > total) return { indices: [], error: 'out-of-range' }
    for (let row = start; row <= end; row += 1) push(row)
  }
  return { indices }
}

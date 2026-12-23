export type LocateMode = 'num' | 'field'
export type LocateDirection = 'from-start' | 'forward' | 'backward' | 'forward-cycle' | 'backward-cycle'

export interface LocateSearchState {
  mode: LocateMode
  direction: LocateDirection
  field: string
  content: string
  fuzzy: boolean
}

/** 定位记录对话框与右侧快捷搜索框共用的默认条件：按字段内容查找、向前循环、模糊匹配。 */
export const DEFAULT_LOCATE_SEARCH: LocateSearchState = {
  mode: 'field',
  direction: 'forward-cycle',
  field: '',
  content: '',
  fuzzy: true
}

export type LocateResult =
  | { ok: true; index: number }
  | { ok: false; error: 'invalid-number' | 'missing-field' | 'not-found' }

export function locateRecordIndex(
  search: LocateSearchState,
  params: { total: number; cols: string[]; rows: string[][]; currentIndex: number; recordNumber?: number | string }
): LocateResult {
  const { total, cols, rows, currentIndex, recordNumber } = params
  if (search.mode === 'num') {
    const v = typeof recordNumber === 'number' ? recordNumber : parseInt(String(recordNumber ?? ''), 10)
    if (!Number.isFinite(v) || v < 1) return { ok: false, error: 'invalid-number' }
    return { ok: true, index: Math.min(Math.trunc(v) - 1, Math.max(0, total - 1)) }
  }
  const colIdx = cols.indexOf(search.field)
  if (colIdx < 0 || !search.content) return { ok: false, error: 'missing-field' }
  const fromStart = search.direction === 'from-start'
  const step = search.direction.startsWith('backward') ? -1 : 1
  const cycle = search.direction.endsWith('-cycle')
  const origin = fromStart
    ? -1
    : Math.max(0, Math.min(Math.max(0, total - 1), currentIndex))
  const matches = (i: number) => {
    const cell = rows[i]?.[colIdx] ?? ''
    return search.fuzzy ? cell.toLowerCase().includes(search.content.toLowerCase()) : cell === search.content
  }
  const candidates: number[] = []
  for (let i = origin + step; i >= 0 && i < total; i += step) candidates.push(i)
  if (cycle && total > 0) {
    for (let i = step > 0 ? 0 : total - 1; i !== origin; i += step) {
      if (i >= 0 && i < total) candidates.push(i)
    }
  }
  const foundIndex = candidates.find((i) => matches(i))
  if (foundIndex !== undefined) return { ok: true, index: foundIndex }
  return { ok: false, error: 'not-found' }
}

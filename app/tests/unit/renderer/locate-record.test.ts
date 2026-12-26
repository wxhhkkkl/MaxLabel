import { describe, expect, it } from 'vitest'
import { DEFAULT_LOCATE_SEARCH, locateRecordIndex } from '@/features/printing/locateRecord'

const rows = [['a', '1'], ['b', '2'], ['c', '3'], ['d', '4'], ['e', '5']]

describe('locateRecordIndex', () => {
  it('defaults to field-content search with cyclic forward direction and fuzzy match', () => {
    expect(DEFAULT_LOCATE_SEARCH).toMatchObject({ mode: 'field', direction: 'forward-cycle', fuzzy: true, content: '' })
  })

  it('finds by field content using direction and fuzzy settings', () => {
    const result = locateRecordIndex(
      { ...DEFAULT_LOCATE_SEARCH, field: '字段2', content: '3', direction: 'from-start' },
      { total: 5, cols: ['字段1', '字段2'], rows, currentIndex: 4 }
    )
    expect(result).toEqual({ ok: true, index: 2 })
  })

  it('wraps around when searching from the current record in cyclic mode', () => {
    const result = locateRecordIndex(
      { ...DEFAULT_LOCATE_SEARCH, field: '字段1', content: 'a' },
      { total: 5, cols: ['字段1', '字段2'], rows, currentIndex: 3 }
    )
    expect(result).toEqual({ ok: true, index: 0 })
  })

  it('looks up by record number in number mode', () => {
    const result = locateRecordIndex(
      { ...DEFAULT_LOCATE_SEARCH, mode: 'num' },
      { total: 5, cols: ['字段1'], rows, currentIndex: 0, recordNumber: '33' }
    )
    expect(result).toEqual({ ok: true, index: 4 })
    expect(locateRecordIndex(
      { ...DEFAULT_LOCATE_SEARCH, mode: 'num' },
      { total: 5, cols: ['字段1'], rows, currentIndex: 0, recordNumber: '' }
    )).toEqual({ ok: false, error: 'invalid-number' })
  })

  it('reports missing field/content and not-found results', () => {
    expect(locateRecordIndex(
      { ...DEFAULT_LOCATE_SEARCH, field: '字段1', content: '' },
      { total: 5, cols: ['字段1'], rows, currentIndex: 0 }
    )).toEqual({ ok: false, error: 'missing-field' })
    expect(locateRecordIndex(
      { ...DEFAULT_LOCATE_SEARCH, field: '字段1', content: 'zzz' },
      { total: 5, cols: ['字段1'], rows, currentIndex: 0 }
    )).toEqual({ ok: false, error: 'not-found' })
  })
})

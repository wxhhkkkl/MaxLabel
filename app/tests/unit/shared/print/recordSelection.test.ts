import { describe, expect, it } from 'vitest'
import { parseRecordSelection } from '@shared/print/recordSelection'

describe('parseRecordSelection', () => {
  it('parses comma-separated record numbers and inclusive ranges', () => {
    expect(parseRecordSelection('1,2,5-10,30', 35)).toEqual({
      indices: [0, 1, 4, 5, 6, 7, 8, 9, 29]
    })
  })

  it('supports Chinese commas, whitespace, duplicates and unsorted input', () => {
    expect(parseRecordSelection(' 3，1、3, 2-3 ', 5)).toEqual({
      indices: [2, 0, 1]
    })
  })

  it('reports empty input', () => {
    expect(parseRecordSelection('   ', 5)).toEqual({ indices: [], error: 'empty' })
  })

  it('reports malformed numbers and reversed ranges', () => {
    expect(parseRecordSelection('1,abc', 5)).toEqual({ indices: [], error: 'invalid' })
    expect(parseRecordSelection('5-2', 5)).toEqual({ indices: [], error: 'invalid' })
    expect(parseRecordSelection('0', 5)).toEqual({ indices: [], error: 'invalid' })
  })

  it('reports record numbers outside the dataset range', () => {
    expect(parseRecordSelection('1,6', 5)).toEqual({ indices: [], error: 'out-of-range' })
  })
})

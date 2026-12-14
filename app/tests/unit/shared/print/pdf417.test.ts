import { describe, expect, it } from 'vitest'
import {
  PDF417_MAX_COLUMNS,
  PDF417_MAX_ROWS,
  pdf417AutoColumns,
  pdf417Rows
} from '@shared/print/pdf417'

describe('PDF417 自动列数', () => {
  it('按标准计算行数：每行 = 数据 + 纠错 + 长度码字，最少 3 行', () => {
    expect(pdf417Rows(5, 8, 1)).toBe(14)
    expect(pdf417Rows(5, 8, 2)).toBe(7)
    expect(pdf417Rows(0, 0, 30)).toBe(3)
    expect(pdf417Rows(927, 0, 30)).toBe(31)
  })

  it('自动列数让整个符号的宽高比接近 2:1', () => {
    // 10 位数字 + 自动纠错 2 级（8 个纠错码字）。
    expect(pdf417AutoColumns(5, 8)).toBe(1)
    // 500 位数字（数字压缩约 167 个数据码字）+ 自动纠错 4 级（32 个纠错码字）。
    expect(pdf417AutoColumns(167, 32)).toBe(7)
  })

  it('自动列数遵守 30 列 / 90 行的上限，并覆盖接近最大容量的数据', () => {
    const columns = pdf417AutoColumns(863, 64)
    expect(columns).toBeLessThanOrEqual(PDF417_MAX_COLUMNS)
    expect(pdf417Rows(863, 64, columns)).toBeLessThanOrEqual(PDF417_MAX_ROWS)
    // 容量接近上限时，列数太小会超过 90 行，必须自动加大。
    expect(pdf417AutoColumns(863, 64)).toBeGreaterThan(1)
  })

  it('自定义层高按比例影响宽高比', () => {
    // 层高 6X 时，同样的列数会让符号变高，最优列数随之变大。
    expect(pdf417AutoColumns(5, 8, 6)).toBeGreaterThanOrEqual(pdf417AutoColumns(5, 8, 3))
  })
})

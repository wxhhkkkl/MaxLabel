import { describe, expect, it } from 'vitest'
import { collectPurchasedLabels, extractLabelSizeMm } from '@main/mallPurchasedLabels'

describe('extractLabelSizeMm', () => {
  it('parses common label size spellings', () => {
    expect(extractLabelSizeMm('三防热敏标签纸 40×30mm')).toEqual({ widthMm: 40, heightMm: 30 })
    expect(extractLabelSizeMm('标签纸 100mm x 70mm 圆角8枚/页')).toEqual({ widthMm: 100, heightMm: 70 })
    expect(extractLabelSizeMm('A4 不干胶标签 210 x 297 mm')).toEqual({ widthMm: 210, heightMm: 297 })
    expect(extractLabelSizeMm('40*30')).toEqual({ widthMm: 40, heightMm: 30 })
  })

  it('ignores text without a width×height pair', () => {
    expect(extractLabelSizeMm('三防热敏标签纸')).toBeUndefined()
    expect(extractLabelSizeMm('100mm 单卷')).toBeUndefined()
  })
})

describe('collectPurchasedLabels', () => {
  const orders = [
    {
      id: 1,
      no: 'O-1',
      status: 10,
      createTime: 1000,
      items: [
        { spuName: '三防热敏标签纸 40×30mm', properties: [{ propertyName: '规格', valueName: '40×30mm' }] },
        { spuName: '碳带 110mm x 300m', properties: [] }
      ]
    },
    {
      id: 2,
      no: 'O-2',
      status: 30,
      createTime: 2000,
      items: [
        { spuName: '铜版不干胶标签纸', properties: [{ propertyName: '尺寸', valueName: '100mm x 70mm' }] }
      ]
    },
    {
      id: 3,
      no: 'O-3',
      status: 0,
      createTime: 3000,
      items: [{ spuName: '未支付标签纸 50×20mm', properties: [] }]
    },
    {
      id: 4,
      no: 'O-4',
      status: 40,
      createTime: 4000,
      items: [{ spuName: '已取消标签纸 60×40mm', properties: [] }]
    }
  ]

  it('keeps paid label-paper items, drops non-label products and unpaid/canceled orders', () => {
    const labels = collectPurchasedLabels(orders)
    expect(labels).toEqual([
      expect.objectContaining({ widthMm: 100, heightMm: 70, orderId: 2, orderNo: 'O-2' }),
      expect.objectContaining({ widthMm: 40, heightMm: 30, orderId: 1, orderNo: 'O-1' })
    ])
    expect(labels.some((label) => label.productName.includes('碳带'))).toBe(false)
    expect(labels.some((label) => label.orderId === 3 || label.orderId === 4)).toBe(false)
  })

  it('deduplicates identical sizes and tolerates malformed orders', () => {
    const labels = collectPurchasedLabels([
      ...orders,
      { id: 5, no: 'O-5', status: 20, createTime: 5000, items: [{ spuName: '标签纸 40×30mm', properties: [] }] },
      null,
      { id: 6, no: 'O-6', status: 20, items: 'not-an-array' }
    ])
    expect(labels.filter((label) => label.widthMm === 40 && label.heightMm === 30)).toHaveLength(1)
  })
})

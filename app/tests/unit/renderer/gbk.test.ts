import iconv from 'iconv-lite'
import { describe, expect, it } from 'vitest'
import { encodeGbk } from '@/editor/gbk'

const samples = [
  '蜂蜜酒：美容养颜  强身补肾',
  'ABC123 www.360code.com',
  '联系电话：1234567890',
  '—…“”￥',
  ''
]

describe('GBK 编码（LabelShop ANSI / CP936）', () => {
  it('与 iconv-lite 的 GBK 编码一致', () => {
    for (const text of samples) {
      expect(Array.from(encodeGbk(text))).toEqual(Array.from(iconv.encode(text, 'gbk')))
    }
  })

  it('CP936 的欧元符号使用单字节 0x80', () => {
    expect(Array.from(encodeGbk('€'))).toEqual([0x80])
  })

  it('无法用 GBK 表示的字符按 Windows 规则转为 ?', () => {
    expect(Array.from(encodeGbk('😀'))).toEqual([0x3f])
  })
})

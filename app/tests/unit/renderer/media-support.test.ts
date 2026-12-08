import { describe, expect, it } from 'vitest'
import type { PrinterConfig } from '@shared/domain/printer'
import { mediaSupportOfSelection, mediaTypeOfSelection } from '@/features/label-formats/mediaType'

/**
 * 介质可选性（020 现场）：新建标签时，当前打印机能打哪种介质，另一种单选要置灰。
 */
function printer(over: Partial<PrinterConfig> = {}): PrinterConfig {
  return { driver: 'tspl', dpi: 203, port: { type: 'driver', encoding: 'utf8' }, ...over } as unknown as PrinterConfig
}

describe('介质可选性', () => {
  it('内置标签机只支持卷筒', () => {
    expect(mediaSupportOfSelection(printer(), 'ls:zenpert-tspl-300')).toEqual({ roll: true, sheet: false })
  })

  it('Windows 驱动两种都放行（驱动按页面渲染，页面尺寸任意）', () => {
    expect(mediaSupportOfSelection(printer(), 'Zenpert TSPL-N (300 dpi)')).toEqual({ roll: true, sheet: true })
    expect(mediaSupportOfSelection(printer(), 'Zebra ZT230')).toEqual({ roll: true, sheet: true })
    expect(mediaSupportOfSelection(printer(), 'HP LaserJet Pro M329')).toEqual({ roll: true, sheet: true })
    // 020 现场：PDF 虚拟打印机没有物理介质限制
    expect(mediaSupportOfSelection(printer(), 'Microsoft Print to PDF')).toEqual({ roll: true, sheet: true })
  })

  it('直连端口（TCP/COM）按卷筒处理', () => {
    expect(mediaSupportOfSelection(printer({ port: { type: 'tcp', encoding: 'utf8' } as never }), '')).toEqual({ roll: true, sheet: false })
  })

  it('认不出打印机时两种都放行，不拦人', () => {
    expect(mediaSupportOfSelection(printer(), '')).toEqual({ roll: true, sheet: true })
  })
})

/**
 * 「选择标签格式」页的介质由打印机类别决定（真机 probe-09 / round-105）：
 * LabelShop 内置打印机 → 卷筒；普通 Windows 页式打印机 → 平张；
 * Windows 驱动安装的标签机按打印机名称命中判断。
 */
describe('选择标签格式页的介质判定', () => {
  it('LabelShop 内置打印机 → 卷筒', () => {
    expect(mediaTypeOfSelection(printer(), 'ls:zenpert-tspl-300')).toBe(0)
  })

  it('普通 Windows 页式打印机 → 平张', () => {
    for (const name of ['HP LaserJet Pro M329', 'Microsoft Print to PDF', 'OneNote (Desktop)', 'Canon iR-ADV C5535']) {
      expect(mediaTypeOfSelection(printer(), name)).toBe(1)
    }
  })

  it('Windows 驱动的标签机按名称命中 → 卷筒（命中 ROLL_PRINTER_PATTERN 的品牌词）', () => {
    for (const name of [
      'Gprinter GP-1324D',
      '佳博 GP-1324D',
      'Zebra ZT230',
      '斑马 ZT230',
      'TSC TTP-244 Pro',
      'Xprinter XP-365B',
      'HPRT SL42',
      'Argox OS-214',
      'Zenpert 4T530',
      '新北洋 BTP-L630',
      'SNBC BTP-L630',
      'BTP-2002NP'
    ]) {
      expect(mediaTypeOfSelection(printer(), name)).toBe(0)
    }
  })

  it('未选具体打印机时看已保存配置', () => {
    expect(mediaTypeOfSelection(printer({ printerName: 'Zebra ZT230' }), '')).toBe(0)
    expect(mediaTypeOfSelection(printer({ printerName: 'HP LaserJet Pro M329' }), '')).toBe(1)
    expect(mediaTypeOfSelection(printer({ port: { type: 'tcp', encoding: 'utf8' } as never }), '')).toBe(0)
  })

  it('已保存配置的 model/profile 也参与名称识别', () => {
    expect(mediaTypeOfSelection(printer({ model: 'GP-1324D' }), '')).toBe(0)
    expect(mediaTypeOfSelection(printer({ model: 'BTP-L630' }), '')).toBe(0)
    expect(mediaTypeOfSelection(printer({ profile: 'HP LaserJet Pro' }), '')).toBe(1)
  })

  it('空环境没有任何打印机信息时沿用卷筒兜底', () => {
    expect(mediaTypeOfSelection(printer(), '')).toBe(0)
  })
})

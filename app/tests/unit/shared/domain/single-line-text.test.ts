import { describe, expect, it } from 'vitest'
import type { LabelDoc } from '@shared/domain/document'
import { isSingleLineText, singleLineTextValue } from '@shared/domain/objects'
import { resolvePrintScene } from '@shared/print/scene'
import { dataCtx } from '../../../helpers/factories'

function docWith(textType: 'single' | 'multi', value: string): LabelDoc {
  return {
    version: 2,
    name: '单行文本',
    widthMm: 60,
    heightMm: 40,
    objects: [{
      id: 't', type: 'text', x: 2, y: 2, w: 50, h: 8, rotation: 0,
      fontFamily: 'Arial', fontSize: 4, bold: false, align: 'left', color: '#000000',
      textType,
      source: { kind: 'constant', value }
    }]
  }
}

describe('单行文本不支持换行', () => {
  it('文本类型缺省或 single 视为单行，多行/圆形保留换行能力', () => {
    expect(isSingleLineText({})).toBe(true)
    expect(isSingleLineText({ textType: 'single' })).toBe(true)
    expect(isSingleLineText({ textType: 'multi' })).toBe(false)
    expect(isSingleLineText({ textType: 'circle' })).toBe(false)
  })

  it('单行文本值去掉回车/换行符', () => {
    expect(singleLineTextValue('第一行\r\n第二行\n第三行\r第四行')).toBe('第一行第二行第三行第四行')
    expect(singleLineTextValue('无换行')).toBe('无换行')
  })

  it('打印场景里单行文本把换行符拼回一行，多行文本保留换行', () => {
    const single = resolvePrintScene(docWith('single', '第一行\n第二行'), dataCtx())
    const multi = resolvePrintScene(docWith('multi', '第一行\n第二行'), dataCtx())
    const singleText = single.primitives.find((primitive) => primitive.kind === 'text')
    const multiText = multi.primitives.find((primitive) => primitive.kind === 'text')
    expect(singleText?.kind === 'text' ? singleText.value : '').toBe('第一行第二行')
    expect(multiText?.kind === 'text' ? multiText.value : '').toBe('第一行\n第二行')
  })

  it('单行文本里的 <CR>/<LF> 控制字符也按单行处理', () => {
    const single = resolvePrintScene(docWith('single', 'AB<CR><LF>CD'), dataCtx())
    const text = single.primitives.find((primitive) => primitive.kind === 'text')
    expect(text?.kind === 'text' ? text.value : '').toBe('ABCD')
  })
})

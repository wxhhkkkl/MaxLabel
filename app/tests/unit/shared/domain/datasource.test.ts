import { describe, expect, it } from 'vitest'
import type { Dataset, SerialSource } from '@shared/domain/datasource'
import { advanceSerial, applyObjectFormat, parseSerialKeyboardInitial, resolveObjectText, resolveSourceText } from '@shared/domain/datasource'
import { dataCtx } from '../../../helpers/factories'

const inventory: Dataset = {
  name: 'inventory',
  columns: ['SKU', 'name'],
  rows: [
    ['A-01', 'alpha'],
    ['B-02', 'beta']
  ]
}

describe('serial source', () => {
  it('resolves the current value from the label index', () => {
    const source = { kind: 'serial' as const, prefix: 'SN-', start: 1001, step: 1, digits: 4, current: 5 }
    expect(resolveSourceText(source, dataCtx({ labelIndex: 1 }))).toBe('SN-0005')
    expect(resolveSourceText(source, dataCtx({ labelIndex: 3 }))).toBe('SN-0007')
  })

  it('边界值类型按终点值位数补零：1–100 的起始是 001', () => {
    const source = { kind: 'serial' as const, prefix: '', start: 1, step: 1, digits: 1, current: 1, serialType: 'boundary' as const, end: 100, padZero: true }
    expect(resolveSourceText(source, dataCtx({ labelIndex: 1 }))).toBe('001')
    expect(resolveSourceText(source, dataCtx({ labelIndex: 100 }))).toBe('100')
    expect(resolveSourceText({ ...source, padZero: false }, dataCtx({ labelIndex: 1 }))).toBe('1')
  })

  it('pads to the start width only when 「补0」 is on, keeping old templates padded', () => {
    const base = { kind: 'serial' as const, prefix: 'SN-', start: 1, step: 1, digits: 4, current: 1 }
    expect(resolveSourceText({ ...base, padZero: false }, dataCtx())).toBe('SN-1')
    expect(resolveSourceText({ ...base, padZero: true }, dataCtx())).toBe('SN-0001')
    expect(resolveSourceText(base, dataCtx())).toBe('SN-0001')
  })

  it('repeats by label and advances once per repeat group', () => {
    const source = { kind: 'serial' as const, prefix: 'NO.', start: 1, step: 1, digits: 3, current: 1, repeat: 2, repeatBasis: 'label' as const }
    expect(resolveSourceText(source, dataCtx({ labelIndex: 1 }))).toBe('NO.001')
    expect(resolveSourceText(source, dataCtx({ labelIndex: 2 }))).toBe('NO.001')
    expect(resolveSourceText(source, dataCtx({ labelIndex: 3 }))).toBe('NO.002')
    expect((advanceSerial(source, 2) as SerialSource).current).toBe(2)
  })

  it('resets a label-basis serial per database record when requested', () => {
    const source = { kind: 'serial' as const, prefix: '', start: 1, step: 1, digits: 1, current: 1, repeat: 1, repeatBasis: 'label' as const, resetEachRecord: true }
    expect(resolveSourceText(source, dataCtx({ labelIndex: 1, recordIndex: 0, recordLabelIndex: 0 }))).toBe('1')
    expect(resolveSourceText(source, dataCtx({ labelIndex: 2, recordIndex: 0, recordLabelIndex: 1 }))).toBe('2')
    // 第二条记录重新从 1 开始。
    expect(resolveSourceText(source, dataCtx({ labelIndex: 3, recordIndex: 1, recordLabelIndex: 0 }))).toBe('1')
    expect(resolveSourceText(source, dataCtx({ labelIndex: 4, recordIndex: 1, recordLabelIndex: 1 }))).toBe('2')
    // 复位序列是记录内位置，打印后不推进模板里的 current。
    expect((advanceSerial(source, { labels: 4, records: 2 }) as SerialSource).current).toBe(1)
  })

  it('advances by logical print quantity for both repeat bases', () => {
    const labelBasis = { kind: 'serial' as const, prefix: '', start: 1, step: 1, digits: 3, current: 1, repeat: 2, repeatBasis: 'label' as const }
    // 逻辑打印数量 2、每 2 张进 1 → 进 1（单签拷贝不推进）。
    expect((advanceSerial(labelBasis, { labels: 4, records: 2 }) as SerialSource).current).toBe(2)
    const recordBasis = { ...labelBasis, repeatBasis: 'record' as const }
    expect((advanceSerial(recordBasis, { labels: 4, records: 2 }) as SerialSource).current).toBe(2)
  })

  it('单签拷贝共享同一个序列号，打印后只按打印数量推进', () => {
    const source = { kind: 'serial' as const, prefix: '', start: 1, step: 1, digits: 3, current: 1, repeat: 1, repeatBasis: 'record' as const }
    expect(resolveSourceText(source, dataCtx({ labelIndex: 1, logicalLabelIndex: 0 }))).toBe('001')
    expect(resolveSourceText(source, dataCtx({ labelIndex: 2, logicalLabelIndex: 0 }))).toBe('001')
    expect((advanceSerial(source, { labels: 2, records: 1 }) as SerialSource).current).toBe(2)
    expect(resolveSourceText(source, dataCtx({ labelIndex: 1, logicalLabelIndex: 0 }))).toBe('001')
    expect(resolveSourceText(source, dataCtx({ labelIndex: 2, logicalLabelIndex: 1 }))).toBe('002')
    const afterTwo = advanceSerial(source, { labels: 2, records: 2 }) as SerialSource
    expect(afterTwo.current).toBe(3)
    expect(resolveSourceText(afterTwo, dataCtx({ labelIndex: 1, logicalLabelIndex: 0 }))).toBe('003')
  })

  it('序列号增量自然进位，减量下溢按位数回绕且不出负数（数字/字母同理）', () => {
    const inc = { kind: 'serial' as const, prefix: '', start: 999, step: 1, digits: 3, current: 999, padZero: true }
    expect(resolveSourceText(inc, dataCtx({ labelIndex: 1 }))).toBe('999')
    expect(resolveSourceText(inc, dataCtx({ labelIndex: 2 }))).toBe('1000')
    const dec = { kind: 'serial' as const, prefix: '', start: 1, step: -1, digits: 3, current: 1, padZero: true }
    expect(resolveSourceText(dec, dataCtx({ labelIndex: 1 }))).toBe('001')
    expect(resolveSourceText(dec, dataCtx({ labelIndex: 2 }))).toBe('000')
    expect(resolveSourceText(dec, dataCtx({ labelIndex: 3 }))).toBe('999')
    expect(resolveSourceText(dec, dataCtx({ labelIndex: 4 }))).toBe('998')
    const letters = { kind: 'serial' as const, prefix: '', start: 1, step: -1, digits: 1, current: 1, charset: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ' }
    expect(resolveSourceText(letters, dataCtx({ labelIndex: 1 }))).toBe('A')
    expect(resolveSourceText(letters, dataCtx({ labelIndex: 2 }))).toBe('Z')
    expect(resolveSourceText(letters, dataCtx({ labelIndex: 3 }))).toBe('Y')
    const hex = { kind: 'serial' as const, prefix: '', start: 15, step: 1, digits: 1, current: 15, charset: '0123456789ABCDEF' }
    expect(resolveSourceText(hex, dataCtx({ labelIndex: 1 }))).toBe('F')
    expect(resolveSourceText(hex, dataCtx({ labelIndex: 2 }))).toBe('10')
    const hexDec = { ...hex, start: 0, current: 0, step: -1, digits: 2 }
    expect(resolveSourceText(hexDec, dataCtx({ labelIndex: 1 }))).toBe('00')
    expect(resolveSourceText(hexDec, dataCtx({ labelIndex: 2 }))).toBe('FF')
  })

  it('减量推进后当前值按位数回绕，不保存负数', () => {
    const dec = { kind: 'serial' as const, prefix: '', start: 1, step: -1, digits: 1, current: 1, padZero: true }
    const afterOne = advanceSerial(dec, 1) as SerialSource
    expect(afterOne.current).toBe(0)
    // 从 1 减量打印 2 个：当前值 1 - 2 = -1，按 1 位十进制回绕为 9。
    const afterTwo = advanceSerial(dec, { labels: 2, records: 2 }) as SerialSource
    expect(afterTwo.current).toBe(9)
    expect(resolveSourceText(afterTwo, dataCtx({ labelIndex: 1, logicalLabelIndex: 0 }))).toBe('9')
    const letters = { kind: 'serial' as const, prefix: '', start: 1, step: -1, digits: 1, current: 1, charset: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ' }
    const afterLetter = advanceSerial(letters, 1) as SerialSource
    expect(afterLetter.current).toBe(26)
    expect(resolveSourceText(afterLetter, dataCtx({ labelIndex: 1, logicalLabelIndex: 0 }))).toBe('Z')
  })

  it('accepts initial values from keyboard or a database field', () => {
    const keyboard = {
      kind: 'serial' as const,
      prefix: '',
      start: 1,
      step: 1,
      digits: 3,
      current: 1,
      initialValueSource: 'keyboard' as const,
      initialValueField: '批号'
    }
    // 键盘输入的长度决定显示位数：输入 12（不是 012）→ 12、13、14。
    expect(resolveSourceText(keyboard, dataCtx({ labelIndex: 1, keyboardValues: { 批号: '12' } }))).toBe('12')
    expect(resolveSourceText(keyboard, dataCtx({ labelIndex: 2, keyboardValues: { 批号: '12' } }))).toBe('13')
    expect(resolveSourceText(keyboard, dataCtx({ labelIndex: 3, keyboardValues: { 批号: '12' } }))).toBe('14')
    expect(resolveSourceText({ ...keyboard, charset: '0123456789' }, dataCtx({ keyboardValues: { 批号: '0012' } }))).toBe('0012')
    expect(parseSerialKeyboardInitial({ charset: '0123456789' }, '1A').ok).toBe(false)
    // 打印后从键盘输入 12 继续推进并保留输入位数：下次初始值 13（不是 000 + 1 = 001）。
    const afterPrint = advanceSerial(keyboard, { labels: 1, records: 1 }, dataCtx({ keyboardValues: { 批号: '12' } })) as typeof keyboard
    expect(afterPrint.current).toBe(13)
    expect(afterPrint.digits).toBe(2)
    expect(resolveSourceText(afterPrint, dataCtx())).toBe('13')

    const database = {
      kind: 'serial' as const,
      prefix: '',
      start: 1,
      step: 1,
      digits: 2,
      current: 1,
      initialValueSource: 'database' as const,
      initialValueField: '起始值'
    }
    expect(
      resolveSourceText(
        database,
        dataCtx({
          labelIndex: 1,
          recordIndex: 0,
          activeDataset: 'd',
          datasets: { d: { name: 'd', columns: ['起始值'], rows: [['7']] } }
        })
      )
    ).toBe('07')
  })
})

describe('database source', () => {
  it('reads the selected field and supports record offsets', () => {
    const ctx = dataCtx({ recordIndex: 0, datasets: { inventory } })
    expect(resolveSourceText({ kind: 'database', dataset: 'inventory', field: 'name' }, ctx)).toBe('alpha')
    expect(resolveSourceText({ kind: 'database', dataset: 'inventory', field: 'SKU', recordOffset: 1 }, ctx)).toBe('B-02')
    expect(resolveSourceText({ kind: 'database', dataset: 'inventory', field: 'name' }, { ...ctx, recordIndex: 1 })).toBe('beta')
  })

  it('导入的 lsdx 在数据集引入前用保存值占位，引入后以数据集为准', () => {
    const imported = { kind: 'database' as const, dataset: 'Database1', field: '商品名称', sampleValue: '多头仙子之吻' }
    // 数据集缺失：版面显示文件里保存的那一行，不再整片空白。
    expect(resolveSourceText(imported, dataCtx({ datasets: {} }))).toBe('多头仙子之吻')
    // 字段名对不上（数据集改过名/换了列）：同样退回保存值。
    expect(resolveSourceText(imported, dataCtx({ datasets: { Database1: inventory } }))).toBe('多头仙子之吻')
    // 数据集和字段都在：一律以数据集为准。
    const bound = { ...imported, field: 'name' }
    expect(resolveSourceText(bound, dataCtx({ datasets: { Database1: inventory } }))).toBe('alpha')
  })
})

describe('date and time sources', () => {
  const fixedLocal = new Date(2024, 0, 2, 3, 4, 5).getTime()
  const fixedUtc = Date.UTC(2024, 0, 2, 3, 4, 5)

  it('uses a fixed clock for the whole job', () => {
    expect(resolveSourceText({ kind: 'date', format: 'yyyy-MM-dd' }, dataCtx({ now: fixedLocal }))).toBe('2024-01-02')
    expect(resolveSourceText({ kind: 'time', format: 'HH:mm:ss' }, dataCtx({ now: fixedLocal }))).toBe('03:04:05')
  })

  it('supports Chinese formats and day offsets', () => {
    expect(resolveSourceText({ kind: 'date', format: 'yyyy年M月d日', offset: 1 }, dataCtx({ now: fixedLocal }))).toBe('2024年1月3日')
  })

  it('supports time regions and minute offsets', () => {
    expect(resolveSourceText({ kind: 'time', format: 'HH:mm:ss', region: 'UTC', offset: 60 }, dataCtx({ now: fixedUtc }))).toBe('04:04:05')
  })
})

describe('constant, keyboard and formatting', () => {
  it('resolves constants and keyboard values', () => {
    expect(resolveSourceText({ kind: 'constant', value: 'ABC' }, dataCtx())).toBe('ABC')
    expect(resolveSourceText({ kind: 'keyboard', label: '请输入数量' }, dataCtx({ keyboardValues: { 请输入数量: '88' } }))).toBe('88')
  })

  it('applies case formatting and substring extraction', () => {
    expect(applyObjectFormat('AbcDef', 'upper', { start: 1, length: 4 })).toBe('BCDE')
  })

  it('supports trim, keep and length limits', () => {
    expect(applyObjectFormat('  ABCD  ', undefined, { start: 0, length: -1, cutType: 'trimLeft' })).toBe('ABCD  ')
    expect(applyObjectFormat('ABCDEFG', undefined, { start: 0, length: -1, cutType: 'keepRight', cutCount: 3 })).toBe('EFG')
    expect(applyObjectFormat('ABCDEFG', undefined, undefined, { mode: 'max', max: 4, trimDir: 'left' })).toBe('DEFG')
    expect(applyObjectFormat('7', undefined, undefined, { mode: 'min', min: 3, padDir: 'left', padChar: '0' })).toBe('007')
    expect(applyObjectFormat('7', undefined, undefined, { mode: 'min', min: 3, padDir: 'right', padChar: '0' })).toBe('700')
  })

  it('条码对象解析编码数据时忽略字符模板，文字对象仍应用模板', () => {
    const source = { kind: 'constant' as const, value: '12345' }
    expect(resolveObjectText({ type: 'barcode', source, charTemplate: '(01)?????' }, dataCtx())).toBe('12345')
    expect(resolveObjectText({ type: 'text', source, charTemplate: '(01)?????' }, dataCtx())).toBe('(01)12345')
  })
})

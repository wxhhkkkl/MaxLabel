import { describe, expect, it } from 'vitest'
import { resolveObjectText, sanitizeSharedName, isValidSharedName } from '@shared/domain/datasource'
import { propagateSharedSources, updateObjectWithSharedSources } from '@shared/domain/sharedSources'
import type { DataCtx, DataSource } from '@shared/domain/datasource'
import type { GroupObj, TextObj } from '@shared/domain/objects'
import { colorCtx, textObject } from '../../../helpers/color'

const ctx = (over: Partial<DataCtx> = {}): DataCtx => ({ ...colorCtx(), ...over }) as DataCtx

describe('共享变量名', () => {
  it('保留中文、英文和数字，去掉符号/空格', () => {
    expect(sanitizeSharedName('haha-1')).toBe('haha1')
    expect(sanitizeSharedName('批次A1')).toBe('批次A1')
    expect(sanitizeSharedName('批次-1')).toBe('批次1')
    expect(sanitizeSharedName('12abc')).toBe('12abc')
    expect(sanitizeSharedName('123456')).toBe('123456')
    expect(sanitizeSharedName('A_1')).toBe('A1')
  })

  it('校验规则：允许中文、英文、数字及纯数字', () => {
    expect(isValidSharedName('Batch01')).toBe(true)
    expect(isValidSharedName('1Batch')).toBe(true)
    expect(isValidSharedName('123456')).toBe(true)
    expect(isValidSharedName('批次号')).toBe(true)
    expect(isValidSharedName('批次A1')).toBe(true)
    expect(isValidSharedName('Batch-1')).toBe(false)
    expect(isValidSharedName('批次-1')).toBe(false)
    expect(isValidSharedName('')).toBe(true)
  })
})

describe('共享变量以最后保存为准', () => {
  it('同名主数据源同步到其它对象（A 键盘输入 → B 数据库）', () => {
    const saved = textObject({
      id: 'b',
      source: { kind: 'database', dataset: 'ds', field: 'no', sharedName: 'haha' }
    })
    const a = textObject({
      id: 'a',
      source: { kind: 'keyboard', label: '批次', sharedName: 'haha' }
    })
    const other = textObject({ id: 'c', source: { kind: 'constant', value: 'x' } })
    const result = propagateSharedSources([a, saved, other], saved)
    expect(result[0]).not.toBe(a)
    expect((result[0] as typeof a).source).toEqual(saved.source)
    // 保存对象本身由属性对话框提交，helper 不改动它
    expect(result[1]).toBe(saved)
    expect(result[2]).toBe(other)
  })

  it('子串共享名同样同步，且不影响主数据源', () => {
    const saved = textObject({
      id: 'b',
      source: { kind: 'constant', value: 'B' },
      subSources: [{ kind: 'keyboard', label: '单位', sharedName: 'unit' } as DataSource]
    })
    const a = textObject({
      id: 'a',
      source: { kind: 'constant', value: 'A' },
      subSources: [{ kind: 'constant', value: 'kg', sharedName: 'unit' } as DataSource]
    })
    const result = propagateSharedSources([a, saved], saved)
    expect((result[0] as typeof a).source).toEqual(a.source)
    expect((result[0] as typeof a).subSources?.[0]).toEqual(saved.subSources?.[0])
  })

  it('递归进入组合里的对象', () => {
    const saved = textObject({ id: 'saved', source: { kind: 'database', dataset: 'd', field: 'f', sharedName: 'v' } })
    const child = textObject({ id: 'child', source: { kind: 'keyboard', label: 'x', sharedName: 'v' } })
    const group: GroupObj = { id: 'g', type: 'group', x: 0, y: 0, w: 10, h: 10, rotation: 0, children: [child] }
    const result = propagateSharedSources([group], saved)
    expect((result[0] as GroupObj).children[0]).toMatchObject({ source: saved.source })
  })
})

describe('编辑数据源时同步共享变量', () => {
  it('修改常量值后把最新数据源同步到同名共享变量的其它对象', () => {
    const a = textObject({ id: 'a', source: { kind: 'constant', value: '旧值', sharedName: 'Batch' } })
    const b = textObject({ id: 'b', source: { kind: 'constant', value: '旧值', sharedName: 'Batch' } })
    const result = updateObjectWithSharedSources([a, b], 'a', {
      source: { kind: 'constant', value: '新值', sharedName: 'Batch' }
    })
    expect((result[0] as TextObj).source).toEqual({ kind: 'constant', value: '新值', sharedName: 'Batch' })
    expect((result[1] as TextObj).source).toEqual({ kind: 'constant', value: '新值', sharedName: 'Batch' })
  })

  it('修改子串后按共享变量名同步子串', () => {
    const a = textObject({
      id: 'a',
      source: { kind: 'constant', value: 'A' },
      subSources: [{ kind: 'constant', value: '旧单位', sharedName: 'unit' } as DataSource]
    })
    const b = textObject({
      id: 'b',
      source: { kind: 'constant', value: 'B' },
      subSources: [{ kind: 'constant', value: '旧单位', sharedName: 'unit' } as DataSource]
    })
    const result = updateObjectWithSharedSources([a, b], 'a', {
      subSources: [{ kind: 'constant', value: '新单位', sharedName: 'unit' } as DataSource]
    })
    expect((result[0] as TextObj).subSources?.[0]).toEqual({ kind: 'constant', value: '新单位', sharedName: 'unit' })
    expect((result[1] as TextObj).subSources?.[0]).toEqual({ kind: 'constant', value: '新单位', sharedName: 'unit' })
  })

  it('不改数据源的补丁不会动其它对象', () => {
    const a = textObject({ id: 'a', source: { kind: 'constant', value: '旧值', sharedName: 'Batch' } })
    const b = textObject({ id: 'b', source: { kind: 'constant', value: '旧值', sharedName: 'Batch' } })
    const result = updateObjectWithSharedSources([a, b], 'a', { x: 12 })
    expect(result[1]).toBe(b)
  })
})

describe('键盘输入在设计画布的提示文字', () => {
  it('编辑器用 placeholder，打印上下文不用', () => {
    const obj = textObject({ source: { kind: 'keyboard', label: '批次', placeholder: '1234567890' } })
    expect(resolveObjectText(obj, ctx({ previewKeyboard: true }))).toBe('1234567890')
    expect(resolveObjectText(obj, ctx())).toBe('')
  })

  it('已有键盘输入值时优先显示输入值', () => {
    const obj = textObject({ source: { kind: 'keyboard', label: '批次', placeholder: '提示' } })
    expect(resolveObjectText(obj, ctx({ previewKeyboard: true, keyboardValues: { 批次: 'ABC' } }))).toBe('ABC')
  })
})

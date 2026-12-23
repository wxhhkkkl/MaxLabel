import { describe, expect, it } from 'vitest'
import { effectiveStartLabel, nextStartLabelAfterPrint, nextTrackedStartLabel } from '@/features/printing/startSlot'

describe('打印起始槽位', () => {
  it('驱动打印使用起始标签', () => {
    expect(effectiveStartLabel('driver', 3)).toBe(3)
  })

  it('命令输出方式同样使用起始标签', () => {
    for (const port of ['usb', 'tcp', 'com', 'bluetooth', 'file', 'lpt', 'cloudbox'] as const) {
      expect(effectiveStartLabel(port, 2)).toBe(2)
    }
  })
})

describe('自动跟踪起始标签位置', () => {
  it('一张纸 8 个位置，从第 1 个开始打 5 枚 → 下次从第 6 个开始', () => {
    expect(nextTrackedStartLabel(1, 5, 8)).toBe(6)
  })

  it('从第 4 个位置打 5 枚正好排满 → 下次回到第 1 个', () => {
    expect(nextTrackedStartLabel(4, 5, 8)).toBe(1)
  })

  it('从第 4 个位置打 6 枚跨到下一张 → 下次从第 2 个开始', () => {
    expect(nextTrackedStartLabel(4, 6, 8)).toBe(2)
  })

  it('打满整张后位置不变，单标签纸张固定为第 1 个', () => {
    expect(nextTrackedStartLabel(1, 8, 8)).toBe(1)
    expect(nextTrackedStartLabel(3, 0, 8)).toBe(3)
    expect(nextTrackedStartLabel(2, 5, 1)).toBe(1)
  })
})

describe('自动跟踪只在平张多拼版时生效', () => {
  const flat = { rows: 2, cols: 4, mediaType: 1 as const }

  it('平张 + 驱动端口：推进到下一个槽位', () => {
    expect(nextStartLabelAfterPrint('driver', flat, 1, 5)).toBe(6)
  })

  it('卷筒 / 条幅不跟踪', () => {
    expect(nextStartLabelAfterPrint('driver', { ...flat, mediaType: 0 }, 1, 5)).toBeUndefined()
    expect(nextStartLabelAfterPrint('driver', { ...flat, mediaType: 2 }, 1, 5)).toBeUndefined()
  })

  it('命令输出端口同样跟踪（平张多拼版）', () => {
    expect(nextStartLabelAfterPrint('usb', flat, 1, 5)).toBe(6)
    expect(nextStartLabelAfterPrint('file', flat, 4, 5)).toBe(1)
  })

  it('只有一个位置的平张没有可选槽位', () => {
    expect(nextStartLabelAfterPrint('driver', { rows: 1, cols: 1, mediaType: 1 }, 1, 1)).toBeUndefined()
  })
})

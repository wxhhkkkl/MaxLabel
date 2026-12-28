import type { PortType } from '../../../../shared/domain/printer'
import type { PageLayout } from '../../../../shared/print/layout'

/**
 * 打印计划的起始槽位（1-based）。
 *
 * 平张多枚标签纸无论走 Windows 驱动还是命令输出（USB/TCP/COM/文件）都支持从
 * 指定的起始标签槽位开始；卷筒/条幅只有 1 个拼版位置，startSlot 会在计划里被夹为 0。
 */
export function effectiveStartLabel(_portType: PortType, startLabel: number): number {
  if (!Number.isFinite(startLabel) || startLabel < 1) return 1
  return Math.floor(startLabel)
}

/**
 * 「自动跟踪起始标签位置」：打印 physicalCount 枚后，下一次打印从哪个槽位开始。
 *
 * 槽位按整张纸循环：一张 8 个位置，从第 1 个位置打 5 枚 → 下次第 6 个；
 * 从第 4 个位置打 5 枚正好排满到第 8 个 → 下次回到第 1 个。
 */
export function nextTrackedStartLabel(startLabel: number, physicalCount: number, cellsPerPage: number): number {
  const cells = Math.max(1, Math.floor(cellsPerPage))
  if (cells <= 1) return 1
  const start = Math.min(cells, Math.max(1, Math.floor(startLabel)))
  const printed = Math.max(0, Math.floor(physicalCount))
  return ((start - 1 + printed) % cells) + 1
}

/**
 * 本次打印后是否推进起始槽位；不适用时返回 undefined。
 * 只有平张 + 多拼版位置（驱动打印或命令输出）才有“下一张纸从第几个位置开始”的概念。
 */
export function nextStartLabelAfterPrint(
  portType: PortType,
  layout: Pick<PageLayout, 'rows' | 'cols' | 'mediaType'> | undefined,
  startLabel: number,
  physicalCount: number
): number | undefined {
  if (layout?.mediaType !== 1) return undefined
  const cells = Math.max(1, layout.rows ?? 1) * Math.max(1, layout.cols ?? 1)
  if (cells <= 1) return undefined
  return nextTrackedStartLabel(effectiveStartLabel(portType, startLabel), physicalCount, cells)
}

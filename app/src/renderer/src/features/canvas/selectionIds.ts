/**
 * 画布全量重建会换掉全部 fabric 对象。重建前按 id 抓整组选中，
 * 重建后原样装回去；只恢复主对象会把多选降成单选，
 * 对齐/尺寸/间距命令用一次就掉选，无法连续操作。
 */
export function activeSelectionIds(objects: ReadonlyArray<unknown>): string[] {
  return objects
    .map((object) => {
      const dataId = (object as { dataId?: unknown } | null | undefined)?.dataId
      return dataId == null ? '' : String(dataId)
    })
    .filter((id) => id !== '' && !id.startsWith('__'))
}

/** 重建后要恢复的选中集：完整多选优先，画布没有活动选中时退回模型里的单个主选中。 */
export function selectionIdsToRestore(
  activeIds: readonly string[],
  primaryId: string | null | undefined
): string[] {
  const ids = [...new Set(activeIds.filter((id) => id !== '' && !id.startsWith('__')))]
  const primary = primaryId && !primaryId.startsWith('__') ? primaryId : null
  // 模型主选中若已经切到画布选中之外（粘贴后选中的是新副本、图层面板点选等），
  // 说明这次是程序化选中：以模型为准，否则重建会把选中退回旧对象，
  // 随后改字体/属性就落到了旧对象上。
  if (primary && !ids.includes(primary)) return [primary]
  if (ids.length) return ids
  return primary ? [primary] : []
}

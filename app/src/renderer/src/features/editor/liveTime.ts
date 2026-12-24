import type { DataSource } from '../../../../shared/domain/datasource'
import type { LabelObject } from '../../../../shared/domain/objects'

function sourceIsLiveTime(source: DataSource | undefined): boolean {
  return source?.kind === 'time'
}

/** 对象（含子数据源/组合子对象）的文本是否依赖当前时间；移动后需要按当前时间重绘。 */
export function usesLiveTimeSource(object: LabelObject): boolean {
  if (object.type === 'group') {
    return (object.children ?? []).some((child) => usesLiveTimeSource(child as LabelObject))
  }
  const source = (object as { source?: DataSource }).source
  const subSources = (object as { subSources?: DataSource[] }).subSources ?? []
  return sourceIsLiveTime(source) || subSources.some(sourceIsLiveTime)
}

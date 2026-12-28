import type { LabelDoc, LabelObject } from '../../../../shared/domain'
import type { SerialSource } from '../../../../shared/domain/datasource'
import { MSDX_FORMAT } from '../../io/msdx'

function serials(doc: LabelDoc): Map<string, SerialSource> {
  const result = new Map<string, SerialSource>()
  function visit(objects: LabelObject[]) {
    for (const item of objects) {
      if (item.type === 'group') visit(item.children)
      if (!('source' in item)) continue
      const sources = [item.source, ...('subSources' in item ? item.subSources ?? [] : [])]
      sources.forEach((source, index) => {
        if (source?.kind === 'serial') result.set(JSON.stringify([item.id, index]), source)
      })
    }
  }
  visit(doc.objects)
  return result
}

/** Only merge counters that actually advanced. Never persist the in-memory design or local printer. */
export function serialWriteback(before: LabelDoc, after: LabelDoc) {
  const original = serials(before)
  const changes = [...serials(after)].filter(([key, next]) => {
    const prior = original.get(key)
    return prior && (prior.current !== next.current || prior.digits !== next.digits)
  })
  if (!changes.length) return undefined

  return (raw: string): string | undefined => {
    const file = JSON.parse(raw)
    const saved = serials(file.format === MSDX_FORMAT ? file.doc : file)
    for (const [key, next] of changes) {
      const prior = original.get(key)!
      const dest = saved.get(key)
      if (!dest || (dest.current ?? dest.start) !== prior.current || dest.step !== prior.step ||
          dest.start !== prior.start || dest.prefix !== prior.prefix) return undefined
      dest.current = next.current
      if (prior.digits !== next.digits) dest.digits = next.digits
    }
    return JSON.stringify(file)
  }
}

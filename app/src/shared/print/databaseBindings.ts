import type { Dataset } from '../domain/datasource'
import type { LabelObject } from '../domain/objects'

/** Check actual plan records, including secondary sources and multi-record offsets. */
export function missingPrintBinding(
  objects: readonly LabelObject[], datasets: Record<string, Dataset>, active: string | undefined,
  records: readonly { recordIndex: number }[]
) {
  const checked = new Set<string>()
  for (const obj of objects) {
    if (!('source' in obj) || !obj.source) continue
    for (const source of [obj.source, ...(obj.subSources ?? [])]) {
      const serial = source.kind === 'serial' && source.initialValueSource === 'database'
      if (source.kind !== 'database' && !serial) continue
      const dataset = source.kind === 'serial' ? active ?? '' : source.dataset
      const field = source.kind === 'serial' ? source.initialValueField ?? '' : source.field
      const offset = source.kind === 'serial' ? 0 : source.recordOffset ?? 0
      const required = serial || obj.type === 'barcode' || obj.type === 'rfid'
      const key = JSON.stringify([dataset, field, offset, required])
      if (checked.has(key)) continue
      checked.add(key)
      const ds = Object.hasOwn(datasets, dataset) ? datasets[dataset] : undefined
      const col = ds?.columns.indexOf(field) ?? -1
      for (const { recordIndex } of records) {
        const row = recordIndex + offset
        const value = ds?.rows[row]?.[col]
        if (col < 0 || value == null || (required && !value.trim()) ||
            (serial && !/^[-+]?\d{1,64}$/.test(value.trim()))) {
          return { dataset: dataset || '—', field: field || '—', row: row + 1 }
        }
      }
    }
  }
}

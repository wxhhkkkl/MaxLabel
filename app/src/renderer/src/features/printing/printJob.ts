import type { DataCtx, DataSource, LabelDoc, LabelObject, PrinterConfig } from '../../types'
import type { SerialAdvanceCounts } from '../../../../shared/domain/datasource'
import { advanceSerial, resolveObjectText } from '../../types'
import { printerNameOf } from '../../../../shared/print/engine'
import { compilePrintTemplate, type ResolvedPrintScene } from '../../../../shared/print/scene'

export interface DatasetView {
  name?: string
  columns: string[]
  rows: string[][]
  recordsPerLabel: number
}

export function activeDatasetView(doc: LabelDoc, preferredName?: string): DatasetView {
  const name = preferredName && doc.datasets?.[preferredName] ? preferredName : Object.keys(doc.datasets ?? {})[0]
  const dataset = name ? doc.datasets?.[name] : undefined
  return {
    name,
    columns: dataset?.columns ?? [],
    rows: dataset?.rows ?? [],
    recordsPerLabel: Math.max(1, Math.floor(Number(dataset?.recordsPerLabel ?? 1) || 1))
  }
}

export function createPrintContext(input: {
  doc: LabelDoc
  printer: PrinterConfig
  count: number
  copies: number
  recordIndex?: number
  labelIndex?: number
  keyboardValues?: Record<string, string>
  scaleValues?: Record<string, string[]>
  datasetName?: string
  allowScript?: boolean
  sharedVars?: Record<string, string>
  scriptVars?: DataCtx['scriptVars']
  now?: number
}): DataCtx {
  const dataset = activeDatasetView(input.doc, input.datasetName)
  const recordIndex = input.recordIndex ?? 0
  return {
    labelIndex: input.labelIndex ?? 1,
    recordIndex,
    copy: input.copies,
    count: input.count,
    totalLabels: input.count * input.copies,
    title: input.doc.name,
    printerName: printerNameOf(input.printer),
    datasets: input.doc.datasets ?? {},
    sharedVars: { ...(input.sharedVars ?? {}) },
    scriptVars: { ...input.scriptVars },
    keyboardValues: input.keyboardValues ?? {},
    ...(input.scaleValues ? { scaleValues: input.scaleValues } : {}),
    allowScript: input.allowScript === true,
    globalScript: input.doc.globalScript,
    now: Number.isFinite(input.now) ? Number(input.now) : Date.now(),
    recordRow: dataset.rows[recordIndex],
    activeDataset: dataset.name
  }
}

export function snapshotPrintData(doc: LabelDoc, base: DataCtx, count: number, recordIndices?: number[]): string[] {
  const stride = Math.max(1, Math.floor(Number((base.activeDataset ? base.datasets[base.activeDataset]?.recordsPerLabel : undefined) ?? 1) || 1))
  return Array.from({ length: count }, (_, index) => {
    const context: DataCtx = { ...base, labelIndex: index + 1, logicalLabelIndex: index, recordIndex: recordIndices?.[index] ?? (base.recordIndex ?? 0) + index * stride, sharedVars: {}, labelSharedVars: undefined }
    return doc.objects.map((object) => {
      if (object.type === 'barcode' && object.symbology === 'hanxin' && object.barcodeOptions?.hanxinKeyId) return '[加密汉信码]'
      if (object.type === 'text' || object.type === 'barcode' || object.type === 'rfid') return resolveObjectText(object, context)
      return ''
    }).join(' | ')
  })
}

/** Snapshot values already resolved for the actual print batch. */
export function snapshotResolvedScene(scene: ResolvedPrintScene): string[] {
  const values = new Map<number, string[]>()
  for (const primitive of scene.primitives) {
    if (primitive.kind !== 'text' && primitive.kind !== 'barcode' && primitive.kind !== 'rfid') continue
    const row = values.get(primitive.labelIndex) ?? []
    row.push(primitive.value)
    values.set(primitive.labelIndex, row)
  }
  return [...values.entries()]
    .sort(([a], [b]) => a - b)
    .map(([, row]) => row.join(' | '))
}

function advanceObject(object: LabelObject, printed: Set<string>, count: number | SerialAdvanceCounts, ctx: Pick<DataCtx, 'activeDataset' | 'datasets'>): LabelObject {
  if (object.type === 'group') return { ...object, children: object.children.map((child) => advanceObject(child, printed, count, ctx)) }
  if (!printed.has(object.id)) return object
  if (object.type === 'text' || object.type === 'barcode' || object.type === 'rfid') {
    return {
      ...object,
      source: advanceSerial(object.source, count, ctx),
      ...(object.subSources ? { subSources: object.subSources.map((source: DataSource) => advanceSerial(source, count, ctx)) } : {})
    }
  }
  if (object.type === 'image' && object.source) return {
    ...object, source: advanceSerial(object.source, count, ctx),
    ...(object.subSources ? { subSources: object.subSources.map(s => advanceSerial(s, count, ctx)) } : {})
  }
  return object
}

/** 正式打印成功后，把每个键盘输入的「文字内容提示」更新为本次最后打印的值（预览与下次占位保持上次值）。 */
export function persistPrintedKeyboardHints(doc: LabelDoc, values: Record<string, string>): LabelDoc {
  const updateSource = (source: DataSource | undefined): DataSource | undefined =>
    source?.kind === 'keyboard' && values[source.label] !== undefined
      ? { ...source, placeholder: values[source.label] }
      : source
  const updateObject = (object: LabelObject): LabelObject => {
    if (object.type === 'group') {
      let changed = false
      const children = object.children.map((child) => {
        const next = updateObject(child)
        if (next !== child) changed = true
        return next
      })
      return changed ? { ...object, children } : object
    }
    if (!('source' in object) || !object.source) return object
    const source = updateSource(object.source) ?? object.source
    const subSources = 'subSources' in object && object.subSources
      ? object.subSources.map((item) => updateSource(item) ?? item)
      : undefined
    if (source === object.source && subSources === (object as { subSources?: DataSource[] }).subSources) return object
    return { ...object, source, ...(subSources ? { subSources } : {}) } as LabelObject
  }
  const objects = doc.objects.map(updateObject)
  return objects.some((object, index) => object !== doc.objects[index]) ? { ...doc, objects } : doc
}

export function advanceDocumentSerials(doc: LabelDoc, count: number | SerialAdvanceCounts, datasetName?: string, keyboardValues?: Record<string, string>, includeSuppressed = false): LabelDoc {
  const printed = new Set(compilePrintTemplate(doc, { includeSuppressed }).map(item => item.id))
  const ctx = { activeDataset: activeDatasetView(doc, datasetName).name, datasets: doc.datasets ?? {}, ...(keyboardValues ? { keyboardValues } : {}) }
  return { ...doc, objects: doc.objects.map((object) => advanceObject(object, printed, count, ctx)) }
}

/** Keep committed print progress when restoring an older design snapshot. */
export function serialProgressRebaser(committed: LabelDoc): (snapshot: LabelDoc) => LabelDoc {
  const objects = new Map<string, LabelObject>()
  const collect = (items: LabelObject[]): void => {
    for (const object of items) {
      objects.set(object.id, object)
      if (object.type === 'group') collect(object.children)
    }
  }
  collect(committed.objects)
  const source = (before: DataSource, after?: DataSource): DataSource => before.kind === 'serial' && after?.kind === 'serial'
    ? { ...before, current: after.current } : before
  const restore = (object: LabelObject): LabelObject => {
    if (object.type === 'group') return { ...object, children: object.children.map(restore) }
    const latest = objects.get(object.id)
    if (!latest || !('source' in latest)) return object
    if (object.type === 'text' || object.type === 'barcode' || object.type === 'rfid') {
      return { ...object, source: source(object.source, latest.source),
        ...(object.subSources ? { subSources: object.subSources.map((item, index) => source(item, 'subSources' in latest ? latest.subSources?.[index] : undefined)) } : {}) }
    }
    if (object.type === 'image' && object.source) return {
      ...object, source: source(object.source, latest.source),
      ...(object.subSources ? { subSources: object.subSources.map((s, i) => source(s, 'subSources' in latest ? latest.subSources?.[i] : undefined)) } : {})
    }
    return object
  }
  return (snapshot) => ({ ...snapshot, objects: snapshot.objects.map(restore) })
}

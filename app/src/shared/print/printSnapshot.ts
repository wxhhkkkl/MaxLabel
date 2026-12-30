import type { DataCtx } from '../domain/datasource'
import type { LabelDoc } from '../domain/document'
import { redactDocumentSecrets } from '../domain/document'
import type { LabelObject } from '../domain/objects'
import type { PaperGeometry, PaperShape } from '../domain/paper'
import type { PrintPlanPage } from './plan'
import type { ResolvedPrintScene } from './scene'

/**
 * 打印快照格式 v1：最终模板与解析后的实际输出数据分开保存。
 * 不包含渲染图片；网页端按模板 + 冻结数据重建输出场景。
 */
export const PRINT_SNAPSHOT_VERSION = 1

export interface PrintSnapshotRect {
  x: number
  y: number
  widthMm: number
  heightMm: number
}

export interface PrintSnapshotPrimitive {
  objectId: string
  kind: string
  value?: string
  sourceValue?: string
  clipCell?: PrintSnapshotRect
}

export interface PrintSnapshotContext {
  labelIndex?: number
  logicalLabelIndex?: number
  recordIndex?: number
  recordLabelIndex?: number
  copy?: number
  count?: number
  totalLabels?: number
  title?: string
  printerName?: string
  activeDataset?: string
  columns?: string[]
  recordRow?: string[]
  keyboardValues?: Record<string, string>
  sharedVars?: Record<string, string>
  scriptVars?: Record<string, unknown>
  labelSharedVars?: Record<string, string>
  now?: number
}

export interface PrintSnapshotLabel {
  labelIndex: number
  logicalIndex?: number
  recordIndex?: number
  recordLabelIndex?: number
  copy?: number
  cell: PrintSnapshotRect
  primitives: PrintSnapshotPrimitive[]
  context?: PrintSnapshotContext
}

export interface PrintSnapshotPage {
  pageIndex: number
  widthMm: number
  heightMm: number
  labelShape?: PaperShape
  paperGeometry?: PaperGeometry
  colorIndexTable?: string[]
  warnings?: string[]
  labels: PrintSnapshotLabel[]
}

export interface PrintSnapshotTemplatePayload {
  version: typeof PRINT_SNAPSHOT_VERSION
  /** 脱敏后的最终模板。仅保存已解析的打印内容，不上传原始数据行。 */
  doc: LabelDoc
  /** 实际打印使用的编译后对象（已展开组合、应用方向/裁剪；web 端据此定位）。 */
  renderObjects: LabelObject[]
  /** 图片资源快照：键为 obj:<对象id> 或 obj:<对象id>:<labelIndex>，值为 data URL。 */
  assets?: Record<string, string>
}

export interface PrintSnapshotDataPayload {
  version: typeof PRINT_SNAPSHOT_VERSION
  pages: PrintSnapshotPage[]
}

export interface PrintSnapshotPackage {
  version: typeof PRINT_SNAPSHOT_VERSION
  template: PrintSnapshotTemplatePayload
  data: PrintSnapshotDataPayload
  /** 仅本机用于解析模板相对图片路径，上传前由主进程移除。 */
  sourcePath?: string
}

export type PrintSnapshotStatus = 'completed' | 'submitted' | 'partial' | 'failed' | 'canceled' | 'unknown'

export interface PrintSnapshotReport {
  time: string
  title: string
  mode: string
  count: number
  copies: number
  physicalCount?: number
  status: PrintSnapshotStatus
  sentCount?: number
  printer: string
  labelHeightMm?: number
  snapshot: PrintSnapshotPackage
}

// Apply the same privacy rules to old offline queue items before their first retry.
export function stripSnapshotInputs(template: PrintSnapshotTemplatePayload, data: PrintSnapshotDataPayload) {
  delete template.doc.connections
  delete template.doc.globalScript
  const printed = new Set<string>()
  for (const page of data.pages) for (const label of page.labels) {
    for (const primitive of label.primitives) printed.add(primitive.objectId)
    const ctx = label.context
    if (!ctx) continue
    delete ctx.columns
    delete ctx.recordRow
    delete ctx.keyboardValues
    delete ctx.sharedVars
    delete ctx.scriptVars
    delete ctx.labelSharedVars
  }
  function clean(objects: LabelObject[]): LabelObject[] {
    return objects.filter(object => {
      if (object.type === 'group') {
        object.children = clean(object.children)
        return object.children.length > 0
      }
      if (!printed.has(object.id)) return false
      if ('source' in object) for (const source of [object.source, ...(object.subSources ?? [])]) {
        if (source?.kind === 'keyboard') delete source.placeholder
        if (source?.kind === 'database') delete source.sampleValue
      }
      return true
    })
  }
  template.doc.objects = clean(template.doc.objects)
  template.renderObjects = clean(template.renderObjects)
}

export function snapshotTemplateDoc(doc: LabelDoc): LabelDoc {
  // Drop rows and thumbnails before cloning, including for very large source tables.
  const { thumb: _thumb, datasets, ...base } = redactDocumentSecrets(doc)
  const compact = datasets && Object.fromEntries(Object.entries(datasets).map(([name, dataset]) => {
    const { sourcePath: _path, ...metadata } = dataset
    return [name, { ...metadata, rows: [] }]
  }))
  const cloned = JSON.parse(JSON.stringify({ ...base, datasets: compact })) as LabelDoc
  delete cloned.connections
  delete cloned.globalScript
  return cloned
}

export function compactSnapshotContext(ctx: DataCtx): PrintSnapshotContext {
  const source = ctx as DataCtx & {
    logicalLabelIndex?: number
    recordLabelIndex?: number
    labelSharedVars?: Record<string, string>
  }
  return {
    labelIndex: ctx.labelIndex,
    ...(typeof source.logicalLabelIndex === 'number' ? { logicalLabelIndex: source.logicalLabelIndex } : {}),
    ...(typeof ctx.recordIndex === 'number' ? { recordIndex: ctx.recordIndex } : {}),
    ...(typeof source.recordLabelIndex === 'number' ? { recordLabelIndex: source.recordLabelIndex } : {}),
    ...(typeof ctx.copy === 'number' ? { copy: ctx.copy } : {}),
    ...(typeof ctx.count === 'number' ? { count: ctx.count } : {}),
    ...(typeof ctx.totalLabels === 'number' ? { totalLabels: ctx.totalLabels } : {}),
    ...(typeof ctx.title === 'string' ? { title: ctx.title } : {}),
    ...(typeof ctx.printerName === 'string' ? { printerName: ctx.printerName } : {}),
    ...(typeof ctx.activeDataset === 'string' ? { activeDataset: ctx.activeDataset } : {}),
    ...(typeof ctx.now === 'number' ? { now: ctx.now } : {})
  }
}

function rectOf(cell: { x: number; y: number; widthMm: number; heightMm: number }): PrintSnapshotRect {
  return { x: cell.x, y: cell.y, widthMm: cell.widthMm, heightMm: cell.heightMm }
}

/**
 * 从实际解析并发送的页面场景冻结一页数据。
 * 只保存对象 id 与解析值（几何来自模板 renderObjects），避免每枚标签重复模板。
 */
export function buildPrintSnapshotPage(
  scene: ResolvedPrintScene,
  pageIndex: number,
  compiledById: ReadonlyMap<string, LabelObject>,
  planPage?: PrintPlanPage
): PrintSnapshotPage {
  const planCells = new Map<number, PrintPlanPage['cells'][number]>()
  for (const cell of planPage?.cells ?? []) planCells.set(cell.labelIndex, cell)
  const labels = new Map<number, PrintSnapshotLabel>()
  for (const primitive of scene.primitives) {
    const planCell = planCells.get(primitive.labelIndex)
    let label = labels.get(primitive.labelIndex)
    if (!label) {
      const cell = planCell && scene.labelCells?.[planCell.slotIndex]
        ? rectOf(scene.labelCells[planCell.slotIndex])
        : (() => {
            const base = compiledById.get(primitive.object.id)
            const x = base ? primitive.object.x - base.x : 0
            const y = base ? primitive.object.y - base.y : 0
            const fallback = scene.labelCells?.[0]
            return {
              x,
              y,
              widthMm: fallback?.widthMm ?? scene.widthMm,
              heightMm: fallback?.heightMm ?? scene.heightMm
            }
          })()
      const ctx = primitive.context
      const source = ctx as typeof ctx & { logicalLabelIndex?: number; recordLabelIndex?: number }
      label = {
        labelIndex: primitive.labelIndex,
        ...(planCell ? { logicalIndex: planCell.logicalIndex } : {}),
        ...(typeof ctx.recordIndex === 'number' ? { recordIndex: ctx.recordIndex } : {}),
        ...(typeof source.recordLabelIndex === 'number' ? { recordLabelIndex: source.recordLabelIndex } : {}),
        ...(typeof ctx.copy === 'number' ? { copy: ctx.copy } : {}),
        cell,
        primitives: [],
        context: compactSnapshotContext(ctx)
      }
      labels.set(primitive.labelIndex, label)
    }
    const entry: PrintSnapshotPrimitive = {
      objectId: primitive.object.id,
      kind: primitive.kind,
      ...('value' in primitive && typeof primitive.value === 'string' ? { value: primitive.value } : {}),
      ...('sourceValue' in primitive && typeof primitive.sourceValue === 'string' ? { sourceValue: primitive.sourceValue } : {}),
      ...('clipCell' in primitive && primitive.clipCell ? { clipCell: rectOf(primitive.clipCell) } : {})
    }
    label.primitives.push(entry)
  }
  // 多联版式里没有对象的空白标签槽位也要保留，网页才能还原整页版面。
  for (const cell of planPage?.cells ?? []) {
    if (labels.has(cell.labelIndex)) continue
    const rect = scene.labelCells?.[cell.slotIndex]
    labels.set(cell.labelIndex, {
      labelIndex: cell.labelIndex,
      logicalIndex: cell.logicalIndex,
      recordIndex: cell.recordIndex,
      ...(typeof cell.recordLabelIndex === 'number' ? { recordLabelIndex: cell.recordLabelIndex } : {}),
      copy: cell.copies,
      cell: rect ? rectOf(rect) : { x: 0, y: 0, widthMm: scene.widthMm, heightMm: scene.heightMm },
      primitives: []
    })
  }
  return {
    pageIndex,
    widthMm: scene.widthMm,
    heightMm: scene.heightMm,
    ...(scene.labelShape ? { labelShape: scene.labelShape } : {}),
    ...(scene.paperGeometry ? { paperGeometry: scene.paperGeometry } : {}),
    ...(scene.colorIndexTable ? { colorIndexTable: [...scene.colorIndexTable] } : {}),
    ...(scene.warnings?.length ? { warnings: [...scene.warnings] } : {}),
    labels: [...labels.values()].sort((a, b) => a.labelIndex - b.labelIndex)
  }
}

// A print history entry can be synced to the server. Encrypted symbols are
// replayed from the frozen payload, never from their original input fields.
function redactHanxinSources(objects: LabelObject[]): boolean {
  let encrypted = false
  for (const object of objects) {
    if (object.type === 'group') {
      if (redactHanxinSources(object.children)) encrypted = true
    } else if (object.type === 'barcode' && object.symbology === 'hanxin' && object.barcodeOptions?.hanxinKeyId) {
      encrypted = true
      object.source = { kind: 'constant', value: '' }
      delete object.subSources
      delete object.barcodeOptions.hanxinKeyId
    }
  }
  return encrypted
}

export function createPrintSnapshotPackage(input: {
  doc: LabelDoc
  renderObjects: LabelObject[]
  pages: PrintSnapshotPage[]
  sourcePath?: string
  assets?: Record<string, string>
}): PrintSnapshotPackage {
  const doc = snapshotTemplateDoc(input.doc)
  const renderObjects = JSON.parse(JSON.stringify(input.renderObjects)) as LabelObject[]
  const encrypted = redactHanxinSources(doc.objects)
  const encryptedRender = redactHanxinSources(renderObjects)
  let pages = input.pages
  if (encrypted || encryptedRender) {
    delete doc.globalScript
    pages = pages.map(page => ({ ...page, labels: page.labels.map(label => ({ ...label, context: undefined })) }))
  }
  return {
    version: PRINT_SNAPSHOT_VERSION,
    template: {
      version: PRINT_SNAPSHOT_VERSION,
      doc,
      renderObjects,
      ...(input.assets && Object.keys(input.assets).length ? { assets: input.assets } : {})
    },
    data: { version: PRINT_SNAPSHOT_VERSION, pages },
    ...(input.sourcePath ? { sourcePath: input.sourcePath } : {})
  }
}

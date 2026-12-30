import type { DataCtx } from '../domain/datasource'
import type { LabelDoc } from '../domain/document'
import type { PaperGeometry, PaperShape } from '../domain/paper'
import type { BarcodeObj, EllipseObj, ImageObj, LineObj, RectObj, RfidObj, TableObj, TextObj } from '../domain/objects'
import type { MonoBitmap } from '../domain/units'
import { directoryImageAt, flattenObjects, isSingleLineText, singleLineTextValue, verticalText } from '../domain/objects'
import { orderedVisibleObjects } from '../domain/layers'
import { resolveObjectText, runGlobalScriptHook } from '../domain/datasource'
import { eanCheckDigit, normalizeBarcodeValue, splitEanAddon, upceCheckDigit } from '../domain/barcodeCharset'
import { PRINT_BORDER_ID, cellContext, effectivePageOrientation, LABEL_EDGE_TOLERANCE_MM, orientedLabelSize, pageCells, pageSizeMm, type PageLayout } from './layout'
import type { PrintPlanPage } from './plan'
import type { PrintPlan } from './plan'

type Primitive =
  | { kind: 'text'; object: TextObj; value: string; bitmap?: MonoBitmap }
  | { kind: 'barcode'; object: BarcodeObj; value: string; bitmap?: MonoBitmap; humanTextBitmap?: MonoBitmap }
  | { kind: 'rfid'; object: RfidObj; value: string }
  | { kind: 'rect'; object: RectObj; bitmap?: MonoBitmap }
  | { kind: 'line'; object: LineObj; bitmap?: MonoBitmap }
  | { kind: 'ellipse'; object: EllipseObj; bitmap?: MonoBitmap }
  | { kind: 'table'; object: TableObj; bitmap?: MonoBitmap }
  | { kind: 'image'; object: ImageObj; sourceValue?: string; bitmap?: MonoBitmap }

type LabelCell = { x: number; y: number; widthMm: number; heightMm: number }

export type ResolvedPrintPrimitive = Primitive & { labelIndex: number; context: DataCtx; clipCell?: Readonly<LabelCell>; overlayNative?: boolean; rotatedPlacement?: boolean }

export interface PrintScriptState {
  sharedVars: Record<string, string>
  scriptVars?: DataCtx['scriptVars']
  lastLabel?: DataCtx
}

interface SceneResolveOptions {
  includeSuppressed?: boolean
  imageDirectories?: ReadonlyMap<string, readonly string[]>
  compiled?: readonly PrintableObject[]
  scriptState?: PrintScriptState
  finishScript?: boolean
}

/**
 * 与 UI、Fabric、打印机语言无关的打印场景。
 * 数据源、组合展开、可见性和 suppressPrint 只在生成场景时计算一次。
 */
export interface ResolvedPrintScene {
  readonly widthMm: number
  readonly heightMm: number
  readonly labelIndex: number
  readonly copy: number
  readonly primitives: ReadonlyArray<ResolvedPrintPrimitive>
  readonly labelShape?: PaperShape
  readonly paperGeometry?: Readonly<PaperGeometry>
  readonly labelCells?: ReadonlyArray<{ x: number; y: number; widthMm: number; heightMm: number }>
  readonly colorIndexTable?: ReadonlyArray<string>
  /** Optional complete-page bitmap used when native commands cannot preserve the scene faithfully. */
  readonly pageBitmap?: MonoBitmap
  /** 场景生成时被跳过的内容（例如多联版式里放到标签格之外的对象），供打印状态提示。 */
  readonly warnings?: ReadonlyArray<string>
}

/** 一个物理页的不可变解析结果。位图和协议适配器都应消费它。 */
export interface ResolvedPrintJobPage {
  readonly page: PrintPlanPage
  readonly scene: ResolvedPrintScene
}

/** 打印应用服务使用的解析作业。解析后的数据不再回到 LabelDoc 重新求值。 */
export interface ResolvedPrintJob {
  readonly plan: PrintPlan
  readonly pages: ReadonlyArray<ResolvedPrintJobPage>
  readonly totalPhysicalLabelCount: number
}

type ScenePrimitiveObject = ResolvedPrintPrimitive['object']

interface Bounds {
  left: number
  top: number
  right: number
  bottom: number
}

/**
 * Native printer languages cannot clip arbitrary primitives to a label cell.
 * 原版 therefore omits a command object unless its complete rotated
 * bounds fit inside one label. The preview keeps the original scene and clips
 * the raster canvas, so both paths still originate from the same scene.
 */
function primitiveBounds(object: ScenePrimitiveObject): Bounds {
  // Text and barcodes use x/y as the printer command anchor. Their native
  // rotation happens inside that anchor, so rotating the editor frame around
  // its top-left corner would incorrectly reject valid 90°/270° commands.
  if (object.type === 'text' || object.type === 'barcode') {
    return { left: object.x, top: object.y, right: object.x + object.w, bottom: object.y + object.h }
  }
  const angle = (object.rotation || 0) * Math.PI / 180
  const sin = Math.sin(angle)
  const cos = Math.cos(angle)
  const points = object.type === 'line'
    ? [{ x: object.x, y: object.y }, { x: object.x + object.w, y: object.y + object.h }]
    : [
        { x: object.x, y: object.y },
        { x: object.x + object.w, y: object.y },
        { x: object.x + object.w, y: object.y + object.h },
        { x: object.x, y: object.y + object.h }
      ].map((point) => {
        const dx = point.x - object.x
        const dy = point.y - object.y
        return { x: object.x + dx * cos - dy * sin, y: object.y + dx * sin + dy * cos }
      })
  return {
    left: Math.min(...points.map((point) => point.x)),
    top: Math.min(...points.map((point) => point.y)),
    right: Math.max(...points.map((point) => point.x)),
    bottom: Math.max(...points.map((point) => point.y))
  }
}

export function isPrimitiveFullyWithinLabel(scene: ResolvedPrintScene, primitive: ResolvedPrintPrimitive): boolean {
  if (primitive.clipCell) return false
  const cells = scene.labelCells?.length
    ? scene.labelCells
    : [{ x: 0, y: 0, widthMm: scene.widthMm, heightMm: scene.heightMm }]
  const bounds = primitiveBounds(primitive.object)
  const epsilon = 1e-6
  return cells.some((cell) =>
    bounds.left >= cell.x - epsilon &&
    bounds.top >= cell.y - epsilon &&
    bounds.right <= cell.x + cell.widthMm + epsilon &&
    bounds.bottom <= cell.y + cell.heightMm + epsilon
  )
}

/** Apply the command-output boundary rule without re-evaluating the template. */
export function filterNativeOutputScene(scene: ResolvedPrintScene): ResolvedPrintScene {
  const primitives = scene.primitives.filter((primitive) =>
    primitive.overlayNative || ('bitmap' in primitive && primitive.bitmap) || isPrimitiveFullyWithinLabel(scene, primitive)
  )
  if (primitives.length === scene.primitives.length) return scene
  return immutableScene(
    scene.widthMm,
    scene.heightMm,
    scene.labelIndex,
    scene.copy,
    [...primitives],
    scene.pageBitmap,
    scene.labelShape,
    scene.labelCells,
    scene.colorIndexTable,
    scene.paperGeometry,
    scene.warnings
  )
}

/** Keep the part of a visible object that overlaps its own label. */
function cellClip(object: ScenePrimitiveObject, cell: LabelCell): Readonly<LabelCell> | null | undefined {
  const { left, right, top, bottom } = primitiveBounds(object)
  const cellRight = cell.x + cell.widthMm
  const cellBottom = cell.y + cell.heightMm
  const tolerance = LABEL_EDGE_TOLERANCE_MM
  if (right < cell.x - tolerance || bottom < cell.y - tolerance || left > cellRight + tolerance || top > cellBottom + tolerance) return null
  if (left < cell.x || top < cell.y || right > cellRight || bottom > cellBottom) return Object.freeze(cell)
  return undefined
}

function warningValue(primitive: ResolvedPrintPrimitive) {
  if (primitive.kind === 'barcode' && primitive.object.symbology === 'hanxin' && primitive.object.barcodeOptions?.hanxinKeyId) return ''
  return 'value' in primitive ? primitive.value : ''
}

function skippedOutOfCellWarnings(skipped: Map<string, { kind: string; value: string }>): ReadonlyArray<string> | undefined {
  if (skipped.size === 0) return undefined
  const labels = [...skipped.values()].slice(0, 3).map(({ kind, value }) => {
    const label = value.trim()
    const short = label.length > 16 ? label.slice(0, 16) + '…' : label
    return short ? `${kind}「${short}」` : kind
  })
  const more = skipped.size > 3 ? ` 等 ${skipped.size} 个` : ''
  return [`多联版式中有对象不在标签范围内，已跳过：${labels.join('、')}${more}`]
}

function snapshotContext(ctx: DataCtx): DataCtx {
  // Resolved primitives must not retain the full source datasets.  A print job
  // may contain thousands of cells; copying every row into every cell's
  // immutable snapshot turns a normal batch into O(cells × dataset rows)
  // memory use.  Adapters only need the current row and the active dataset's
  // column names for variable-driven color changes. Resource bitmaps are
  // already attached to each primitive; retaining the complete image map in
  // every context would recreate a cells×resources memory cost.
  const activeName = ctx.activeDataset
  const activeDataset = activeName ? ctx.datasets[activeName] : undefined
  const datasets = activeName && activeDataset
    ? {
        [activeName]: Object.freeze({
          name: activeDataset.name,
          columns: Object.freeze([...activeDataset.columns]),
          rows: Object.freeze([] as string[][])
        })
      }
    : {}
  return Object.freeze({
    ...ctx,
    datasets: Object.freeze(datasets),
    sharedVars: Object.freeze({ ...ctx.sharedVars }),
    labelSharedVars: ctx.labelSharedVars ? Object.freeze({ ...ctx.labelSharedVars }) : undefined,
    scriptVars: Object.freeze({ ...ctx.scriptVars }),
    keyboardValues: Object.freeze({ ...ctx.keyboardValues }),
    recordRow: ctx.recordRow ? Object.freeze([...ctx.recordRow]) : undefined
  }) as unknown as DataCtx
}

function immutableScene(widthMm: number, heightMm: number, labelIndex: number, copy: number, primitives: ResolvedPrintPrimitive[], pageBitmap?: MonoBitmap, labelShape?: PaperShape, labelCells?: ReadonlyArray<{ x: number; y: number; widthMm: number; heightMm: number }>, colorIndexTable?: ReadonlyArray<string>, paperGeometry?: PaperGeometry, warnings?: ReadonlyArray<string>): ResolvedPrintScene {
  const contextSnapshots = new Map<DataCtx, DataCtx>()
  const contextOf = (context: DataCtx): DataCtx => {
    const previous = contextSnapshots.get(context)
    if (previous) return previous
    const snapshot = snapshotContext(context)
    contextSnapshots.set(context, snapshot)
    return snapshot
  }
  const safePrimitives = primitives.map((primitive) => Object.freeze({
    ...primitive,
    object: Object.freeze({ ...primitive.object }),
    context: contextOf(primitive.context)
  })) as ResolvedPrintPrimitive[]
  return Object.freeze({ ...(paperGeometry ? { paperGeometry: Object.freeze({ ...paperGeometry }) } : {}), widthMm, heightMm, labelIndex, copy, primitives: Object.freeze(safePrimitives), ...(labelShape ? { labelShape } : {}), ...(labelCells ? { labelCells: Object.freeze(labelCells.map((cell) => Object.freeze({ ...cell }))) } : {}), ...(colorIndexTable ? { colorIndexTable: Object.freeze([...colorIndexTable]) } : {}), ...(pageBitmap ? { pageBitmap: Object.freeze(pageBitmap) } : {}), ...(warnings?.length ? { warnings: Object.freeze([...warnings]) } : {}) })
}

function orientObject(object: Exclude<import('../domain/objects').LabelObject, import('../domain/objects').GroupObj>, doc: LabelDoc) {
  const orientation = effectivePageOrientation(doc)
  if (orientation === 0) return object
  const { widthMm, heightMm } = doc
  const x = object.x
  const y = object.y
  const w = object.w
  const h = object.h
  // 90/270 只把对象**框中心**转到物理坐标，框尺寸保持不变、由 rotation 负责转向。
  // 若同时交换 w/h 再叠加 rotation，渲染时会被再转一次（预览里的文字/矩形方向和位置全错）。
  if (orientation === 90) {
    const centerX = heightMm - (y + h / 2)
    const centerY = x + w / 2
    return { ...object, x: centerX - w / 2, y: centerY - h / 2, rotation: (object.rotation + orientation) % 360 }
  }
  if (orientation === 180) {
    return { ...object, x: widthMm - (x + w), y: heightMm - (y + h), rotation: (object.rotation + orientation) % 360 }
  }
  const centerX = y + h / 2
  const centerY = widthMm - (x + w / 2)
  return { ...object, x: centerX - w / 2, y: centerY - h / 2, rotation: (object.rotation + orientation) % 360 }
}

type PrintableObject = Exclude<import('../domain/objects').LabelObject, import('../domain/objects').GroupObj>

/** Compile document geometry once. Data values remain unresolved until a
 * record context is available, so one compiled template can serve every cell
 * and copy in a print plan. */
export function compilePrintTemplate(doc: LabelDoc, options: { includeSuppressed?: boolean } = {}): PrintableObject[] {
  // 019：隐藏图层上的对象不参与打印；顺序按「图层从底到顶」而不是数组原序
  // The synthetic border is already in physical coordinates. Preserve its
  // fractional dot centre and bypass editor rounding and orientation.
  const border = doc.objects.find(o => o.id === PRINT_BORDER_ID && (o.type === 'rect' || o.type === 'ellipse'))
  const compiled = flattenObjects(orderedVisibleObjects(doc), options)
    .filter((object): object is PrintableObject => object.type !== 'group')
    .filter(object => !border || object.id !== PRINT_BORDER_ID)
    .map((object) => orientObject(object, doc))
    .filter((object) => object.visible !== false && !(object.suppressPrint && !options.includeSuppressed))
  if (border && (border.type === 'rect' || border.type === 'ellipse')) compiled.push(border)
  return compiled
}

function resolveCompiledPrimitives(objects: readonly PrintableObject[], ctx: DataCtx, directories?: SceneResolveOptions['imageDirectories']): ResolvedPrintPrimitive[] {
  const primitives: ResolvedPrintPrimitive[] = []
  for (const object of objects) {
    if (object.type === 'text') {
      // 竖排：与画布同一份结果（逐字符换行）；单行类型先去掉换行符，含换行 → 原生指令无法还原时自动退回位图
      const rawTextValue = resolveObjectText(object, ctx)
      const textValue = isSingleLineText(object) ? singleLineTextValue(rawTextValue) : rawTextValue
      primitives.push({ kind: 'text', object, value: object.vertical ? verticalText(textValue) : textValue, bitmap: ctx.images?.[object.id], labelIndex: ctx.labelIndex, context: ctx })
    } else if (object.type === 'barcode') {
      // EAN/UPC 附加码：按 LabelShop 定长口径拆出主码数据与附加码。场景值写「主码(含校验位)+附加码」，
      // 位图/矢量路径会按选项再拆一次（结果不变）；原生指令用 nativeEanAddonValue 去掉主码校验位。
      const split = splitEanAddon(object.symbology, resolveObjectText(object, ctx), object.barcodeOptions?.eanAddon)
      const main = normalizeBarcodeValue(object.symbology, split.main, object.barcodeOptions)
      let value = main
      if (split.addon && /^\d+$/.test(main)) {
        const dataChars = object.symbology === 'ean13' ? 12
          : object.symbology === 'ean8' ? 7
            : object.symbology === 'upca' ? 11
              : object.symbology === 'upce' ? 7
                : undefined
        let fullMain = main
        if (object.symbology === 'upce') {
          const data6 = main.length >= 7 ? main.slice(-6) : main.padStart(6, '0')
          fullMain = `0${data6}${upceCheckDigit('0', data6)}`
        } else if (dataChars !== undefined && main.length >= dataChars) {
          // 空格分隔时主码可能已经带了校验位；统一取前 dataChars 位重算。
          const data = main.slice(0, dataChars)
          fullMain = data + eanCheckDigit(data)
        }
        value = `${fullMain}${split.addon}`
      }
      primitives.push({ kind: 'barcode', object, value, bitmap: ctx.images?.[object.id], labelIndex: ctx.labelIndex, context: ctx })
    } else if (object.type === 'rfid') {
      primitives.push({ kind: 'rfid', object, value: resolveObjectText(object, ctx), labelIndex: ctx.labelIndex, context: ctx })
    } else if (object.type === 'image') {
      const sourceValue = object.imgType === 'directory'
        ? directories && directoryImageAt(directories.get(object.linkPath ?? '') ?? [], ctx.labelIndex)
        : object.source ? resolveObjectText({ ...object, source: object.source }, ctx) : undefined
      primitives.push({ kind: 'image', object, sourceValue, bitmap: ctx.images?.[object.id], labelIndex: ctx.labelIndex, context: ctx })
    } else {
      primitives.push({ kind: object.type, object, labelIndex: ctx.labelIndex, context: ctx } as ResolvedPrintPrimitive)
    }
  }
  return primitives
}

function paperGeometryOf(layout: LabelDoc['layout']): PaperGeometry {
  return {
    shape: layout?.shape,
    cornerRadiusMm: layout?.cornerRadiusMm,
    innerDiameterMm: layout?.innerDiameterMm,
    innerShape: layout?.innerShape,
    jointMode: layout?.jointMode,
    jointWidthMm: layout?.jointWidthMm,
    jointOrientation: layout?.jointOrientation
  }
}

export function resolvePrintScene(doc: LabelDoc, ctx: DataCtx, options: { includeSuppressed?: boolean } = {}): ResolvedPrintScene {
  const begin = runGlobalScriptHook(doc.globalScript, { ...ctx, labelSharedVars: undefined }, 'OnBeginLabel')
  const primitives = resolveCompiledPrimitives(compilePrintTemplate(doc, options), begin)
  const end = runGlobalScriptHook(doc.globalScript, begin, 'OnEndLabel')
  for (const primitive of primitives) primitive.context = end
  const size = orientedLabelSize(doc)
  return immutableScene(size.widthMm, size.heightMm, ctx.labelIndex, Math.max(1, ctx.copy), primitives, undefined, doc.layout?.shape, [{ x: 0, y: 0, widthMm: size.widthMm, heightMm: size.heightMm }], doc.colorIndexTable, paperGeometryOf(doc.layout))
}

/** 解析包含多枚标签的物理页面，所有输出后端共用相同偏移。 */
export function resolvePrintPageScene(
  doc: LabelDoc,
  ctx: DataCtx,
  layout?: PageLayout,
  imagesForLabel?: (labelIndex: number) => Record<string, MonoBitmap> | undefined,
  options: SceneResolveOptions = {}
): ResolvedPrintScene {
  const size = pageSizeMm(doc, layout)
  const primitives: ResolvedPrintPrimitive[] = []
  const compiled = compilePrintTemplate(doc, options)
  const cells = pageCells(doc, layout)
  const label = orientedLabelSize(doc)
  const skipped = new Map<string, { kind: string; value: string }>()
  let sharedVars = { ...ctx.sharedVars }
  let scriptVars = { ...ctx.scriptVars }
  for (const cell of cells) {
    let current = cellContext(ctx, cell.index)!
    current = { ...current, sharedVars: { ...sharedVars }, scriptVars: { ...scriptVars }, labelSharedVars: undefined }
    current = runGlobalScriptHook(doc.globalScript, current, 'OnBeginLabel')
    if (imagesForLabel) current.images = imagesForLabel(current.labelIndex)
    for (const primitive of resolveCompiledPrimitives(compiled, current, options.imageDirectories)) {
      const object = { ...primitive.object, x: primitive.object.x + cell.x, y: primitive.object.y + cell.y }
      const clipCell = cells.length > 1 && primitive.kind !== 'rfid'
        ? cellClip(object, { x: cell.x, y: cell.y, widthMm: label.widthMm, heightMm: label.heightMm }) : undefined
      if (clipCell === null) {
        skipped.set(primitive.object.id, { kind: primitive.kind === 'text' ? '文字' : primitive.kind === 'barcode' ? '条码' : '图形或图片', value: warningValue(primitive) })
        continue
      }
      primitives.push({ ...primitive, object, ...(clipCell ? { clipCell } : {}) } as ResolvedPrintPrimitive)
    }
    current = runGlobalScriptHook(doc.globalScript, current, 'OnEndLabel')
    sharedVars = { ...current.sharedVars }
    scriptVars = { ...current.scriptVars }
  }
  return immutableScene(size.widthMm, size.heightMm, ctx.labelIndex, Math.max(1, ctx.copy), primitives, undefined, doc.layout?.shape, cells.map((cell) => ({ ...cell, widthMm: label.widthMm, heightMm: label.heightMm })), doc.colorIndexTable, paperGeometryOf(doc.layout), skippedOutOfCellWarnings(skipped))
}

/** Resolve a page using an explicit print plan (including per-page copies). */
export function resolvePrintPlanPageScene(
  doc: LabelDoc,
  ctx: DataCtx,
  layout: PageLayout | undefined,
  page: PrintPlanPage,
  imagesForLabel?: (labelIndex: number) => Record<string, MonoBitmap> | undefined,
  options: SceneResolveOptions = {}
): ResolvedPrintScene {
  const size = pageSizeMm(doc, layout)
  const positions = pageCells(doc, layout)
  const label = orientedLabelSize(doc)
  const primitives: ResolvedPrintPrimitive[] = []
  const skipped = new Map<string, { kind: string; value: string }>()
  const compiled = options.compiled ?? compilePrintTemplate(doc, options)
  const scriptState: PrintScriptState = options.scriptState ?? { sharedVars: { ...ctx.sharedVars }, scriptVars: { ...ctx.scriptVars } }
  // 防御：两个 cell 都指到同一个槽位时（历史/异常计划），把后来的挪到本页空槽位，
  // 否则同一位置会画两遍、另一枚标签空白。
  const usedSlots = new Set<number>()
  for (let index = 0; index < page.cells.length; index += 1) {
    const cell = page.cells[index]
    let slot = cell.slotIndex
    if (usedSlots.has(slot)) {
      const free = positions.findIndex((_, candidate) => !usedSlots.has(candidate))
      if (free < 0) break
      slot = free
    }
    usedSlots.add(slot)
    const position = positions[slot]
    if (!position) break
    const dataset = ctx.activeDataset ? ctx.datasets[ctx.activeDataset] : undefined
    let current: DataCtx = {
      ...ctx,
      labelIndex: cell.labelIndex,
      logicalLabelIndex: cell.logicalIndex,
      recordIndex: cell.recordIndex,
      recordLabelIndex: cell.recordLabelIndex,
      copy: cell.copies,
      recordRow: dataset?.rows[cell.recordIndex],
      sharedVars: { ...scriptState.sharedVars },
      scriptVars: { ...scriptState.scriptVars },
      labelSharedVars: undefined,
      images: imagesForLabel?.(cell.labelIndex)
    }
    current = runGlobalScriptHook(doc.globalScript, current, 'OnBeginLabel')
    for (const primitive of resolveCompiledPrimitives(compiled, current, options.imageDirectories)) {
      const object = { ...primitive.object, x: primitive.object.x + position.x, y: primitive.object.y + position.y }
      const clipCell = positions.length > 1 && primitive.kind !== 'rfid'
        ? cellClip(object, { x: position.x, y: position.y, widthMm: label.widthMm, heightMm: label.heightMm }) : undefined
      if (clipCell === null) {
        skipped.set(primitive.object.id, { kind: primitive.kind === 'text' ? '文字' : primitive.kind === 'barcode' ? '条码' : '图形或图片', value: warningValue(primitive) })
        continue
      }
      primitives.push({ ...primitive, object, ...(clipCell ? { clipCell } : {}) } as ResolvedPrintPrimitive)
    }
    current = runGlobalScriptHook(doc.globalScript, current, 'OnEndLabel')
    scriptState.sharedVars = { ...current.sharedVars }
    scriptState.scriptVars = { ...current.scriptVars }
    scriptState.lastLabel = current
  }
  return immutableScene(size.widthMm, size.heightMm, page.cells[0]?.labelIndex ?? ctx.labelIndex, Math.max(1, page.copies), primitives, undefined, doc.layout?.shape, positions.map((cell) => ({ ...cell, widthMm: label.widthMm, heightMm: label.heightMm })), doc.colorIndexTable, paperGeometryOf(doc.layout), skippedOutOfCellWarnings(skipped))
}

/**
 * Resolve one print batch into immutable page scenes.
 * Callers may pass a slice of a larger plan; logicalLabelCount remains the
 * original job count so serial/date/script expressions keep the same context.
 */
export function resolvePrintJob(
  doc: LabelDoc,
  ctx: DataCtx,
  layout: PageLayout | undefined,
  plan: PrintPlan,
  options: SceneResolveOptions = {}
): ResolvedPrintJob {
  const safePlan = Object.freeze({
    ...plan,
    pages: Object.freeze(plan.pages.map((page) => Object.freeze({
      ...page,
      cells: Object.freeze(page.cells.map((cell) => Object.freeze({ ...cell })))
    }))),
    warnings: Object.freeze([...plan.warnings])
  }) as unknown as PrintPlan
  const scriptState: PrintScriptState = options.scriptState ?? { sharedVars: { ...ctx.sharedVars }, scriptVars: { ...ctx.scriptVars } }
  const compiled = options.compiled ?? compilePrintTemplate(doc, options)
  const pages = safePlan.pages.map((page) => Object.freeze({
    page,
    scene: resolvePrintPlanPageScene(doc, ctx, layout, page, undefined, { ...options, scriptState, compiled })
  }))
  // 原版 calls the closing lifecycle hook after the complete physical job.
  // Its return value is intentionally ignored, but the hook is still part of
  // the shared scene-resolution boundary so every output adapter observes the
  // same data lifecycle.
  if (options.finishScript !== false) {
    const endContext = scriptState.lastLabel ?? ctx
    const end = runGlobalScriptHook(doc.globalScript, { ...endContext, sharedVars: { ...scriptState.sharedVars }, scriptVars: { ...scriptState.scriptVars } }, 'OnEndPrint')
    scriptState.sharedVars = { ...end.sharedVars }
    scriptState.scriptVars = { ...end.scriptVars }
  }
  return Object.freeze({ plan: safePlan, pages: Object.freeze(pages), totalPhysicalLabelCount: safePlan.physicalLabelCount })
}

/**
 * Attach pre-rendered bitmaps without changing the resolved values or geometry.
 *
 * 图形/线条/椭圆/表格原来不在带 `bitmap` 字段的联合类型里，这里用 `'bitmap' in
 * primitive` 判断会把它们的对象位图丢掉，协议层只能回退成原生 `BOX` —— 图形库里的
 * 三角形/星形打印出来就是一个方框。现在所有非 RFID 图元都能携带自己的位图。
 */
export function attachSceneBitmaps(scene: ResolvedPrintScene, bitmaps: Map<string, MonoBitmap>): ResolvedPrintScene {
  return immutableScene(scene.widthMm, scene.heightMm, scene.labelIndex, scene.copy, scene.primitives.map((primitive) => {
    const existing = 'bitmap' in primitive ? (primitive as { bitmap?: MonoBitmap }).bitmap : undefined
    const bitmap = bitmaps.get(`${primitive.labelIndex}:${primitive.object.id}`) ?? existing
    return bitmap ? { ...primitive, bitmap } : primitive
  }) as ResolvedPrintPrimitive[], scene.pageBitmap, scene.labelShape, scene.labelCells, scene.colorIndexTable, scene.paperGeometry, scene.warnings)
}

/**
 * 条码人读文字位图：原生 BARCODE 只画柱体，文字按画布字体单独叠加，
 * 避免不同打印机固件字宽差异造成偏移/裁切。
 */
export interface SceneHumanTextBitmap {
  bitmap: MonoBitmap
}

export function attachSceneHumanTextBitmaps(
  scene: ResolvedPrintScene,
  entries: Map<string, SceneHumanTextBitmap>
): ResolvedPrintScene {
  if (entries.size === 0) return scene
  return immutableScene(scene.widthMm, scene.heightMm, scene.labelIndex, scene.copy, scene.primitives.map((primitive) => {
    if (primitive.kind !== 'barcode') return primitive
    const entry = entries.get(`${primitive.labelIndex}:${primitive.object.id}`)
    return entry ? { ...primitive, humanTextBitmap: entry.bitmap } : primitive
  }) as ResolvedPrintPrimitive[], scene.pageBitmap, scene.labelShape, scene.labelCells, scene.colorIndexTable, scene.paperGeometry, scene.warnings)
}

/** 对象框中心落在哪个标签单元；单标签时就是整张标签。 */
export function labelCellContaining(
  scene: ResolvedPrintScene,
  object: { x: number; y: number; w: number; h: number }
): { x: number; y: number; widthMm: number; heightMm: number } {
  const cells = scene.labelCells?.length
    ? scene.labelCells
    : [{ x: 0, y: 0, widthMm: scene.widthMm, heightMm: scene.heightMm }]
  const centerX = object.x + object.w / 2
  const centerY = object.y + object.h / 2
  return cells.find((cell) =>
    centerX >= cell.x - 0.01 && centerX <= cell.x + cell.widthMm + 0.01 &&
    centerY >= cell.y - 0.01 && centerY <= cell.y + cell.heightMm + 0.01
  ) ?? cells[0]
}

/** 二维码按 X 尺寸超出标签/单元可打印范围的统一提示（不悄悄缩小）。 */
export function qrOutsideLabelWarning(overflowMm: number, multiCell: boolean): string {
  return `二维码超出${multiCell ? '标签单元' : '标签'}可打印范围 ${overflowMm.toFixed(2)} mm，打印时会被裁切；请调小 X 尺寸或移动对象`
}

export function attachScenePageBitmap(scene: ResolvedPrintScene, pageBitmap: MonoBitmap): ResolvedPrintScene {
  return immutableScene(scene.widthMm, scene.heightMm, scene.labelIndex, scene.copy, [...scene.primitives], pageBitmap, scene.labelShape, scene.labelCells, scene.colorIndexTable, scene.paperGeometry, scene.warnings)
}

/** 将场景图元转换成只含常量数据的对象，供 Fabric 等表现层适配器使用。 */
export function materializeScenePrimitive(primitive: ResolvedPrintPrimitive): Exclude<import('../domain/objects').LabelObject, import('../domain/objects').GroupObj> {
  if (primitive.kind === 'text' || primitive.kind === 'barcode' || primitive.kind === 'rfid') {
    return {
      ...primitive.object,
      source: { kind: 'constant', value: primitive.value },
      subSources: undefined,
      format: undefined,
      substr: undefined,
      lengthLimit: undefined,
      // 条码的字符模板只作用于人读文字，渲染阶段还需要它；文字/文字的模板已应用在 value 里。
      charTemplate: primitive.kind === 'barcode' ? primitive.object.charTemplate : undefined
    }
  }
  if (primitive.kind === 'image' && primitive.sourceValue !== undefined) {
    if (primitive.object.imgType === 'directory') {
      return { ...primitive.object, imgType: 'link', linkPath: primitive.sourceValue, src: '', source: undefined }
    }
    return { ...primitive.object, source: { kind: 'constant', value: primitive.sourceValue }, subSources: undefined }
  }
  return primitive.object
}

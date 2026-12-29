import { useEffect, useId, useRef, useState } from 'react'
import * as fabric from 'fabric'
import { normalizeLabelColor, paperPath, roundRectRadiusMm, type PaperShape } from '../../../shared/domain/paper'
import type { LabelDoc, LabelObject } from '../types'
import { PX_PER_MM, resolveObjectText } from '../types'
import { makeObject } from '../rendering/fabricObjects'
import { syncFromFabric } from '../features/canvas/syncFromFabric'
import { activeSelectionIds, selectionIdsToRestore } from '../features/canvas/selectionIds'
import { findFabricObjectById } from '../features/canvas/fabricLookup'
import { clientToCanvasPoint, eventClientPoint } from './canvasCoordinates'
import { OUTSIDE_LABEL_MARGIN_MM, computeEditorViewport, outsideRingPath } from './editorViewport'
import { findObjectById, flattenObjects, isHorizontalMultilineText } from '../../../shared/domain/objects'
import { shapeIsOpen, shapePath, type RectShape } from '../../../shared/domain/shapes'
import { constrainFabricResize, fixedResizePoint } from '../features/editor/resizeBehavior'
import { usesLiveTimeSource } from '../features/editor/liveTime'
import { isSquareMatrixCode } from './barcodeTypes'
import { isObjectLocked, isObjectVisible, orderedObjects } from '../../../shared/domain/layers'
import { NATIVE_TEXT_SMALL_MM, nativeTextApplies } from '../../../shared/print/nativeText'
import { LABEL_EDGE_TOLERANCE_MM } from '../../../shared/print/layout'

interface Props {
  doc: LabelDoc
  selectedId: string | null
  /** 返回最终生效的选中对象 id：非打印对象在「不选中非打印对象」开启时会被拒绝（返回 null）。 */
  onSelect: (id: string | null) => string | null
  onSync: (objs: LabelObject[]) => void
  zoom?: number
  onMouseMove?: (mmX: number, mmY: number) => void
  onCanvasReady?: (canvas: fabric.Canvas) => void
  showGrid?: boolean
  allowScript?: boolean
  /** 当前在编辑画布中显示的数据库记录。 */
  recordIndex?: number
  datasetName?: string
  keyboardValues?: Record<string, string>
  /** 当前激活的对象工具：'select' 或对象类型；非 select 时点击画布创建对象 */
  tool?: string
  /** 图形工具当前形状（用于拖拽预览；创建由 App 落到对象上）。 */
  createShape?: RectShape
  /** 在画布 mm 坐标处创建对象（单击，默认大小） */
  onCreateAt?: (type: string, mmX: number, mmY: number) => void
  onToolObjClick?: (objId: string) => void
  /** 在画布 mm 坐标处以指定 mm 尺寸创建对象（拖拽绘制） */
  onCreateRect?: (type: string, mmX: number, mmY: number, mmW: number, mmH: number, dir?: { fromLeft: boolean; fromTop: boolean }) => void
  /** 画布右键菜单回调：屏幕坐标 + 选中状态 */
  onContextMenu?: (screenX: number, screenY: number, hasSelection: boolean, selectionCount: number) => void
  /** 双击对象回调 */
  onDoubleClick?: (objId: string) => void
  /** 双击画布空白区域（没有命中任何对象）回调；只在选取工具下触发。 */
  onBlankDoubleClick?: () => void
  /** Ctrl+拖拽：drag 结束后把对象在原位置留一份副本（positions 是拖动前的 mm 坐标） */
  onCtrlDragDuplicate?: (ids: string[], positions: Record<string, { x: number; y: number }>) => void
  /** 版面显示旋转；输入事件必须反向映射回文档坐标。 */
  labelRotation?: number
  labelShape?: PaperShape
  /** 视图选项：标签四周留白并显示超出标签范围的对象（默认关闭，仅影响编辑区）。 */
  showOutsideLabel?: boolean
  /** 可见工作区尺寸（CSS px）：留白至少覆盖这块蓝色区域，拖到可见位置不被裁掉。 */
  viewportWidthPx?: number
  viewportHeightPx?: number
  /** 上报实际渲染后超出标签范围的对象（打印前提醒用）。 */
  onOutOfBoundsChange?: (boxes: Array<{ id: string; x: number; y: number; w: number; h: number }>) => void
  /** 程序化请求重建后恢复整组选中（解除组合后选中原组合成员）；token 变化才生效。 */
  selectionRequest?: { ids: string[]; token: number } | null
  /** 元素级受限编辑模式下不可交互的顶层对象 id（既不选中也不能拖动/编辑）。 */
  lockedObjectIds?: string[]
}

const scale = PX_PER_MM
let fabricDefaultsApplied = false

/** 当前 Fabric 变换快照（DOM 只读镜像，供回归脚本/CDP 探针读取）。 */
function fabricTransformSnapshot(target: fabric.Object, zoom: number): string {
  // 文字的画布框可能被撑成对象框（单行撑满），实际字形宽度/左端/逐行宽度另存一份
  // 供回归脚本读取。逐行宽度按字符盒的最后一位计算，能反映多行撑满补出来的字间距。
  const getLineWidth = (target as { getLineWidth?: unknown }).getLineWidth
  const getLineLeftOffset = (target as { _getLineLeftOffset?: unknown })._getLineLeftOffset
  const textObj = target as fabric.Text & {
    _textLines?: string[][]
    __charBounds?: Array<Array<{ left: number; width: number }>>
  }
  const scaleXAbs = Math.abs(Number(target.scaleX ?? 1))
  const lineWidthAt = (index: number): number => {
    const line = textObj._textLines?.[index]
    const bounds = textObj.__charBounds?.[index]
    const last = line && bounds ? bounds[Math.max(0, line.length - 1)] : undefined
    if (last) return (last.left + last.width) * scaleXAbs
    return typeof getLineWidth === 'function' ? (target as fabric.Text).getLineWidth(index) * scaleXAbs : 0
  }
  const textLineWidths = textObj._textLines?.map((_, index) => lineWidthAt(index))
  // textWidth 保持 fabric 的行宽口径（单行撑满补的字间距会被计入），逐行字符盒宽度
  // 另放在 textLineWidths，供多行撑满的回归断言使用。
  const textWidth = typeof getLineWidth === 'function'
    ? (target as fabric.Text).getLineWidth(0) * scaleXAbs
    : undefined
  const textLeft = typeof getLineLeftOffset === 'function'
    ? (target.left ?? 0) + (target as unknown as { _getLineLeftOffset: (i: number) => number })._getLineLeftOffset(0) * Number(target.scaleX ?? 1)
    : undefined
  return JSON.stringify({
    left: target.left ?? 0,
    top: target.top ?? 0,
    width: target.width ?? 0,
    height: target.height ?? 0,
    scaleX: target.scaleX ?? 1,
    scaleY: target.scaleY ?? 1,
    zoom,
    angle: target.angle ?? 0,
    originX: target.originX,
    originY: target.originY,
    ...(textWidth === undefined ? {} : { textWidth }),
    ...(textLeft === undefined ? {} : { textLeft }),
    ...(textLineWidths === undefined ? {} : { textLineWidths })
  })
}

/** 选择框快照（DOM 只读镜像）：多选组的大框已关闭，仅成员各自显示小框。 */
function selectionFrameSnapshot(fc: fabric.Canvas, objects: fabric.Object[]): { groupFrame: boolean; memberFrames: number } {
  const active = fc.getActiveObject()
  return {
    groupFrame: active instanceof fabric.ActiveSelection ? Boolean(active.hasBorders || active.hasControls) : false,
    memberFrames: objects.filter((object) => object.hasBorders !== false).length
  }
}



const CREATION_TOOLS = new Set(['barcode', 'text', 'line', 'diagonal', 'rect', 'image', 'table', 'rfid'])

/** 图形工具的拖拽预览：按当前形状画真实轮廓，而不是一个矩形框。 */
function makeShapePreview(shape: RectShape, left: number, top: number, width: number, height: number): fabric.Path {
  return new fabric.Path(shapePath(shape, Math.max(width, 0.01), Math.max(height, 0.01)), {
    left,
    top,
    originX: 'left',
    originY: 'top',
    fill: shapeIsOpen(shape) ? 'transparent' : 'rgba(30,144,255,0.12)',
    stroke: '#1E90FF',
    strokeWidth: 1,
    strokeDashArray: [4, 3],
    selectable: false,
    evented: false
  })
}

export default function LabelEditor({ doc, selectedId, onSelect, onSync, zoom, onMouseMove, onCanvasReady, showGrid = false, allowScript = false, recordIndex = 0, datasetName = '', keyboardValues = {}, tool = 'select', createShape, onCreateAt, onCreateRect, onContextMenu, onDoubleClick, onBlankDoubleClick, onToolObjClick, onCtrlDragDuplicate, labelRotation = 0, labelShape = 'rect', showOutsideLabel = false, viewportWidthPx = 0, viewportHeightPx = 0, onOutOfBoundsChange, selectionRequest, lockedObjectIds }: Props) {
  const canvasElRef = useRef<HTMLCanvasElement>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const clipId = `paper-clip-${useId().replace(/:/g, '')}`
  const canvasRef = useRef<fabric.Canvas | null>(null)
  /** 越界对象（按画布上**实际渲染**的包围盒，毫米）——文字变长/被裁框后也能提示。 */
  const [renderedOutOfBounds, setRenderedOutOfBounds] = useState<Array<{ id: string; x: number; y: number; w: number; h: number }>>([])
  const onOutOfBoundsChangeRef = useRef(onOutOfBoundsChange)
  onOutOfBoundsChangeRef.current = onOutOfBoundsChange
  const docRef = useRef(doc)
  const lockedObjectIdsRef = useRef<Set<string>>(new Set())
  lockedObjectIdsRef.current = new Set(lockedObjectIds ?? [])
  const lockedObjectIdsKey = (lockedObjectIds ?? []).join('|')
  const selectedRef = useRef<string | null>(selectedId)
  const selectionRequestRef = useRef(selectionRequest)
  selectionRequestRef.current = selectionRequest
  const selectionRequestConsumedRef = useRef<number>(0)
  // 最近一次「由画布上报给模型」的选中 id。用于区分选中变更的来源：
  // 来自画布（点选/Shift 多选/框选）时不回灌 Fabric，来自图层窗体/菜单/标签页时才同步 Fabric。
  const lastFabricSelectRef = useRef<string | null>(null)
  const zoomRef = useRef(zoom ?? 1)
  const showOutsideRef = useRef(showOutsideLabel)
  showOutsideRef.current = showOutsideLabel
  const viewportSizeRef = useRef({ width: viewportWidthPx, height: viewportHeightPx })
  viewportSizeRef.current = { width: viewportWidthPx, height: viewportHeightPx }
  const labelRotationRef = useRef(labelRotation)
  const mouseRef = useRef(onMouseMove)
  const selectRef = useRef(onSelect)
  const readyRef = useRef(onCanvasReady)
  const onSyncRef = useRef(onSync)
  const toolRef = useRef(tool)
  const createShapeRef = useRef(createShape)
  const toolObjClickRef = useRef(onToolObjClick)
  const createRef = useRef(onCreateAt)
  const createRectRef = useRef(onCreateRect)
  const contextMenuRef = useRef(onContextMenu)
  const dblClickRef = useRef(onDoubleClick)
  const blankDblClickRef = useRef(onBlankDoubleClick)
  const ctrlDragDuplicateRef = useRef(onCtrlDragDuplicate)
  // Ctrl+拖拽复制：mousedown 时记下被拖对象及其拖动前的 mm 坐标，mouseup 时据此补一份副本。
  const ctrlDragRef = useRef<{ ids: string[]; positions: Record<string, { x: number; y: number }> } | null>(null)
  const ctrlDragMovedRef = useRef(false)
  // Ctrl 按下瞬间的选中状态（Fabric 在多选上 Ctrl+点会先把成员剔除，需在 down:before 里留底）。
  const ctrlDownRef = useRef<{ active: fabric.Object[]; member: fabric.Object | null; memberWasSelected: boolean } | null>(null)
  // Ctrl+单击多选成员但没拖动时，松手要补回 Fabric 原本的「取消该成员选中」。
  const ctrlToggleRef = useRef<fabric.Object | null>(null)
  // Ctrl+拖拽时留在原位的「影子」对象（非交互，松手即撤）与作废用的 token。
  const ctrlGhostsRef = useRef<fabric.Object[]>([])
  const ctrlGhostTokenRef = useRef(0)
  // 影子的源对象和按下瞬间的场景中心：真正拖动后才克隆，Ctrl+单击不产生任何副本。
  const ctrlGhostSourcesRef = useRef<Array<{ source: fabric.Object; center: fabric.Point }>>([])
  const ctrlGhostsSpawnedRef = useRef(false)
  // 拖动/缩放结束（object:modified）触发的 doc 同步应跳过全量重建，避免闪烁与条码回缩
  const suppressRedrawRef = useRef(false)
  // 这一轮尺寸真的变过的对象：松手后要就地重画。拖动过程中 fabric 是整张拉伸，
  // 供人识读字符会跟着变形，不重画就会一直停在拉伸态。
  const staleBoxRef = useRef<Set<string>>(new Set())
  // 点击时间数据源文本时按当前时间就地重绘（由重绘 effect 注入，内部使用最新 Date.now()）。
  const refreshLiveTimeObjectsRef = useRef<((ids: string[]) => void) | null>(null)
  // 左键按下位置：用来区分「点击」（松手时刷新时间文本）和「拖动」（由 object:modified 处理）。
  const pointerDownRef = useRef<{ x: number; y: number } | null>(null)
  // 全量重建（fc.clear + 重新 add）窗口：期间 fabric 的 selection:cleared 不代表用户取消选中
  const rebuildingRef = useRef(false)
  // 拖动/缩放手柄开始前的可见包围盒：多行文本只横向改宽度，用它钉住顶边与对侧边。
  const resizeBaselineRef = useRef<{ id: string; corner: string; left: number; top: number; width: number; height: number } | null>(null)
  // 拖拽绘制状态
  const dragRef = useRef<{ active: boolean; startX: number; startY: number; tool: string; preview: fabric.Object | null }>({ active: false, startX: 0, startY: 0, tool: '', preview: null })
  docRef.current = doc
  selectedRef.current = selectedId
  zoomRef.current = zoom ?? 1
  labelRotationRef.current = labelRotation
  mouseRef.current = onMouseMove
  selectRef.current = onSelect
  readyRef.current = onCanvasReady
  onSyncRef.current = onSync
  toolRef.current = tool
  createShapeRef.current = createShape
  toolObjClickRef.current = onToolObjClick
  createRef.current = onCreateAt
  createRectRef.current = onCreateRect
  contextMenuRef.current = onContextMenu
  dblClickRef.current = onDoubleClick
  blankDblClickRef.current = onBlankDoubleClick
  ctrlDragDuplicateRef.current = onCtrlDragDuplicate

  /**
   * 对象附加说明：只画在编辑画布上（打印场景不包含），显示在对象左上角；
   * 对象被选中时不显示，避免挡住所选框。只取说明的第一行（LabelShop 帮助口径）。
   */
  const syncNoteOverlays = (fc: fabric.Canvas) => {
    for (const note of fc.getObjects().filter((object) => (object as fabric.Object & { dataId?: string }).dataId === '__note__')) {
      fc.remove(note)
    }
    const active = new Set(fc.getActiveObjects())
    const notes: Array<{ id: string; left: number; top: number; text: string }> = []
    for (const object of flattenObjects(docRef.current.objects)) {
      const text = object.note?.split(/\r?\n/)[0]?.trim()
      if (!text || !isObjectVisible(docRef.current, object)) continue
      const found = findFabricObjectById(fc.getObjects(), object.id)
      if (!found) continue
      // 对象本身或其所属组合被选中时都不显示（否则组选中时子对象的说明仍会露出来）。
      if (active.has(found.object) || active.has(found.root)) continue
      const rect = found.object.getBoundingRect()
      const note = new fabric.Text(text, {
        left: rect.left,
        top: rect.top,
        originX: 'left',
        originY: 'top',
        fontSize: 9,
        fontFamily: 'Microsoft YaHei',
        fill: '#111111',
        backgroundColor: '#FFF3A8',
        padding: 2,
        selectable: false,
        evented: false,
        objectCaching: false
      })
      ;(note as fabric.Text & { dataId?: string }).dataId = '__note__'
      fc.add(note)
      notes.push({ id: object.id, left: rect.left, top: rect.top, text })
    }
    if (notes.length) rootRef.current?.setAttribute('data-object-notes', JSON.stringify(notes))
    else rootRef.current?.removeAttribute('data-object-notes')
    fc.requestRenderAll()
  }

  /** 锁定元素右上角的锁标记：仅编辑画布可见，不进入打印场景；只在锁定元素被选中时显示。 */
  const syncLockOverlays = (fc: fabric.Canvas) => {
    for (const overlay of fc.getObjects().filter((object) => (object as fabric.Object & { dataId?: string }).dataId === '__lock__')) {
      fc.remove(overlay)
    }
    const locks: Array<{ id: string; left: number; top: number }> = []
    const active = new Set(fc.getActiveObjects())
    if (!active.size) {
      rootRef.current?.removeAttribute('data-object-locks')
      fc.requestRenderAll()
      return
    }
    const seenRoots = new Set<fabric.Object>()
    for (const object of docRef.current.objects) {
      if (!isObjectLocked(docRef.current, object) || !isObjectVisible(docRef.current, object)) continue
      const found = findFabricObjectById(fc.getObjects(), object.id)
      if (!found || seenRoots.has(found.root) || !active.has(found.root)) continue
      seenRoots.add(found.root)
      const rect = found.root.getBoundingRect()
      const badge = new fabric.Text('🔒', {
        left: rect.left + rect.width,
        top: rect.top,
        originX: 'right',
        originY: 'top',
        fontSize: 8,
        fontFamily: 'Segoe UI Emoji, Microsoft YaHei',
        fill: '#1A1B1C',
        backgroundColor: 'rgba(255,255,255,0.88)',
        padding: 0,
        selectable: false,
        evented: false,
        objectCaching: false
      })
      ;(badge as fabric.Text & { dataId?: string }).dataId = '__lock__'
      fc.add(badge)
      locks.push({
        id: String((found.root as fabric.Object & { dataId?: string }).dataId ?? object.id),
        left: rect.left + rect.width,
        top: rect.top
      })
    }
    if (locks.length) rootRef.current?.setAttribute('data-object-locks', JSON.stringify(locks))
    else rootRef.current?.removeAttribute('data-object-locks')
    fc.requestRenderAll()
  }

  const syncCanvasOverlays = (fc: fabric.Canvas) => {
    syncNoteOverlays(fc)
    syncLockOverlays(fc)
  }

  /**
   * 按 id 把整组选中装回 Fabric。文档重建（对齐/尺寸/间距/旋转等命令都会重建）
   * 只回填主对象的话，多选会降成单选，后续对齐按钮立刻置灰。
   */
  const restoreFabricSelection = (fc: fabric.Canvas, ids: string[]) => {
    const roots: fabric.Object[] = []
    for (const id of ids) {
      const found = findFabricObjectById(fc.getObjects(), id)
      if (found && !roots.includes(found.root)) roots.push(found.root)
    }
    if (!roots.length) return
    roots.forEach((object, index) => object.set({
      cornerColor: index === 0 ? '#1E90FF' : '#333333',
      cornerStrokeColor: index === 0 ? '#1E90FF' : '#333333'
    }))
    if (roots.length === 1) fc.setActiveObject(roots[0])
    else fc.setActiveObject(new fabric.ActiveSelection(roots, { canvas: fc }))
    const primary = String((roots[0] as fabric.Object & { dataId?: string }).dataId ?? ids[0])
    lastFabricSelectRef.current = primary
    selectRef.current(primary)
    // 全量重建会清掉 selection:cleared 里的变换快照；这里程序化恢复选中后要补回去
    // （Fabric 的 setActiveObject 不会触发 selection:created，否则回归脚本读不到框）。
    rootRef.current?.setAttribute('data-active-fabric-transform', fabricTransformSnapshot(roots[0], zoomRef.current))
    // 与 selection:created/updated 发布的快照保持同一格式，回归脚本照常可读。
    rootRef.current?.setAttribute('data-active-fabric-selection', JSON.stringify({
      ids: roots.map((object) => String((object as fabric.Object & { dataId?: string }).dataId)),
      primaryId: primary,
      zoom: zoomRef.current,
      cornerColors: roots.map((_, index) => index === 0 ? '#1E90FF' : '#333333'),
      ...selectionFrameSnapshot(fc, roots),
      boxes: roots.map((object) => {
        const rect = object.getBoundingRect()
        return { id: String((object as fabric.Object & { dataId?: string }).dataId), left: rect.left, top: rect.top, width: rect.width, height: rect.height }
      })
    }))
    syncCanvasOverlays(fc)
    fc.requestRenderAll()
  }

  const applyZoom = () => {
    const fc = canvasRef.current
    const el = canvasElRef.current
    if (!fc || !el) return
    const z = zoomRef.current
    const W = Math.round(docRef.current.widthMm * scale)
    const H = Math.round(docRef.current.heightMm * scale)
    const showOutside = showOutsideRef.current
    const viewport = computeEditorViewport({
      // 关闭时保持历史尺寸算法不变；开启时与 SVG 纸张层共用同一个取整公式。
      paperWidthPx: showOutside ? docRef.current.widthMm * scale * z : Math.round(W * z),
      paperHeightPx: showOutside ? docRef.current.heightMm * scale * z : Math.round(H * z),
      zoom: z,
      marginMm: OUTSIDE_LABEL_MARGIN_MM,
      showOutside,
      viewportWidthPx: viewportSizeRef.current.width,
      viewportHeightPx: viewportSizeRef.current.height
    })
    // setDimensions 同时更新 lower-canvas / upper-canvas / canvas-container 三层尺寸
    fc.setDimensions({ width: viewport.canvasWidth, height: viewport.canvasHeight })
    // 纸张整体平移到留白之后；关闭时偏移为 0，与原来的 setZoom 行为一致。
    fc.setViewportTransform([z, 0, 0, z, viewport.paperX, viewport.paperY])
    fc.requestRenderAll()
  }

  // 初始化 fabric 画布（仅一次）
  useEffect(() => {
    const el = canvasElRef.current
    if (!el) return
    const width = Math.round(docRef.current.widthMm * scale)
    const height = Math.round(docRef.current.heightMm * scale)
    el.width = width
    el.height = height

    // ---- 全局对象默认样式：原版 蓝色实心句柄，无旋转手柄 ----
    if (!fabricDefaultsApplied) {
      fabric.Object.prototype.set({
        transparentCorners: false,
        cornerColor: '#1E90FF',
        cornerStrokeColor: '#1E90FF',
        cornerSize: 6,
        borderColor: '#1E90FF',
        borderScaleFactor: 1,
        hasRotatingPoint: false,
        centeredRotation: true
      })
      // 多选只显示每个成员自己的小框，不画整组的包围框和缩放句柄。
      // ActiveSelection 会逐个成员渲染边框，关掉组框即可，单选不受影响。
      fabric.ActiveSelection.ownDefaults.hasBorders = false
      fabric.ActiveSelection.ownDefaults.hasControls = false
      fabricDefaultsApplied = true
    }

    const canvas = new fabric.Canvas(el, {
      selection: true,
      // The original app's default is free edge scaling and SHIFT enables the
      // constrained mode.  Text corners are further corrected below because
      // their documented font-ratio rule also applies while SHIFT is held.
      uniformScaling: false,
      uniScaleKey: 'shiftKey',
      preserveObjectStacking: true,
      backgroundColor: 'transparent',
      selectionColor: 'rgba(30,144,255,0.1)',
      selectionBorderColor: '#1E90FF',
      selectionLineWidth: 1,
      // 原版 supports both Ctrl-click and Shift-click for additive /
      // toggle selection. Fabric accepts an array here and treats the keys
      // as alternatives, preserving the old Windows editor habit.
      selectionKey: ['ctrlKey', 'shiftKey'],
      // 空心图形命中由下方 findTarget 覆写处理（点边框线才选中），
      // 关闭 perPixelTargetFind：文字/图片/条码等对象点框内任意处即可选中（对标原版习惯）
      perPixelTargetFind: false,
      targetFindTolerance: 2
    })
    canvasRef.current = canvas

    // Fabric 原生 getPointer 不知道外层 CSS rotate，90/270 度时会把屏幕坐标
    // 当成未旋转画布坐标。统一在画布入口反向旋转，Fabric 的选取、拖动和手工命中
    // 测试都消费同一套 scene 坐标，保留 原版 的“旋转后继续直接编辑”习惯。
    const scenePointer = (event: any, fromViewport = false): fabric.Point => {
      const bounds = canvas.upperCanvasEl.getBoundingClientRect()
      const point = eventClientPoint(event)
      const zoomValue = Math.max(0.01, zoomRef.current)
      const scene = clientToCanvasPoint(
        point,
        bounds,
        docRef.current.widthMm * scale,
        docRef.current.heightMm * scale,
        zoomValue,
        labelRotationRef.current
      )
      return fromViewport
        ? new fabric.Point(scene.x * zoomValue, scene.y * zoomValue)
        : new fabric.Point(scene.x, scene.y)
    }
    // Fabric 7 移除了旧版 getPointer；统一覆盖新的场景坐标入口，保留旋转标签的命中行为。
    canvas.getScenePoint = scenePointer as typeof canvas.getScenePoint

    // ---- 空心图形命中规则（对标原版：矩形等空心图形需点击边框线才能选中，点内部空白不选中）----
    const isHollowFill = (o: any) => {
      const t = o?.type
      if (t !== 'rect' && t !== 'square' && t !== 'ellipse' && t !== 'circle' && t !== 'triangle' && t !== 'polygon') return false
      const fill = o.fill
      if (fill == null || fill === '') return true
      if (typeof fill === 'string') {
        const s = fill.toLowerCase()
        if (s === 'transparent') return true
        const m = s.match(/^rgba?\(([^)]*)\)$/)
        if (m) {
          const parts = m[1].split(',').map((x) => parseFloat(x))
          if (parts.length >= 4 && parts[3] === 0) return true
        }
      }
      return false
    }
    const distToSeg = (p: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }) => {
      const dx = b.x - a.x
      const dy = b.y - a.y
      const l2 = dx * dx + dy * dy
      if (l2 === 0) return Math.hypot(p.x - a.x, p.y - a.y)
      let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2
      t = Math.max(0, Math.min(1, t))
      return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy))
    }
    const isNearStroke = (o: any, px: number, py: number) => {
      const tol = Math.max((o.strokeWidth ?? 0) / 2 + 3, 4)
      const inv = fabric.util.invertTransform(o.calcTransformMatrix())
      const pt = fabric.util.transformPoint(new fabric.Point(px, py), inv)
      const t = o.type
      if (t === 'rect' || t === 'square') {
        const w = o.width ?? 0
        const h = o.height ?? 0
        const hw = w / 2
        const hh = h / 2
        if (pt.x < -hw - tol || pt.x > hw + tol || pt.y < -hh - tol || pt.y > hh + tol) return false
        return Math.min(Math.abs(pt.x - -hw), Math.abs(pt.x - hw), Math.abs(pt.y - -hh), Math.abs(pt.y - hh)) <= tol
      }
      if (t === 'ellipse' || t === 'circle') {
        const rx = o.rx ?? (o.width ?? 0) / 2
        const ry = o.ry ?? (o.height ?? 0) / 2
        if (rx <= 0 || ry <= 0) return false
        const nx = pt.x / rx
        const ny = pt.y / ry
        const d = Math.hypot(nx, ny)
        const rel = tol / Math.min(rx, ry)
        if (d > 1 + rel) return false
        return Math.abs(d - 1) <= rel
      }
      if (t === 'triangle') {
        const w = o.width ?? 0
        const h = o.height ?? 0
        const pts = [{ x: -w / 2, y: h / 2 }, { x: 0, y: -h / 2 }, { x: w / 2, y: h / 2 }]
        let minD = Infinity
        for (let i = 0; i < 3; i++) minD = Math.min(minD, distToSeg(pt, pts[i], pts[(i + 1) % 3]))
        return minD <= tol
      }
      if (t === 'polygon') {
        const pts = (o.points ?? []).map((p: any) => ({ x: p.x, y: p.y }))
        if (pts.length < 3) return false
        let minD = Infinity
        for (let i = 0; i < pts.length; i++) minD = Math.min(minD, distToSeg(pt, pts[i], pts[(i + 1) % pts.length]))
        return minD <= tol
      }
      return true
    }
    const origFindTarget = canvas.findTarget.bind(canvas)
    canvas.findTarget = ((e: any) => {
      // 对象工具（条码/文字/线条/斜线/矩形/图片/表格/RFID）激活时，画布上任何位置都应该是
      // 「拖出新对象」：命中测试直接返回空，否则拖到已有对象上会把它拖走而不是新建
      // （帮助 label_object_create_drag.html：工具激活后鼠标变成对应图标，拖动即创建）。
      // 「数据」工具要沿用命中测试（点对象弹「修改数据」），故不在此列。
      // 返回形状必须与 fabric 自己的 findTarget 一致（_onMouseMove 会解构 target/subTargets）。
      if (CREATION_TOOLS.has(String(toolRef.current ?? 'select'))) return { subTargets: [], currentSubTargets: [] }
      const target = origFindTarget(e)
      if (target && isHollowFill(target)) {
        const vp = canvas.getScenePoint(e)
        if (!isNearStroke(target, vp.x, vp.y)) return undefined
      }
      return target
    }) as typeof canvas.findTarget

    // ---- 智能对齐辅助线（对标原版：拖拽对象时吸附对齐边缘并显示辅助线）----
    let guideLines: fabric.Line[] = []
    const clearGuides = () => {
      if (!guideLines.length) return
      guideLines.forEach((l) => { try { canvas.remove(l) } catch (_e) { /* noop */ } })
      guideLines = []
      canvas.requestRenderAll()
    }
    const showGuides = (items: { x1: number; y1: number; x2: number; y2: number }[]) => {
      clearGuides()
      guideLines = items.map(
        (g) =>
          new fabric.Line([g.x1, g.y1, g.x2, g.y2], {
            stroke: '#1E90FF',
            strokeWidth: 1,
            strokeDashArray: [4, 3],
            selectable: false,
            evented: false,
            exclusive: true
          })
      )
      guideLines.forEach((l) => { (l as any).dataId = '__guide__' })
      canvas.add(...guideLines)
      canvas.requestRenderAll()
    }
    const ALIGN_THRESHOLD = 5 // px
    canvas.on('object:moving', (e: any) => {
      // 只有真的被拖动了才算 Ctrl+拖拽复制（Ctrl+单击不该凭空多出一个对象）。
      if (ctrlDragRef.current) {
        ctrlDragMovedRef.current = true
        // 影子也在第一次真正移动时才画，Ctrl+单击不会产生任何克隆。
        if (!ctrlGhostsSpawnedRef.current) {
          ctrlGhostsSpawnedRef.current = true
          spawnCtrlGhosts()
        }
      }
      clearGuides()
      const obj = e.target as fabric.Object | undefined
      if (!obj || String((obj as any).dataId ?? '').startsWith('__')) return
      const z = zoomRef.current
      const thr = ALIGN_THRESHOLD / z
      const others = canvas.getObjects().filter(
        (o: any) => o.dataId && !String(o.dataId).startsWith('__') && o !== obj
      )
      if (!others.length) return
      const oL = obj.left ?? 0
      const oT = obj.top ?? 0
      const oW = (obj.width ?? 0) * (obj.scaleX ?? 1)
      const oH = (obj.height ?? 0) * (obj.scaleY ?? 1)
      const oCx = oL + oW / 2
      const oCy = oT + oH / 2
      const oR = oL + oW
      const oB = oT + oH
      const snaps: { x1: number; y1: number; x2: number; y2: number }[] = []
      for (const o of others) {
        const r = o.getBoundingRect()
        // 水平对齐（纵向边缘线）
        const hRefs: [string, number][] = [
          ['top', r.top],
          ['mid', r.top + r.height / 2],
          ['bottom', r.top + r.height]
        ]
        for (const [, refVal] of hRefs) {
          const myVals: [string, number][] = [
            ['top', oT],
            ['mid', oCy],
            ['bottom', oB]
          ]
          for (const [myName, myVal] of myVals) {
            if (Math.abs(myVal - refVal) <= thr) {
              if (myName === 'top') obj.top = refVal
              else if (myName === 'mid') obj.top = refVal - oH / 2
              else obj.top = refVal - oH
              const x1 = Math.min(oL, r.left) - 60
              const x2 = Math.max(oR, r.left + r.width) + 60
              snaps.push({ x1, y1: refVal, x2, y2: refVal })
            }
          }
        }
        // 垂直对齐（横向边缘线）
        const vRefs: [string, number][] = [
          ['left', r.left],
          ['center', r.left + r.width / 2],
          ['right', r.left + r.width]
        ]
        for (const [, refVal] of vRefs) {
          const myVals: [string, number][] = [
            ['left', oL],
            ['center', oCx],
            ['right', oR]
          ]
          for (const [myName, myVal] of myVals) {
            if (Math.abs(myVal - refVal) <= thr) {
              if (myName === 'left') obj.left = refVal
              else if (myName === 'center') obj.left = refVal - oW / 2
              else obj.left = refVal - oW
              const y1 = Math.min(oT, r.top) - 60
              const y2 = Math.max(oB, r.top + r.height) + 60
              snaps.push({ x1: refVal, y1, x2: refVal, y2 })
            }
          }
        }
      }
      if (snaps.length) showGuides(snaps)
      obj.setCoords()
    })
    canvas.on('object:modified', clearGuides)
    canvas.on('selection:cleared', clearGuides)

    // Keep a small DOM-readable snapshot of the active Fabric frame. It is
    // useful for CDP parity probes and is derived from the same live object
    // that paints the selection handles; it is not a second geometry source.
    const publishFabricTransform = (target: fabric.Object) => {
      rootRef.current?.setAttribute('data-active-fabric-transform', fabricTransformSnapshot(target, zoomRef.current))
    }

    // 记录缩放开始前的可见包围盒：多行文本只允许横向改宽度，需要钉住顶边和拖动对侧边。
    canvas.on('before:transform', (e: any) => {
      const transform = e?.transform
      const target = transform?.target as (fabric.Object & { dataId?: string }) | undefined
      const id = target ? String(target.dataId ?? '') : ''
      const corner = String(transform?.corner ?? '')
      const model = id && corner ? findModelObjectById(docRef.current.objects, id) : undefined
      if (!target || !model || !corner || model.type !== 'text' || !isHorizontalMultilineText(model)) {
        resizeBaselineRef.current = null
        return
      }
      const rect = target.getBoundingRect()
      resizeBaselineRef.current = { id, corner, left: rect.left, top: rect.top, width: rect.width, height: rect.height }
    })

    // Fabric exposes the active control and modifier in the same scaling
    // event that drives the visible handles.  Quantize only the object types
    // whose output unit is discrete, and apply the original app's SHIFT/text rules
    // before object:modified persists the final millimetre geometry.
    canvas.on('object:scaling', (e: any) => {
      const target = e.target as fabric.Object | undefined
      const id = target ? (target as fabric.Object & { dataId?: string }).dataId : undefined
      if (!target || !id || String(id).startsWith('__')) return
      const model = findModelObjectById(docRef.current.objects, id)
      if (!model) return
      const corner = String(e.transform?.corner ?? '')
      const horizontalMultiline = model.type === 'text' && isHorizontalMultilineText(model)
      if (horizontalMultiline) {
        // 多行文本：高度随折行自动，不能纵向拉伸；宽度可横向拖动（左右边手柄或角手柄）。
        const isCorner = corner === 'tl' || corner === 'tr' || corner === 'bl' || corner === 'br'
        if (isCorner) {
          // Textbox 的角手柄默认同时改 scaleX/scaleY（整字缩放）。这里只取横向缩放改成宽度，
          // 文字重新折行，纵向缩放撤销。
          const original = e.transform?.original as { scaleX?: number; scaleY?: number; width?: number } | undefined
          const originalScaleX = Number(original?.scaleX ?? 1) || 1
          const originalScaleY = Number(original?.scaleY ?? 1) || 1
          const originalWidth = Number(original?.width ?? target.width ?? 0)
          const factorX = Math.abs(Number(target.scaleX ?? 1)) / Math.max(1e-6, Math.abs(originalScaleX))
          target.set({
            width: Math.max(1, originalWidth * factorX),
            scaleX: originalScaleX,
            scaleY: originalScaleY
          })
        } else {
          const result = constrainFabricResize({
            object: model,
            baseWidthPx: Number(target.width ?? 0),
            baseHeightPx: Number(target.height ?? 0),
            scaleX: Number(target.scaleX ?? 1),
            scaleY: Number(target.scaleY ?? 1),
            baseScaleX: Number((target as { dataBoxScaleX?: number }).dataBoxScaleX ?? 1),
            baseScaleY: Number((target as { dataBoxScaleY?: number }).dataBoxScaleY ?? 1),
            corner,
            shiftKey: Boolean((e.e as MouseEvent | PointerEvent | undefined)?.shiftKey || e.transform?.shiftKey),
            pixelsPerMm: scale,
            printerDpi: Number((target as { dataBarcodePrinterDpi?: number }).dataBarcodePrinterDpi) || undefined
          })
          target.set({ scaleX: result.scaleX, scaleY: result.scaleY })
        }
        // Textbox 的折行高度要立刻重算，下面的顶边补偿才能按新高度找回原位。
        ;(target as { initDimensions?: () => void }).initDimensions?.()
        target.setCoords()
        const baseline = resizeBaselineRef.current
        if (baseline && baseline.id === String(id)) {
          const rect = target.getBoundingRect()
          const leftHandle = baseline.corner === 'ml' || baseline.corner === 'tl' || baseline.corner === 'bl'
          const dx = leftHandle ? baseline.left + baseline.width - (rect.left + rect.width) : baseline.left - rect.left
          const dy = baseline.top - rect.top
          target.set({
            left: Number(target.left ?? 0) + dx,
            top: Number(target.top ?? 0) + dy
          })
        }
        target.setCoords()
        publishFabricTransform(target)
        canvas.requestRenderAll()
        return
      }
      const result = constrainFabricResize({
        object: model,
        baseWidthPx: Number(target.width ?? 0),
        baseHeightPx: Number(target.height ?? 0),
        scaleX: Number(target.scaleX ?? 1),
        scaleY: Number(target.scaleY ?? 1),
        baseScaleX: Number((target as { dataBoxScaleX?: number }).dataBoxScaleX ?? 1),
        baseScaleY: Number((target as { dataBoxScaleY?: number }).dataBoxScaleY ?? 1),
        corner: String(e.transform?.corner ?? ''),
        shiftKey: Boolean((e.e as MouseEvent | PointerEvent | undefined)?.shiftKey || e.transform?.shiftKey),
        pixelsPerMm: scale,
        printerDpi: Number((target as { dataBarcodePrinterDpi?: number }).dataBarcodePrinterDpi) || undefined
      })
      // 文字的 fabric 框在拖动过程中保持稳定（实测宽度/高度不变，只有 scale 在变），
      // 所以角手柄按字形比例、边手柄单向拉伸直接用 constrainFabricResize 的结果即可。
      // 之前按「模型框」比例二次改 scaleY，会让角手柄往右下拉时文字反而变矮。
      //
      // 约束会改掉 fabric 算出的缩放（等比 / 0.1mm 吸附），不改 left/top 的话对面那个角会跟着漂，
      // 看起来就是「拖左上角，整个对象莫名平移」。所以先记下对面角的坐标，改完缩放再平移回去。
      // 方形二维码等比缩放：边手柄会把宽、高同时放大，若仍按「对边中点」固定，
      // 拖右边缘时对象会整体向上爬。统一改成钉住左上角。
      const squareEdge = model.type === 'barcode' && isSquareMatrixCode((model as { symbology?: string }).symbology ?? '', (model as { barcodeOptions?: import('../../../shared/domain/objects').BarcodeOptions }).barcodeOptions)
        && ['mr', 'ml', 'mt', 'mb'].includes(corner)
      const anchorCorner = squareEdge ? 'br' : corner
      target.setCoords()
      const fixedBefore = fixedResizePoint(target.getCoords(), anchorCorner)
      target.set({ scaleX: result.scaleX, scaleY: result.scaleY })
      target.setCoords()
      const fixedAfter = fixedBefore ? fixedResizePoint(target.getCoords(), anchorCorner) : null
      if (fixedBefore && fixedAfter) {
        target.set({
          left: Number(target.left ?? 0) + fixedBefore.x - fixedAfter.x,
          top: Number(target.top ?? 0) + fixedBefore.y - fixedAfter.y
        })
      }
      target.setCoords()
      publishFabricTransform(target)
      canvas.requestRenderAll()
    })

    const onModified = () => {
      const fc = canvasRef.current
      if (!fc) return
      const active = fc.getActiveObject()
      if (active) {
        // Fabric 的 wrapWithFixedAnchor 会在 scaling 事件之后按控制点原点复位位置；
        // 多行文本收窄时高度会变，纵向中点固定会把顶边带跑。这里在落盘前按拖动基线
        // 重新钉住顶边（左右把手分别钉住对侧边），再发布最终几何。
        const baseline = resizeBaselineRef.current
        const activeId = String((active as { dataId?: string }).dataId ?? '')
        if (baseline && baseline.id === activeId) {
          const model = findModelObjectById(docRef.current.objects, baseline.id)
          if (model?.type === 'text' && isHorizontalMultilineText(model)) {
            ;(active as { initDimensions?: () => void }).initDimensions?.()
            active.setCoords()
            const rect = active.getBoundingRect()
            const leftHandle = baseline.corner === 'ml' || baseline.corner === 'tl' || baseline.corner === 'bl'
            const dx = leftHandle ? baseline.left + baseline.width - (rect.left + rect.width) : baseline.left - rect.left
            const dy = baseline.top - rect.top
            active.set({
              left: Number(active.left ?? 0) + dx,
              top: Number(active.top ?? 0) + dy
            })
            active.setCoords()
          }
          resizeBaselineRef.current = null
        }
        publishFabricTransform(active)
      }
      suppressRedrawRef.current = true
      const objs = docRef.current.objects.map((o) => {
        const fo = fc.getObjects().find((x) => (x as any).dataId === o.id)
        if (!fo) return o
        // 位置锁定的对象不接受鼠标拖动/缩放回写；整组拖动时被带动的锁定成员也复位。
        if (isObjectLocked(docRef.current, o) || lockedObjectIdsRef.current.has(o.id)) {
          staleBoxRef.current.add(o.id)
          return o
        }
        const next = syncFromFabric(o, fo, scale)
        if (Math.abs(next.w - o.w) > 1e-6 || Math.abs(next.h - o.h) > 1e-6) staleBoxRef.current.add(o.id)
        // 时间数据源的文本在拖动/缩放/旋转结束后按当前时间重绘，不能沿用旧缓存字形。
        if (usesLiveTimeSource(o)) staleBoxRef.current.add(o.id)
        return next
      })
      onSyncRef.current?.(objs)
    }

    // ---- 多选参考对象句柄颜色区分：第一个蓝色，其余深色 ----
    // Fabric's selection:updated event only reports the delta in some
    // versions. Always derive the complete active selection so Ctrl/Shift
    // selection cannot accidentally make the newly added object the primary
    // (blue-handle) object.
    const activeSelectionObjects = (event?: any): fabric.Object[] => {
      const active = canvas.getActiveObjects().filter((obj: any) => {
        const id = obj?.dataId
        return id && !String(id).startsWith('__')
      })
      if (active.length) return active
      return ((event?.selected ?? []) as fabric.Object[]).filter((obj: any) => {
        const id = obj?.dataId
        return id && !String(id).startsWith('__')
      })
    }
    const publishSelectionState = (objects: fabric.Object[]) => {
      const ids = objects.map((obj: any) => String(obj.dataId))
      if (!ids.length) {
        rootRef.current?.removeAttribute('data-active-fabric-selection')
        return
      }
      rootRef.current?.setAttribute('data-active-fabric-selection', JSON.stringify({
        ids,
        primaryId: ids[0],
        zoom: zoomRef.current,
        cornerColors: objects.map((obj: any) => String(obj.cornerColor ?? '')),
        ...selectionFrameSnapshot(canvas, objects),
        // 可见包围盒（画布 px）：对齐回归用，也是“用户看到的边界”的单一事实来源。
        boxes: objects.map((obj) => {
          const rect = obj.getBoundingRect()
          return { id: String((obj as any).dataId), left: rect.left, top: rect.top, width: rect.width, height: rect.height }
        })
      }))
    }
    const applySelectionHandles = (e: any) => {
      const sel = activeSelectionObjects(e)
      if (!sel.length) return
      sel.forEach((obj, i) => {
        if (i === 0) {
          obj.set({ cornerColor: '#1E90FF', cornerStrokeColor: '#1E90FF' })
        } else {
          obj.set({ cornerColor: '#333333', cornerStrokeColor: '#333333' })
        }
      })
      publishSelectionState(sel)
      syncCanvasOverlays(canvas)
    }
    const resetSelectionHandles = () => {
      const fc = canvasRef.current
      if (!fc) return
      fc.getObjects().forEach((obj) => {
        const id = (obj as any).dataId
        if (id && !String(id).startsWith('__')) {
          obj.set({ cornerColor: '#1E90FF', cornerStrokeColor: '#1E90FF' })
        }
      })
    }

    // Fabric toggles a member out of an ActiveSelection on Shift-click, but
    // older Fabric releases keep a lone active object selected. Keep the
    // 原版 rule (Shift-click the only selected object clears it) stable
    // across both cases.
    let shiftClearTarget: fabric.Object | null = null
    // 点击前的选中集判定：Fabric 要到 down 处理链内部才改选中态。
    let shiftDownCandidate: fabric.Object | null = null
    // 多选后「单击其中某个成员」应收敛为只选它（不按 Shift/Ctrl、也没有拖动）。
    // Fabric 默认会保留整组多选，导致用户以为选中了单个对象、居中/对齐却作用到整组。
    let collapseClickTarget: fabric.Object | null = null
    let collapseClickStart: { x: number; y: number } | null = null

    // ---- 拖拽绘制对象 ----
    /** 记下 Ctrl+拖拽开始时被拖对象及其拖动前的 mm 坐标（副本会落在这些坐标上）。 */
    const captureCtrlDragSources = (sources: fabric.Object[]) => {
      const positions: Record<string, { x: number; y: number }> = {}
      for (const obj of sources) {
        const id = String((obj as any).dataId ?? '')
        if (!id || id.startsWith('__')) continue
        const model = findObjectById(docRef.current.objects, id)
        if (model) positions[id] = { x: model.x, y: model.y }
      }
      const ids = Object.keys(positions)
      return ids.length ? { ids, positions } : null
    }

    const clearCtrlGhosts = () => {
      const fc = canvasRef.current
      const ghosts = ctrlGhostsRef.current
      ctrlGhostsRef.current = []
      ctrlGhostSourcesRef.current = []
      ctrlGhostsSpawnedRef.current = false
      rootRef.current?.removeAttribute('data-ctrl-ghosts')
      rootRef.current?.removeAttribute('data-ctrl-ghost-boxes')
      if (!fc || !ghosts.length) return
      for (const ghost of ghosts) fc.remove(ghost)
      fc.requestRenderAll()
    }

    /**
     * Ctrl 按下时只记下影子的源对象和**按下瞬间**的场景中心，不克隆；
     * 真正开始拖动后才由 `spawnCtrlGhosts` 画出来，Ctrl+单击不会产生任何副本。
     */
    const prepareCtrlGhosts = (sources: fabric.Object[]) => {
      ctrlGhostTokenRef.current++
      // 多选时对象在 ActiveSelection 里，left/top 是组内局部坐标；影子必须按场景中心
      // 落位，否则会被画到画布左上角。
      ctrlGhostSourcesRef.current = sources.map((source) => ({ source, center: source.getCenterPoint() }))
      ctrlGhostsSpawnedRef.current = false
    }

    /**
     * Ctrl+拖拽时在被拖对象**原来的位置**留一块不动的影子，然后照常拖原件。
     *
     * 观感上「留在原处的是原件、跟着鼠标走的是副本」——反过来的话（拖动时原件离开、
     * 松手才在原位变出一份）会让人觉得刚才是把原件挪走了。松手时影子被撤掉，
     * 由 `duplicateAt` 在同样的坐标上补出真正的副本，二者位置一致，看不出接缝。
     *
     * fabric 的 `clone()` 是异步的（图片对象要等加载），所以用 token 作废掉
     * 拖拽已经结束时才到货的影子。
     */
    const spawnCtrlGhosts = () => {
      const token = ++ctrlGhostTokenRef.current
      for (const { source, center } of ctrlGhostSourcesRef.current) {
        void source.clone().then((ghost) => {
          const fc = canvasRef.current
          if (!fc || token !== ctrlGhostTokenRef.current) return
          ;(ghost as any).dataId = '__ctrlghost__'
          ghost.set({ selectable: false, evented: false, hoverCursor: 'default' })
          ghost.setPositionByOrigin(center, 'center', 'center')
          ghost.setCoords()
          fc.add(ghost)
          ctrlGhostsRef.current.push(ghost)
          // 与 data-active-fabric-selection 一样，留一个 DOM 可读的快照供回归脚本断言。
          rootRef.current?.setAttribute('data-ctrl-ghosts', String(ctrlGhostsRef.current.length))
          rootRef.current?.setAttribute('data-ctrl-ghost-boxes', JSON.stringify(ctrlGhostsRef.current.map((item) => {
            const rect = item.getBoundingRect()
            return { left: Math.round(rect.left), top: Math.round(rect.top) }
          })))
          fc.requestRenderAll()
        }).catch(() => { /* 影子只是观感，画不出来不影响复制本身 */ })
      }
    }

    // Ctrl 拖动/复制的起点快照：Fabric 的 mouse:down 内部会先改选中态（多选上 Ctrl+点
    // 成员是「取消选中」，未选中对象是「加入多选」），这里在它之前记下指针下的真实成员。
    canvas.on('mouse:down:before', (e: any) => {
      ctrlDownRef.current = null
      ctrlToggleRef.current = null
      shiftDownCandidate = null
      if (toolRef.current !== 'select' || (e.e?.button ?? 0) !== 0) return
      if (e.e?.shiftKey) {
        // Fabric 在 down 处理链内部才改选中态：这里用点击前的选中集判断
        // 「Shift+点的是不是本来就选中的唯一对象」，避免把刚选中的对象又清掉。
        const before = canvas.getActiveObjects()
        const target = e.target as fabric.Object | undefined
        shiftDownCandidate = target && before.length === 1 && before[0] === target ? target : null
        return
      }
      if (!e.e?.ctrlKey) return
      const active = canvas.getActiveObjects()
      if (!active.length) return
      const target = e.target as fabric.Object | undefined
      // 多选状态下 e.target 是 ActiveSelection，要按点击位置找出真正的成员。
      const member = target instanceof fabric.ActiveSelection
        ? target.getObjects().find((object: fabric.Object) => object.containsPoint(canvas.getScenePoint(e.e))) ?? null
        : target ?? null
      const id = String((member as { dataId?: string } | null)?.dataId ?? '')
      if (!member || !id || id.startsWith('__')) return
      ctrlDownRef.current = { active, member, memberWasSelected: active.includes(member) }
    })

    canvas.on('mouse:down', (e: any) => {
      pointerDownRef.current = (e.e?.button ?? 0) === 0
        ? { x: Number(e.e?.clientX ?? 0), y: Number(e.e?.clientY ?? 0) }
        : null
      const t = toolRef.current
      if (t === 'select') {
        const active = canvas.getActiveObjects()
        // 只能清空「点击前就已是唯一选中」的对象；Shift+点新对象要正常选中。
        shiftClearTarget = e.e?.shiftKey ? shiftDownCandidate : null
        shiftDownCandidate = null
        const noModifier = !e.e?.shiftKey && !e.e?.ctrlKey && !e.e?.altKey && !e.e?.metaKey
        // Fabric 7 在多选状态下把 `e.target` 报成 ActiveSelection 本身（用于整组拖动）；
        // 这里按点击位置找出真正的成员对象，才能实现“点一下收敛为单选”。
        const directTarget = e.target && active.includes(e.target) ? e.target : null
        const selectedGroup = e.target instanceof fabric.ActiveSelection ? e.target : null
        const scenePoint = (e as { scenePoint?: fabric.Point }).scenePoint
        const memberTarget = !directTarget && selectedGroup && scenePoint
          ? selectedGroup.getObjects().find((object: fabric.Object) => object.containsPoint(scenePoint)) ?? null
          : null
        const clickTarget = directTarget ?? memberTarget
        // 只有左键「点一下」才把多选收敛为单选；右键（button=2）要保留多选供
        // 右键菜单执行组合/对齐等命令。
        const leftButton = (e.e?.button ?? 0) === 0
        collapseClickTarget = leftButton && noModifier && clickTarget && active.length > 1 ? clickTarget : null
        collapseClickStart = collapseClickTarget
          ? { x: Number(e.e?.clientX ?? 0), y: Number(e.e?.clientY ?? 0) }
          : null
        // Ctrl+拖拽复制：单对象由 Fabric 自己开始拖动；多选和「Ctrl+拖未选中对象」
        // Fabric 只改选中态、不启动拖动，这里接管成整组拖动并在松手时复制。
        clearCtrlGhosts()
        ctrlToggleRef.current = null
        const ctrlBefore = ctrlDownRef.current
        ctrlDownRef.current = null
        const ctrlPressed = Boolean(e.e?.ctrlKey)
        // fabric 固定在 7.4.0：多选上 Ctrl+点只改选中态，不会调用它自己的拖动入口；
        // 这里借用 _setupCurrentTransform 开始整组拖动（有 E2E 覆盖）。
        type CtrlCanvas = {
          _currentTransform?: unknown
          _setupCurrentTransform?: (event: Event, target: fabric.Object, alreadySelected: boolean) => void
        }
        const internal = canvas as unknown as CtrlCanvas
        if (ctrlPressed && ctrlBefore && ctrlBefore.active.length > 0) {
          if (ctrlBefore.memberWasSelected) {
            // 多选上 Ctrl+点成员：Fabric 已把它从 ActiveSelection 里剔除，且不会开始拖动。
            // 恢复整组选择并直接开始整组拖动；没拖动就松手时再补回「取消该成员选中」。
            if (ctrlBefore.active.length > 1) {
              canvas.discardActiveObject()
              const restored = new fabric.ActiveSelection([...ctrlBefore.active], { canvas })
              canvas.setActiveObject(restored)
              const sources = captureCtrlDragSources(ctrlBefore.active)
              if (sources) {
                ctrlDragRef.current = sources
                ctrlDragMovedRef.current = false
                ctrlToggleRef.current = ctrlBefore.member
                if (!internal._currentTransform) internal._setupCurrentTransform?.(e.e, restored, true)
                prepareCtrlGhosts(ctrlBefore.active)
              }
              return
            }
          } else if (ctrlBefore.member) {
            // Ctrl+拖未选中对象：Fabric 已把它加入多选，但不启动拖动，这里接管整组拖动。
            const nextActive = canvas.getActiveObjects()
            const sources = captureCtrlDragSources(nextActive)
            if (sources) {
              ctrlDragRef.current = sources
              ctrlDragMovedRef.current = false
              const activeObject = canvas.getActiveObject()
              if (activeObject && !internal._currentTransform) internal._setupCurrentTransform?.(e.e, activeObject, true)
              prepareCtrlGhosts(nextActive)
            }
            return
          }
        }
        ctrlDragRef.current = ctrlPressed && e.target && active.includes(e.target)
          ? captureCtrlDragSources(active)
          : null
        ctrlDragMovedRef.current = false
        if (ctrlDragRef.current) prepareCtrlGhosts(active)
        return
      }
      ctrlDragRef.current = null
      clearCtrlGhosts()
      const fc = canvasRef.current
      if (!fc) return
      // 数据工具：点击对象 → 修改该对象数据
      if (t === 'data') {
        const did = (e.target as any)?.dataId
        if (did && !String(did).startsWith('__')) {
          toolObjClickRef.current?.(String(did))
        }
        return
      }
      // 点击在已有对象上时不启动拖拽绘制
      if (e.target && !String((e.target as any).dataId ?? '').startsWith('__')) return
      const pt = fc.getScenePoint(e.e)
      // 线条工具直接画横线/竖线、斜线工具直接画任意方向线段（都不显示拖拽框）；
      // 图形工具预览选中的形状轮廓；其余创建工具仍用半透明预览矩形。
      const shape = createShapeRef.current
      let preview: fabric.Object
      if (toolRef.current === 'line' || toolRef.current === 'diagonal') {
        preview = new fabric.Line([pt.x, pt.y, pt.x, pt.y], {
          stroke: '#1E90FF',
          strokeWidth: 1,
          strokeDashArray: [4, 3],
          selectable: false,
          evented: false
        })
      } else if (toolRef.current === 'rect' && shape && shape !== 'rect') {
        preview = makeShapePreview(shape, pt.x, pt.y, 1, 1)
      } else {
        preview = new fabric.Rect({
          left: pt.x,
          top: pt.y,
          width: 1,
          height: 1,
          // fabric 7 的对象默认原点是 center；这里必须显式用左上角，
          // 否则虚线框会以拖拽起点为中心、整体偏出半个框。
          originX: 'left',
          originY: 'top',
          fill: 'rgba(30,144,255,0.12)',
          stroke: '#1E90FF',
          strokeWidth: 1,
          strokeDashArray: [4, 3],
          selectable: false,
          evented: false
        })
      }
      fc.add(preview)
      dragRef.current = { active: true, startX: pt.x, startY: pt.y, tool: toolRef.current ?? '', preview }
    })

    canvas.on('mouse:move', (e: any) => {
      // 拖拽绘制预览更新
      const drag = dragRef.current
      if (drag.active && drag.preview) {
        const fc = canvasRef.current
        if (fc) {
          const pt = fc.getScenePoint(e.e)
          if (drag.preview.type === 'line') {
            // 线条工具只出横线或竖线：按拖拽主方向吸附；斜线工具跟随鼠标画任意方向。
            const line = drag.preview as fabric.Line
            if (drag.tool === 'line') {
              if (Math.abs(pt.x - drag.startX) >= Math.abs(pt.y - drag.startY)) {
                line.set({ x1: drag.startX, y1: drag.startY, x2: pt.x, y2: drag.startY })
              } else {
                line.set({ x1: drag.startX, y1: drag.startY, x2: drag.startX, y2: pt.y })
              }
            } else {
              line.set({ x1: drag.startX, y1: drag.startY, x2: pt.x, y2: pt.y })
            }
            line.setCoords()
          } else if (drag.tool === 'rect' && createShapeRef.current && createShapeRef.current !== 'rect') {
            // 图形预览随拖拽框重画（形状轮廓按当前宽高生成）。
            const left = Math.min(drag.startX, pt.x)
            const top = Math.min(drag.startY, pt.y)
            const w = Math.abs(pt.x - drag.startX)
            const h = Math.abs(pt.y - drag.startY)
            const next = makeShapePreview(createShapeRef.current, left, top, Math.max(w, 1), Math.max(h, 1))
            fc.remove(drag.preview)
            fc.add(next)
            drag.preview = next
          } else {
            const left = Math.min(drag.startX, pt.x)
            const top = Math.min(drag.startY, pt.y)
            const w = Math.abs(pt.x - drag.startX)
            const h = Math.abs(pt.y - drag.startY)
            drag.preview.set({ left, top, width: Math.max(w, 1), height: Math.max(h, 1) })
          }
          fc.requestRenderAll()
        }
      }
      // 鼠标坐标回调
      const fn = mouseRef.current
      if (!fn) return
      const fc = canvasRef.current
      if (!fc) return
      const pt = fc.getScenePoint(e.e)
      fn(+(pt.x / scale).toFixed(2), +(pt.y / scale).toFixed(2))
    })

    canvas.on('mouse:up', (e: any) => {
      const downPoint = pointerDownRef.current
      pointerDownRef.current = null
      // Ctrl+拖拽复制：被拖走的对象留在落点，原位置补一份副本。
      const ctrlDrag = ctrlDragRef.current
      const ctrlMoved = ctrlDragMovedRef.current
      if (ctrlDrag) {
        ctrlDragRef.current = null
        ctrlDragMovedRef.current = false
        // 松手时的 onModified 已经把「别全量重建」的开关打开，这次复制和它落在
        // 同一批 React 更新里；重绘 effect 会在那个分支里增量补出新副本，
        // 不做 fc.clear() 全量重建，所以不会闪。
        if (ctrlMoved) ctrlDragDuplicateRef.current?.(ctrlDrag.ids, ctrlDrag.positions)
        // 副本由 duplicateAt 落到同一坐标上，影子这时候才撤，中间不会闪空。
        ctrlGhostTokenRef.current++
        clearCtrlGhosts()
      }
      // 多选成员上 Ctrl+单击（没拖动）：恢复 Fabric 原本的「取消该成员选中」。
      const ctrlToggle = ctrlToggleRef.current
      ctrlToggleRef.current = null
      if (ctrlToggle && !ctrlMoved) {
        const activeObject = canvas.getActiveObject()
        if (activeObject instanceof fabric.ActiveSelection) {
          activeObject.remove(ctrlToggle)
          if (activeObject.size() === 1) {
            // 组里只剩一个时，Fabric 的 setActiveObject 会因为前后 getActiveObjects()
            // 相同而不派发 selection 事件；先丢弃整组再选中剩下的那个。
            const remaining = activeObject.item(0)
            canvas.discardActiveObject()
            canvas.setActiveObject(remaining)
          } else {
            canvas.fire('selection:updated', {
              selected: activeObject.getObjects(),
              deselected: [ctrlToggle]
            })
            canvas.requestRenderAll()
          }
        }
      }
      if (shiftClearTarget) {
        shiftClearTarget = null
        canvas.discardActiveObject()
        canvas.requestRenderAll()
      }
      if (collapseClickTarget && collapseClickStart) {
        const target = collapseClickTarget
        const start = collapseClickStart
        collapseClickTarget = null
        collapseClickStart = null
        const dx = Number(e.e?.clientX ?? 0) - start.x
        const dy = Number(e.e?.clientY ?? 0) - start.y
        // 只有“点一下”才收敛；拖动整组时保持多选。
        if (dx * dx + dy * dy <= 9) {
          canvas.discardActiveObject()
          canvas.setActiveObject(target)
          applySelectionHandles({ selected: [target] })
          const id = String((target as fabric.Object & { dataId?: string }).dataId ?? '')
          lastFabricSelectRef.current = id
          selectRef.current(id)
          canvas.requestRenderAll()
        }
      }
      // 时间数据源文本：每次点击（含已选中后再次点击）按当前时间重绘；拖动不在这里处理。
      if (toolRef.current === 'select' && downPoint) {
        const dx = Number(e.e?.clientX ?? 0) - downPoint.x
        const dy = Number(e.e?.clientY ?? 0) - downPoint.y
        if (dx * dx + dy * dy <= 9) {
          const ids = canvas.getActiveObjects()
            .map((obj: any) => String(obj.dataId ?? ''))
            .filter((id: string) => id && !id.startsWith('__'))
          if (ids.length) refreshLiveTimeObjectsRef.current?.(ids)
        }
      }
      const drag = dragRef.current
      if (!drag.active) return
      dragRef.current = { active: false, startX: 0, startY: 0, tool: '', preview: null }
      const fc = canvasRef.current
      if (drag.preview && fc) fc.remove(drag.preview)
      if (!fc) return
      const fn = createRef.current
      const fnRect = createRectRef.current
      const t = toolRef.current
      if (!t || t === 'select') return
      const pt = fc.getScenePoint(e.e)
      const mmX = +(Math.min(drag.startX, pt.x) / scale).toFixed(2)
      const mmY = +(Math.min(drag.startY, pt.y) / scale).toFixed(2)
      const mmW = +(Math.abs(pt.x - drag.startX) / scale).toFixed(2)
      const mmH = +(Math.abs(pt.y - drag.startY) / scale).toFixed(2)
      // 拖拽方向：帮助 label_object_create_drag.html 的「一个点拉到另一个点」语义——
      // 斜线要沿拖拽方向绘制（右下/左上为一组，右上/左下为另一组），故把方向一并交给创建逻辑。
      const dir = { fromLeft: pt.x >= drag.startX, fromTop: pt.y >= drag.startY }
      // 宽高 < 2mm 视为单击，创建默认大小对象
      if (mmW < 2 && mmH < 2) {
        if (fn) fn(t, mmX, mmY)
      } else {
        if (fnRect) fnRect(t, mmX, mmY, Math.max(mmW, 0.5), Math.max(mmH, 0.5), dir)
        else if (fn) fn(t, mmX, mmY)
      }
    })

    canvas.on('object:modified', onModified)
    canvas.on('selection:created', (e: any) => {
      applySelectionHandles(e)
      const active = activeSelectionObjects(e)
      if (active[0]) publishFabricTransform(active[0])
      // 记录「这次模型选中的变更来自画布本身」，下方 selectedId 同步 effect 据此跳过，
      // 以免把 Shift 多选（activeSelection）覆盖成单选。
      lastFabricSelectRef.current = (active[0] as any)?.dataId ?? null
      const accepted = selectRef.current((active[0] as any)?.dataId ?? null)
      // 非打印对象在「不选中非打印对象」开启时不可选中（帮助 config_general.html）：
      // 立即丢弃 Fabric 的临时选中，保持它只作为背景显示。
      if (accepted === null && (active[0] as any)?.dataId) { canvas.discardActiveObject(); canvas.requestRenderAll() }
    })
    canvas.on('selection:updated', (e: any) => {
      applySelectionHandles(e)
      const active = activeSelectionObjects(e)
      if (active[0]) publishFabricTransform(active[0])
      lastFabricSelectRef.current = (active[0] as any)?.dataId ?? null
      const accepted = selectRef.current((active[0] as any)?.dataId ?? null)
      // 非打印对象在「不选中非打印对象」开启时不可选中（帮助 config_general.html）：
      // 立即丢弃 Fabric 的临时选中，保持它只作为背景显示。
      if (accepted === null && (active[0] as any)?.dataId) { canvas.discardActiveObject(); canvas.requestRenderAll() }
    })
    canvas.on('selection:cleared', () => {
      // 全量重建内部的 clear() 会触发本事件，不能借此清掉模型选中态（见下方重建 effect）。
      if (rebuildingRef.current) return
      resetSelectionHandles()
      rootRef.current?.removeAttribute('data-active-fabric-transform')
      rootRef.current?.removeAttribute('data-active-fabric-selection')
      lastFabricSelectRef.current = null
      selectRef.current(null)
      syncCanvasOverlays(canvas)
    })

    // Double-clicking should use the logical object frame, not only the
    // rendered glyph bounds. Text objects are intentionally rendered from
    // their content width while the document stores a resizable text frame;
    // 原版 treats both as the same clickable object. This also makes a
    // double-click at a frame corner reliable after an object is created.
    const pointInModelFrame = (object: LabelObject, pt: { x: number; y: number }) => {
      const width = Math.max(0.1, object.w) * scale
      const height = Math.max(0.1, object.h) * scale
      const centerX = (object.type === 'group' ? object.x : object.x + object.w / 2) * scale
      const centerY = (object.type === 'group' ? object.y : object.y + object.h / 2) * scale
      const angle = ((object.rotation ?? 0) * Math.PI) / 180
      const dx = pt.x - centerX
      const dy = pt.y - centerY
      const localX = Math.cos(angle) * dx + Math.sin(angle) * dy
      const localY = -Math.sin(angle) * dx + Math.cos(angle) * dy
      const tolerance = object.type === 'line' ? Math.max(4, object.strokeWidth * scale + 4) : 0
      return Math.abs(localX) <= width / 2 + tolerance && Math.abs(localY) <= height / 2 + tolerance
    }

    const findModelObjectById = (objects: LabelObject[], id: string): LabelObject | undefined => {
      for (const object of objects) {
        if (object.id === id) return object
        if (object.type === 'group') {
          const nested = findModelObjectById(object.children, id)
          if (nested) return nested
        }
      }
      return undefined
    }

    const fabricObjectAtScenePoint = (obj: any, pt: { x: number; y: number }) => {
      // 单行文字等对象用 getCoords 扩展了命中区（溢出模型框的字形），优先用 Fabric 自己的多边形判定。
      if (typeof obj?.containsPoint === 'function' && obj.containsPoint(pt)) return true
      const center = obj.getCenterPoint?.()
      if (!center) return false
      const width = Math.max(0.1, Number(obj.getScaledWidth?.() ?? obj.width ?? 0))
      const height = Math.max(0.1, Number(obj.getScaledHeight?.() ?? obj.height ?? 0))
      const angle = ((Number(obj.angle ?? 0) % 360) * Math.PI) / 180
      const dx = pt.x - center.x
      const dy = pt.y - center.y
      const localX = Math.cos(angle) * dx + Math.sin(angle) * dy
      const localY = -Math.sin(angle) * dx + Math.cos(angle) * dy
      const tolerance = obj.type === 'line' ? Math.max(4, Number(obj.strokeWidth ?? 0) + 4) : 0
      return Math.abs(localX) <= width / 2 + tolerance && Math.abs(localY) <= height / 2 + tolerance
    }

    // All manual hit tests consume scene pixels. Fabric's getBoundingRect()
    // is affected by its viewport transform in some versions, so comparing it
    // with scenePointer() would mix viewport pixels and scene pixels whenever
    // the editor is zoomed or scrolled. Resolve document objects with the
    // model frame first; for transient Fabric objects (for example a test
    // harness object) use Fabric's scene-plane center and scaled dimensions,
    // never its viewport bounding rectangle.
    const hitTest = (obj: any, pt: { x: number; y: number }) => {
      const id = typeof obj?.dataId === 'string' ? obj.dataId : ''
      if (!id || id.startsWith('__')) return false
      const model = findModelObjectById(docRef.current.objects, id)
      if (!model) return fabricObjectAtScenePoint(obj, pt)
      if (pointInModelFrame(model, pt)) return true
      // 条码的可见码区可能因显式 X 尺寸或人读文字超出对象框；文字也可能
      // 从内容宽度渲染而超出可调整的对象框。双击这些可见部分仍应打开对象属性，
      // 不能落进「空白双击 → 标签格式设置」。
      return (model.type === 'barcode' || model.type === 'text') && fabricObjectAtScenePoint(obj, pt)
    }

    const modelObjectAt = (pt: { x: number; y: number }, includeChild: boolean): string | null => {
      const visit = (object: LabelObject): string | null => {
        if (!isObjectVisible(doc, object) || !pointInModelFrame(object, pt)) return null
        if (includeChild && object.type === 'group') {
          for (let index = object.children.length - 1; index >= 0; index -= 1) {
            const child = visit(object.children[index])
            if (child) return child
          }
        }
        return object.id
      }
      for (let index = docRef.current.objects.length - 1; index >= 0; index -= 1) {
        const id = visit(docRef.current.objects[index])
        if (id) return id
      }
      return null
    }

    // 同一次双击可能同时触发 DOM 与 Fabric 两条路径：按 id + 时间去重
    let lastDoubleClick = { id: '', at: 0 }
    const fireDoubleClick = (id: string): void => {
      const now = Date.now()
      if (lastDoubleClick.id === id && now - lastDoubleClick.at < 400) return
      lastDoubleClick = { id, at: now }
      if (!selectRef.current(id)) return
      dblClickRef.current?.(id)
    }

    // 空白区域双击：DOM 与 Fabric 两条路径也会各触发一次，用独立时间去重。
    // 只在选取工具下生效，避免用绘制工具连续点击时误开「标签格式设置」。
    let lastBlankDoubleClickAt = 0
    const fireBlankDoubleClick = (): void => {
      if (toolRef.current !== 'select') return
      const now = Date.now()
      if (now - lastBlankDoubleClickAt < 400) return
      lastBlankDoubleClickAt = now
      blankDblClickRef.current?.()
    }

    // ---- 双击对象 → 属性（DOM 级可靠触发）----
    const doubleClickHit = (ev: MouseEvent | TouchEvent) => {
      const pt = scenePointer(ev)
      const allObjs = canvas.getObjects()
      const modelId = modelObjectAt(pt, ev.altKey)
      let target = modelId
        ? findFabricObjectById(allObjs, modelId)?.root
        : undefined
      if (!target) {
        for (let i = allObjs.length - 1; i >= 0; i -= 1) {
          const obj = allObjs[i]
          const id = (obj as any).dataId
          if (!id || String(id).startsWith('__') || (obj as any).selectable === false) continue
          if (hitTest(obj, pt)) {
            target = obj
            break
          }
        }
      }
      const id = modelId ?? (target as any)?.dataId
      return { target, id: id && !String(id).startsWith('__') ? String(id) : null }
    }

    const openHitProperties = ({ target, id }: ReturnType<typeof doubleClickHit>) => {
      const fc = canvasRef.current
      if (!fc || !id) return
      // Missing images can still be selected by their model frame.
      if (!target) {
        fireDoubleClick(id)
        return
      }
      // The dialog is opened from the same selection state as the property
      // command. Keeping Fabric selected prevents the modal close action from
      // visually losing the object that was just edited.
      const active = fc.getActiveObject()
      if (active !== target) {
        fc.discardActiveObject()
        fc.setActiveObject(target)
        fc.requestRenderAll()
      }
      fireDoubleClick(id)
    }

    const onDblClickDom = (ev: MouseEvent) => {
      const hit = doubleClickHit(ev)
      if (hit.id) openHitProperties(hit)
      else fireBlankDoubleClick()
    }
    const root = rootRef.current
    root?.addEventListener('dblclick', onDblClickDom)

    // Fabric may suppress the compatibility mouse events after a touch.
    // Observe the gesture without taking over Fabric's drag/selection handlers.
    const surface = canvas.upperCanvasEl
    type Tap = { x: number; y: number; at: number; id: string }
    let contact: Tap | null = null
    let previousTap: Tap | null = null
    const resetTaps = () => { contact = previousTap = null }
    const touchStart = (ev: TouchEvent) => {
      if (ev.touches.length !== 1 || toolRef.current !== 'select') return resetTaps()
      const { id } = doubleClickHit(ev)
      if (!id || findModelObjectById(docRef.current.objects, id)?.type !== 'text') return resetTaps()
      contact = { ...eventClientPoint(ev), at: ev.timeStamp, id }
    }
    const touchMove = (ev: TouchEvent) => {
      if (!contact) return
      const point = eventClientPoint(ev)
      if (ev.touches.length > 1 || Math.hypot(point.x - contact.x, point.y - contact.y) > 10) resetTaps()
    }
    const touchEnd = (ev: TouchEvent) => {
      const tap = contact
      contact = null
      if (!tap || ev.touches.length || toolRef.current !== 'select' || ev.timeStamp - tap.at > 350) return resetTaps()
      const point = eventClientPoint(ev)
      if (Math.hypot(point.x - tap.x, point.y - tap.y) > 10) return resetTaps()
      const hit = doubleClickHit(ev)
      if (hit.id !== tap.id) return resetTaps()
      if (previousTap?.id === tap.id && ev.timeStamp - previousTap.at <= 400 &&
          Math.hypot(tap.x - previousTap.x, tap.y - previousTap.y) <= 24) {
        resetTaps()
        openHitProperties(hit)
      } else {
        previousTap = { ...tap, at: ev.timeStamp }
      }
    }
    surface.addEventListener('touchstart', touchStart, { passive: true })
    surface.addEventListener('touchmove', touchMove, { passive: true })
    surface.addEventListener('touchend', touchEnd, { passive: true })
    surface.addEventListener('touchcancel', resetTaps, { passive: true })

    // ---- 双击的 Fabric 侧兜底 ----
    // 多行文本是 fabric 的 Textbox（继承 IText）：即使关掉了就地编辑，它仍会吃掉
    // 鼠标事件，DOM 层的 dblclick 不一定到达。这里用 fabric 自己的 double-click
    // 事件补一条路径，两个来源共用下面的去重（同一次手势只打开一次属性）。
    const onDblClickFabric = (options: any) => {
      const id = options?.target?.dataId
      if (!id || String(id).startsWith('__')) {
        // 被忽略的临时对象（纸张轮廓、控件等）不当作空白双击。
        if (options?.target) return
        // Fabric 没命中时再按模型框确认一次：缺图/云图未下载的图片仍属于某个对象，
        // 不能因为画布上没有对应 Fabric 对象就打开标签格式。
        const event = options?.e as MouseEvent | undefined
        const modelId = event
          ? modelObjectAt(scenePointer(event), Boolean((event as { altKey?: boolean }).altKey))
          : null
        if (modelId && !modelId.startsWith('__')) {
          fireDoubleClick(modelId)
          return
        }
        fireBlankDoubleClick()
        return
      }
      fireDoubleClick(String(id))
    }
    canvas.on('mouse:dblclick', onDblClickFabric)

    // ---- 右键菜单（使用 Fabric 原生 contextmenu 事件） ----
    // Fabric 会在这里完成一次对象命中，并把 target / subTargets 传给事件。
    // 直接订阅 Fabric 事件可以覆盖空白画布与对象右键，不依赖 DOM 冒泡顺序，
    // 也不会被 Fabric 默认的 stopContextMenu 提前截断。
    const onContextMenuFabric = (options: any) => {
      const ev = options?.e as MouseEvent | undefined
      const fc = canvasRef.current
      if (!fc || !ev) return
      ev.preventDefault()
      ev.stopPropagation()
      const pt = scenePointer(ev)
      let target: fabric.Object | null = options?.target ?? null
      const targetId = target ? (target as any).dataId : undefined
      if (!targetId || String(targetId).startsWith('__') || (target as any)?.selectable === false) target = null
      // Fabric 对空心图形的内部空白会返回对象本身，继续用统一的包围盒/边框规则校正。
      if (target && !hitTest(target, pt)) target = null
      // 兜底命中：保证嵌套对象、Fabric 版本差异以及旋转标签下仍能右键选中。
      if (!target) {
        const allObjs = fc.getObjects()
        for (let i = allObjs.length - 1; i >= 0; i--) {
          const obj = allObjs[i]
          const id = (obj as any).dataId
          if (!id || String(id).startsWith('__') || (obj as any).selectable === false) continue
          if (hitTest(obj, pt)) {
            target = obj
            break
          }
        }
      }
      if (target) {
        const id = (target as any).dataId
        const active = fc.getActiveObject()
        // Fabric 7 的 ActiveSelection 实例 type 是 "ActiveSelection"（首字母大写），
        // 不能用小写字符串判断；否则右键多选中的任一对象会把多选缩成单选。
        const isInSelection = active instanceof fabric.ActiveSelection
          ? active.getObjects().some((o: any) => o.dataId === id)
          : (active as any)?.dataId === id
        if (!isInSelection) {
          fc.discardActiveObject()
          fc.setActiveObject(target)
          fc.requestRenderAll()
        }
      }
      // 右键未命中对象 → 画布菜单（无选中，对象项禁用，与原版一致）
      const activeObjs = target ? fc.getActiveObjects().filter((x: any) => !String(x.dataId).startsWith('__')) : []
      contextMenuRef.current?.(ev.clientX, ev.clientY, activeObjs.length > 0, activeObjs.length)
    }
    canvas.on('contextmenu', onContextMenuFabric)

    readyRef.current?.(canvas)

    return () => {
      canvas.off('contextmenu', onContextMenuFabric)
      root?.removeEventListener('dblclick', onDblClickDom)
      surface.removeEventListener('touchstart', touchStart)
      surface.removeEventListener('touchmove', touchMove)
      surface.removeEventListener('touchend', touchEnd)
      surface.removeEventListener('touchcancel', resetTaps)
      canvas.off('mouse:dblclick', onDblClickFabric)
      canvas.dispose()
      canvasRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // 缩放 / 视图留白
  useEffect(() => {
    applyZoom()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoom, doc.widthMm, doc.heightMm, showOutsideLabel, viewportWidthPx, viewportHeightPx])

  // 工具模式：非选择工具时禁用选中、显示十字光标
  useEffect(() => {
    const fc = canvasRef.current
    if (!fc) return
    const drawing = tool !== 'select'
    fc.selection = !drawing
    fc.defaultCursor = drawing ? 'crosshair' : 'default'
    // 绘制工具下鼠标经过已有对象时也保持十字光标（fabric 默认会切到 hoverCursor='move'，
    // 用户会以为「没有指针」）。选择工具恢复 move 以提示可拖动。
    fc.hoverCursor = drawing ? 'crosshair' : 'move'
    if (drawing) {
      fc.discardActiveObject()
      fc.requestRenderAll()
    }
  }, [tool])

  // 依据文档重绘
  useEffect(() => {
    const fc = canvasRef.current
    const el = canvasElRef.current
    if (!fc || !el) return
    let cancelled = false
    const editorNow = Date.now()
    const editorCtx = { labelIndex: 1, recordIndex, copy: 1, count: 1, totalLabels: 1, title: doc.name, printerName: '', datasets: doc.datasets ?? {}, sharedVars: {}, keyboardValues, previewKeyboard: true, allowScript, activeDataset: datasetName || undefined, now: editorNow }
    // 对符合条件的小字，编辑器使用 GDI 返回的排版信息。
    const nativeTextPage = flattenObjects(doc.objects).some((o) =>
      o.type === 'text' && o.fontSize <= NATIVE_TEXT_SMALL_MM && nativeTextApplies(o, resolveObjectText(o, editorCtx))
    )
    const buildObject = async (o: LabelObject) => {
      // 条码在画布上也用矢量（Path2D 现画）：位图条码只有 8 px/mm，放大后就糊了。
      const renderObject = isObjectLocked(doc, o) ? { ...o, locked: true } : o
      const ctx = usesLiveTimeSource(o) ? { ...editorCtx, now: Date.now() } : editorCtx
      const obj = await makeObject(renderObject, scale, {
        colorTable: doc.colorIndexTable, ctx, printer: doc.printer,
        vectorBarcodes: 'canvas', nativeText: nativeTextPage,
        nativeTextDpi: doc.printer?.dpi && doc.printer.dpi > 0 ? doc.printer.dpi : 203
      })
      if (obj) (obj as any).dataId = o.id
      if (obj && lockedObjectIdsRef.current.has(o.id)) obj.set({ selectable: false, evented: false, hoverCursor: 'default' })
      return obj
    }
    const realId = (obj: fabric.Object) => {
      const id = String((obj as any).dataId ?? '')
      return id && !id.startsWith('__') ? id : ''
    }
    /**
     * 越界提示按**实际渲染包围盒**算，而不是模型框：
     * 文字内容变长、或新建时被收进标签但字形仍溢出时，模型框可能还在标签内，
     * 只按模型框画红虚线就会「看起来出了画布却没有提示」。
     *
     * 容差 0.05mm：新建对象会被 `clampObjectToLabel` 正好贴着标签边（如 40mm 标签上
     * 的 22.86mm 条码落在 x=17.14），渲染框按实测字宽/条宽可能再多出约 0.01mm；
     * 这是亚像素取整，203dpi 下一个点也有 0.125mm，不能当成越界报红框。
     */
    const publishOutOfBounds = () => {
      if (cancelled) return
      const boxes: Array<{ id: string; x: number; y: number; w: number; h: number }> = []
      for (const obj of fc.getObjects()) {
        const id = realId(obj)
        if (!id) continue
        const model = doc.objects.find((item) => item.id === id)
        if (model && !isObjectVisible(doc, model)) continue
        const rect = obj.getBoundingRect()
        const box = { id, x: rect.left / scale, y: rect.top / scale, w: rect.width / scale, h: rect.height / scale }
        const t = LABEL_EDGE_TOLERANCE_MM
        if (box.x < -t || box.y < -t || box.x + box.w > doc.widthMm + t || box.y + box.h > doc.heightMm + t) {
          boxes.push(box)
        }
      }
      setRenderedOutOfBounds(boxes)
      onOutOfBoundsChangeRef.current?.(boxes)
    }
    /**
     * 拖动/缩放结束（onModified）后的增量对账：只补画布上还缺的对象、删掉文档里
     * 已经没了的对象，**不走全量 fc.clear() 重建**。
     *
     * 原来这里直接 return（画布已是最新），但 Ctrl+拖拽复制会在同一批更新里多出
     * 一个对象，全量重建会让画布空一两帧、对象被逐个重新渲染 —— 松手时那一闪就是它。
     */
    const reconcile = async (stale: Set<string>) => {
      const keepSelection = selectionIdsToRestore(activeSelectionIds(fc.getActiveObjects()), selectedRef.current)
      const live = new Map<string, fabric.Object>()
      for (const obj of fc.getObjects()) {
        const id = realId(obj)
        if (id) live.set(id, obj)
      }
      /** 移除对象会同步触发 selection:cleared；增量对账期间不能让这次事件清掉模型选中态，
       *  否则恢复选中后，React 用中间态的 selectedId=null 再 discard 一次（松手就掉选）。 */
      const removeQuietly = (obj: fabric.Object) => {
        rebuildingRef.current = true
        try { fc.remove(obj) } finally { rebuildingRef.current = false }
      }
      const ordered = orderedObjects(doc)
      const wanted = new Set(ordered.filter((o) => isObjectVisible(doc, o)).map((o) => o.id))
      let changed = false
      for (const [id, obj] of live) {
        if (!wanted.has(id)) { removeQuietly(obj); live.delete(id); changed = true }
      }
      for (const o of ordered) {
        if (cancelled || !isObjectVisible(doc, o)) continue
        const existing = live.get(o.id)
        // 尺寸变过的对象必须重画：拖动时 fabric 是整张拉伸，重画才能让供人识读字符回到正常比例。
        if (existing && !stale.has(o.id)) continue
        if (existing) { removeQuietly(existing); live.delete(o.id) }
        try {
          const obj = await buildObject(o)
          if (obj && !cancelled) { fc.add(obj); changed = true }
        } catch (err) {
          console.error('对象渲染失败', o.id, err)
        }
      }
      if (changed) {
        rootRef.current?.setAttribute('data-rendered-object-types', fc.getObjects().filter(realId).map((obj) => obj.type).join(','))
        // 重画会换掉 fabric 对象，整组选中要按 id 找回来，否则松手就掉选。
        if (keepSelection.length) restoreFabricSelection(fc, keepSelection)
        syncCanvasOverlays(fc)
        fc.requestRenderAll()
      }
      publishOutOfBounds()
    }
    const refreshLiveTimeObjects = (ids: string[]) => {
      const stale = new Set(ids.filter((id) => {
        const model = findObjectById(doc.objects, id)
        return Boolean(model && usesLiveTimeSource(model))
      }))
      if (stale.size) void reconcile(stale)
    }
    refreshLiveTimeObjectsRef.current = refreshLiveTimeObjects
    // 拖动/缩放结束产生的 doc 更新：就地增量对账，不做全量重建
    if (suppressRedrawRef.current) {
      suppressRedrawRef.current = false
      const stale = staleBoxRef.current
      staleBoxRef.current = new Set()
      void reconcile(stale)
      return () => { cancelled = true }
    }
    const W = Math.round(doc.widthMm * scale)
    const H = Math.round(doc.heightMm * scale)
    applyZoom()

    // 全量重建会先 fc.clear()，而 clear() 会触发 fabric 的 selection:cleared。
    // 若让该事件照常执行，它会 selectRef.current(null) 把模型的选中态清掉，
    // 此时本 effect 末尾的恢复逻辑读到的已是 null —— 表现为「用格式栏改一下字体/粗体，
    // 对象就掉选，属性面板与格式栏立刻变空」。这是 B-05 所见即所得编辑闭环的硬伤。
    // 因此：重建窗口内屏蔽该事件，并在 clear() 之前先把选中 id 取出来。
    // 先按 id 记下整组选中：clear() 之后 fabric 的活动对象就不存在了。
    const pendingSelection = selectionRequestRef.current && selectionRequestRef.current.token !== selectionRequestConsumedRef.current
      ? selectionRequestRef.current
      : null
    const requestedSelection = pendingSelection
      ? [...new Set(pendingSelection.ids.filter((id) => id !== '' && !id.startsWith('__')))]
      : []
    const keepSelection = requestedSelection.length
      ? requestedSelection
      : selectionIdsToRestore(activeSelectionIds(fc.getActiveObjects()), selectedRef.current)
    rebuildingRef.current = true
    try {
      fc.clear()
    } finally {
      rebuildingRef.current = false
    }
    // Fabric 7 defaults to a centre origin. Paper coordinates are top-left based.
    // 帮助 label_page_page.html：标签纸颜色只在编辑时显示，因此只作用于编辑器底面，不进入打印场景。
    const bg = new fabric.Rect({ left: 0, top: 0, originX: 'left', originY: 'top', width: W, height: H, strokeWidth: 0, fill: normalizeLabelColor(doc.layout?.labelColor), selectable: false, evented: false })
    ;(bg as any).dataId = '__bg__'
    fc.add(bg)
    for (let gx = 5; gx <= doc.widthMm; gx += 5) {
      if (showGrid) {
        const l = new fabric.Line([gx * scale, 0, gx * scale, H], { stroke: '#E4E3DD', strokeWidth: 1, selectable: false, evented: false })
        ;(l as any).dataId = '__grid__'
        fc.add(l)
      }
    }
    for (let gy = 5; gy <= doc.heightMm; gy += 5) {
      if (showGrid) {
        const l = new fabric.Line([0, gy * scale, W, gy * scale], { stroke: '#E4E3DD', strokeWidth: 1, selectable: false, evented: false })
        ;(l as any).dataId = '__grid__'
        fc.add(l)
      }
    }

    const objects: fabric.Object[] = []
    const run = async () => {
      for (const o of orderedObjects(doc)) {
        if (cancelled) return
        if (!isObjectVisible(doc, o)) continue
        try {
          const obj = await buildObject(o)
          if (obj) objects.push(obj)
        } catch (err) {
          console.error('对象渲染失败', o.id, err)
        }
      }
      if (cancelled) return
      for (const obj of objects) fc.add(obj)
      // Expose the materialized Fabric kinds for CDP smoke checks. This is
      // derived from the same objects used for the visible canvas, so it also
      // catches shape-model/render mismatches without adding editor UI.
      rootRef.current?.setAttribute('data-rendered-object-types', objects.map((obj) => obj.type).join(','))
      if (keepSelection.length) {
        // Fabric keeps group children in the group's coordinate system. It
        // cannot always expose a nested child as the active top-level target,
        // but restoreFabricSelection() still focuses the owning root.
        restoreFabricSelection(fc, keepSelection)
      }
      if (pendingSelection) selectionRequestConsumedRef.current = pendingSelection.token
      syncCanvasOverlays(fc)
      fc.requestRenderAll()
      publishOutOfBounds()
    }
    run()
    return () => {
      cancelled = true
      if (refreshLiveTimeObjectsRef.current === refreshLiveTimeObjects) refreshLiveTimeObjectsRef.current = null
    }
  }, [allowScript, datasetName, doc, keyboardValues, recordIndex, showGrid, lockedObjectIdsKey])

  // 外部入口（图层窗体、排列菜单、标签页切换、Ctrl+A 菜单路径等）改变模型选中集时，
  // 把 Fabric 的活动对象同步过来。原版没有「图层选中 ≠ 画布选中」这层分裂，
  // 而排列/对齐命令读的是 Fabric 的 getActiveObjects()——不同步就会出现
  // 「点了图层行，对齐却作用在画布上残留的旧选中集」。画布自身的选中由
  // selection:created/updated 上报，靠 lastFabricSelectRef 区分来源，不会被本 effect 覆盖。
  useEffect(() => {
    const fc = canvasRef.current
    if (!fc) return
    if (selectedId !== lastFabricSelectRef.current) {
      lastFabricSelectRef.current = selectedId
      const currentIds = fc
        .getActiveObjects()
        .filter((object: any) => !String(object.dataId ?? '').startsWith('__'))
        .map((object: any) => String(object.dataId))
      if (selectedId) {
        const found = findFabricObjectById(fc.getObjects(), selectedId)
        if (found && !(currentIds.length === 1 && currentIds[0] === selectedId)) {
          fc.discardActiveObject()
          fc.setActiveObject(found.root)
          fc.requestRenderAll()
        }
      } else if (currentIds.length) {
        fc.discardActiveObject()
        fc.requestRenderAll()
      }
    }
    // 选中对象不显示附加说明；即使选中集变化但 selectedId 没变（例如 Shift 加选）也要刷新。
    syncCanvasOverlays(fc)
  }, [selectedId, doc])

  useEffect(() => {
    const fc = canvasRef.current
    if (!fc?.wrapperEl) return
    const wrapper = fc.wrapperEl
    wrapper.style.overflow = 'hidden'
    wrapper.style.clipPath = `url(#${clipId})`
  }, [clipId, showOutsideLabel])

  const renderW = Math.round(doc.widthMm * 10 * (zoom ?? 1))
  const renderH = Math.round(doc.heightMm * 10 * (zoom ?? 1))
  const paperGeometry = {
    shape: labelShape,
    cornerRadiusMm: roundRectRadiusMm(doc.widthMm, doc.heightMm, doc.layout?.cornerRadiusMm) * 10 * (zoom ?? 1),
    innerDiameterMm: (doc.layout?.innerDiameterMm ?? (labelShape === 'disc' ? 15 : 0)) * 10 * (zoom ?? 1),
    // 孔形必须一起带给 paperPath（否则编辑器裁的是圆孔、文档里存的矩形孔对不上）
    innerShape: doc.layout?.innerShape,
    // 双联中缝：与打印共用同一条 paperPath 规则，编辑器和输出裁的是同一条带。
    jointWidthMm: (doc.layout?.jointWidthMm ?? 0) * 10 * (zoom ?? 1),
    jointOrientation: doc.layout?.jointOrientation
  } as const
  const outlinePath = paperPath(doc.widthMm, doc.heightMm, { ...doc.layout, shape: labelShape })
  const jointWidthPx = (doc.layout?.jointWidthMm ?? 0) * 10 * (zoom ?? 1)
  const jointHorizontal = doc.layout?.jointOrientation === 'horizontal'
  // 越界提示（020 现场）：内容超出标签时，画布边界会把超出部分静默裁掉，
  // 很容易误以为"比例不对"。红虚线框按画布上实际渲染的包围盒画（见 publishOutOfBounds）。
  const clipPath = paperPath(renderW, renderH, paperGeometry)
  // 视图选项「显示标签外内容」：画布四周加留白；关闭时尺寸与裁剪完全沿用原行为。
  const viewport = computeEditorViewport({
    paperWidthPx: renderW,
    paperHeightPx: renderH,
    zoom: zoom ?? 1,
    marginMm: OUTSIDE_LABEL_MARGIN_MM,
    showOutside: showOutsideLabel,
    viewportWidthPx,
    viewportHeightPx
  })
  const marginX = viewport.paperX
  const marginY = viewport.paperY
  /** 纸张描边/中缝/越界框的坐标仍以纸张为原点，开启留白时整体平移。 */
  const paperOffsetTransform = marginX > 0 || marginY > 0 ? `translate(${marginX} ${marginY}) ` : ''

  return (
    <div
      ref={rootRef}
      data-testid="label-editor-view"
      data-show-outside={showOutsideLabel ? 'true' : 'false'}
      data-outside-margin={marginX}
      data-outside-margin-y={marginY}
      data-canvas-width={viewport.canvasWidth}
      data-canvas-height={viewport.canvasHeight}
      data-paper-width={viewport.paperWidth}
      style={{
        position: 'relative',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        boxSizing: 'border-box'
      }}
    >
      <canvas ref={canvasElRef} />
      {/* Editor-only paper edge: never becomes a Fabric object or print primitive. */}
      <svg data-testid="paper-outline" aria-hidden="true" viewBox={`0 0 ${viewport.canvasWidth} ${viewport.canvasHeight}`} width={viewport.canvasWidth} height={viewport.canvasHeight} style={{ position: 'absolute', inset: 0, pointerEvents: 'none', overflow: 'visible' }}>
        <defs>
          <clipPath id={clipId} clipPathUnits="userSpaceOnUse">
            {/* 留白外环（外矩形减纸张矩形）与纸张形状取并集：只有纸张形状之外、留白之内的内容可见，
                圆角/孔洞/中缝的不可打印区域仍然被裁掉。 */}
            {(marginX > 0 || marginY > 0) && <path data-testid="paper-clip-margin" d={outsideRingPath(viewport.paperWidth, viewport.paperHeight, marginX, marginY)} fillRule="evenodd" clipRule="evenodd" />}
            <path data-testid="paper-clip-shape" d={clipPath} fillRule="evenodd" transform={marginX > 0 || marginY > 0 ? `translate(${marginX} ${marginY})` : undefined} />
          </clipPath>
        </defs>
        {/* 双联中缝：画布已被 clipPath 裁掉，这里补一块灰带，让「不可打印」在编辑器里可见。 */}
        {jointWidthPx > 0 && (
          <rect
            data-testid="paper-joint"
            x={marginX + (jointHorizontal ? 0 : renderW / 2 - jointWidthPx / 2)}
            y={marginY + (jointHorizontal ? renderH / 2 - jointWidthPx / 2 : 0)}
            width={jointHorizontal ? renderW : jointWidthPx}
            height={jointHorizontal ? jointWidthPx : renderH}
            fill="#D9D9D9"
          />
        )}
        {/* 缩放比取自**取整后的**画布尺寸，而不是原始 zoom。
            原来用 `10 * zoom`：纸张右/下边缘落在 `widthMm*10*zoom` 上，而画布框
            落在 `round(widthMm*10*zoom)` 上，两者相差最多半个像素——描边一旦跨在
            两个像素之间就被摊薄成一条灰影。125% 时 `1000×1.25=1250` 正好整数所以
            清晰，126%（实际 1.2625，1082.8→1262.5）差半个像素，边缘就糊了。 */}
        <path d={outlinePath} transform={`${paperOffsetTransform}scale(${renderW / doc.widthMm} ${renderH / doc.heightMm})`} fill="none" stroke="#000" strokeWidth="0.5" vectorEffect="non-scaling-stroke" />
        {renderedOutOfBounds.map((object) => (
          <rect
            key={`oob-${object.id}`}
            data-testid="object-out-of-bounds"
            x={marginX + object.x * (renderW / doc.widthMm)}
            y={marginY + object.y * (renderH / doc.heightMm)}
            width={object.w * (renderW / doc.widthMm)}
            height={object.h * (renderH / doc.heightMm)}
            fill="none"
            stroke="#E5484D"
            strokeWidth="1.5"
            strokeDasharray="5 3"
            vectorEffect="non-scaling-stroke"
          />
        ))}
      </svg>
    </div>
  )
}

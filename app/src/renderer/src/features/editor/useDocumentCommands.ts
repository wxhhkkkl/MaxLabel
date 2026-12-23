import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react'
import type { DataCtx, LabelDoc, LabelObject, PrinterConfig } from '../../types'
import { findObjectById, flattenObjects, isHorizontalMultilineText, isSingleLineText, removeObjectById, reorderObjectById, updateObjectById, updateObjectsById } from '../../../../shared/domain/objects'
import { updateObjectWithSharedSources } from '../../../../shared/domain/sharedSources'
import { fitTextObjectFrame } from '../../rendering/fabricObjects'
import {
  DEFAULT_LAYER_ID,
  activeLayerAfterDelete,
  addLayer,
  assignLayerDeep,
  creatableLayerId,
  deleteLayer as deleteLayerInDoc,
  duplicateLayer,
  hasDuplicateLayerName,
  moveLayer as moveLayerInDoc,
  moveObjectsToLayer,
  renameLayer as renameLayerInDoc,
  setLayerLocked,
  setLayerVisible
} from '../../../../shared/domain/layers'
import { cloneWithFreshIds, readObjectClipboard, writeObjectClipboard } from './objectClipboard'
import { readValidatedImageFile } from '../../print/imageValidation'
import { round2, uid } from '../../types'
import type { DocTab } from '../workspace/useDocumentWorkspace'
import { localizeErrorText } from '../../../../shared/i18n/errors.en-US'
import type { Language } from '../../../../shared/i18n/types'

interface Deps {
  active: string
  doc?: LabelDoc
  selectedObj: LabelObject | null
  selectedIds: () => string[]
  patchTab: (key: string, updater: (tab: DocTab) => DocTab) => void
  applyDocument: (updater: (doc: LabelDoc) => LabelDoc, options?: { coalesceKey?: string }) => void
  activeLayerId: string | null
  setActiveLayer: (id: string | null) => void
  setStatus: (status: string) => void
  tr: (key: string, params?: Record<string, string | number>) => string
  language: Language
  activeTab?: DocTab
  keyboardValues?: Record<string, string>
  allowScript?: boolean
}

/** 会改变文字排版尺寸的字段（用于判断对象框是否需要重新适配）。 */
const TEXT_LAYOUT_FIT_KEYS = [
  'source', 'subSources', 'fontFamily', 'fontSize', 'bold', 'italic', 'underline', 'strikeout',
  'fontWidthScale', 'charSpacing', 'printerFont', 'textType', 'vertical', 'format', 'substr',
  'lengthLimit', 'charTemplate', 'lineSpacing', 'lineSpacingMm'
]

/** 文字排版签名：画布拖动结束后只有这些字段变了才需要重新适配对象框。 */
function textLayoutSignature(object: LabelObject): string {
  if (object.type !== 'text') return ''
  return JSON.stringify({
    w: object.w, h: object.h, fontFamily: object.fontFamily, fontSize: object.fontSize,
    bold: object.bold, italic: object.italic, underline: object.underline, strikeout: object.strikeout,
    fontWidthScale: object.fontWidthScale, charSpacing: object.charSpacing, printerFont: object.printerFont,
    textType: object.textType, vertical: object.vertical, lineWidth: object.lineWidth, align: object.align,
    lineSpacing: object.lineSpacing, lineSpacingMm: object.lineSpacingMm,
    source: object.source, subSources: object.subSources, format: object.format, substr: object.substr,
    lengthLimit: object.lengthLimit, charTemplate: object.charTemplate
  })
}

/** 文字对象实际发生变化时，判断是否只涉及排版尺寸以外的东西（如对齐/移动）。 */
function textLayoutFieldsChanged(previous: LabelObject, current: LabelObject): boolean {
  if (previous.type !== 'text' || current.type !== 'text') return false
  if (current.vertical || current.arc || current.textType === 'circle') return false
  const keys = isHorizontalMultilineText(current)
    // 多行文本：宽度设置/拉伸也会改变折行高度。
    ? [...TEXT_LAYOUT_FIT_KEYS, 'w', 'h', 'lineWidth']
    : (isSingleLineText(current) && current.lineWidth === undefined ? TEXT_LAYOUT_FIT_KEYS : [])
  if (!keys.length) return false
  const prev = previous as unknown as Record<string, unknown>
  const next = current as unknown as Record<string, unknown>
  return keys.some((key) => JSON.stringify(prev[key]) !== JSON.stringify(next[key]))
}

function fitTextAfterPatch(
  before: LabelObject[],
  after: LabelObject[],
  ctx: DataCtx,
  printer?: PrinterConfig
): LabelObject[] {
  const beforeById = new Map(flattenObjects(before).map((object) => [object.id, object]))
  const visit = (object: LabelObject): LabelObject => {
    if (object.type === 'group') {
      const children = object.children.map(visit)
      return children.some((child, index) => child !== object.children[index]) ? ({ ...object, children } as LabelObject) : object
    }
    if (object.type !== 'text') return object
    const previous = beforeById.get(object.id)
    if (!previous || previous === object) return object
    return textLayoutFieldsChanged(previous, object) ? fitTextObjectFrame(object, ctx, printer) : object
  }
  return after.map(visit)
}

function fitTextAfterCanvasSync(
  before: LabelObject[],
  after: LabelObject[],
  ctx: DataCtx,
  printer?: PrinterConfig
): LabelObject[] {
  const beforeSignatures = new Map(
    flattenObjects(before)
      .filter((object) => object.type === 'text')
      .map((object) => [object.id, textLayoutSignature(object)])
  )
  const visit = (object: LabelObject): LabelObject => {
    if (object.type === 'group') {
      const children = object.children.map(visit)
      return children.some((child, index) => child !== object.children[index]) ? ({ ...object, children } as LabelObject) : object
    }
    if (object.type !== 'text') return object
    const previous = beforeSignatures.get(object.id)
    if (previous === undefined || previous === textLayoutSignature(object)) return object
    return fitTextObjectFrame(object, ctx, printer)
  }
  return after.map(visit)
}

/** All interactive document/object mutations share this command surface. */
export function useDocumentCommands({ active, doc, selectedObj, selectedIds, patchTab, applyDocument, activeLayerId, setActiveLayer, setStatus, tr, language, activeTab, keyboardValues, allowScript }: Deps) {
  const clipboardRef = useRef<LabelObject[]>([])
  const clipboardReadVersion = useRef(0)
  /** 连续粘贴同一份剪贴板时，每个副本比上一个再错开 1mm；剪贴板内容变化或重新复制时重置。 */
  const pasteOffsetRef = useRef<{ signature: string; count: number }>({ signature: '', count: 0 })
  const nextPasteOffset = (sources: LabelObject[]): number => {
    const signature = sources
      .map((object) => `${object.type}:${object.id}:${object.x}:${object.y}`)
      .join('|')
    if (pasteOffsetRef.current.signature !== signature) {
      pasteOffsetRef.current = { signature, count: 0 }
    }
    pasteOffsetRef.current.count += 1
    return pasteOffsetRef.current.count
  }
  const [canPaste, setCanPaste] = useState(false)

  const selectedObjects = (): LabelObject[] => {
    const ids = selectedIds()
    if (doc && ids.length) {
      const objects = ids.map((id) => findObjectById(doc.objects, id)).filter((object): object is LabelObject => Boolean(object))
      if (objects.length) return objects
    }
    return selectedObj ? [selectedObj] : []
  }

  /** 新对象归属的活动图层；隐藏/锁定时返回 null（Q4=B） */
  const newObjectLayerId = useCallback((): string | null => {
    return doc ? creatableLayerId(doc, activeLayerId) : null
  }, [doc, activeLayerId])

  /** 读系统剪贴板的 HTML 片段，用于还原 MaxLabel 自己写入的对象数据。 */
  const readClipboardHtml = async (): Promise<string | undefined> => {
    if (!navigator.clipboard?.read) return undefined
    const items = await navigator.clipboard.read()
    const item = items[0]
    if (!item?.types.includes('text/html')) return undefined
    return (await item.getType('text/html')).text()
  }

  const readSystemClipboard = (): Promise<LabelObject[]> => readObjectClipboard(
    typeof navigator.clipboard?.readText === 'function' ? () => navigator.clipboard.readText() : undefined,
    clipboardRef.current,
    typeof navigator.clipboard?.read === 'function' ? readClipboardHtml : undefined
  )

  // Keep Edit → Paste enabled when the user switches templates/windows after
  // copying in MaxLabel. Non-MaxLabel clipboard text is ignored safely.
  useEffect(() => {
    let disposed = false
    const refresh = () => {
      const version = ++clipboardReadVersion.current
      void readSystemClipboard().then((objects) => {
        if (disposed || version !== clipboardReadVersion.current) return
        clipboardRef.current = objects
        setCanPaste(objects.length > 0)
      })
    }
    refresh()
    window.addEventListener('focus', refresh)
    return () => { disposed = true; window.removeEventListener('focus', refresh) }
  }, [])

  const appendObject = useCallback((obj: LabelObject) => {
    const layerId = newObjectLayerId()
    if (!layerId) {
      setStatus(tr('status.layerReadOnly'))
      return
    }
    const placed = assignLayerDeep(obj, layerId)
    applyDocument((doc) => ({ ...doc, objects: [...doc.objects, placed] }))
    patchTab(active, (tab) => ({ ...tab, selectedId: placed.id, tool: 'select' }))
    setStatus(tr('status.objectAdded'))
  }, [active, applyDocument, newObjectLayerId, patchTab, setStatus, tr])

  const addImageFile = useCallback((event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    void readValidatedImageFile(file).then((src) => {
      const layerId = newObjectLayerId()
      if (!layerId) {
        setStatus(tr('status.layerReadOnly'))
        return
      }
      const id = uid()
      const object: LabelObject = { id, type: 'image', x: 10, y: 10, w: 40, h: 30, rotation: 0, src, layerId }
      applyDocument((doc) => ({ ...doc, objects: [...doc.objects, object] }))
      patchTab(active, (tab) => ({ ...tab, selectedId: id }))
      setStatus(tr('status.imageAdded'))
    }).catch((error) => setStatus(tr('status.imageImportFailed', { message: localizeErrorText(language, error instanceof Error ? error.message : String(error)) })))
  }, [active, applyDocument, newObjectLayerId, patchTab, setStatus, tr, language])

  const fitContext = useCallback((current: LabelDoc): DataCtx => {
    const datasetName = activeTab?.datasetName && current.datasets?.[activeTab.datasetName] ? activeTab.datasetName : Object.keys(current.datasets ?? {})[0]
    const dataset = datasetName ? current.datasets?.[datasetName] : undefined
    const recordIndex = Math.max(0, activeTab?.recordIdx ?? 0)
    return {
      labelIndex: 1,
      recordIndex,
      copy: 1,
      count: 1,
      totalLabels: 1,
      title: current.name,
      printerName: '',
      datasets: current.datasets ?? {},
      sharedVars: {},
      keyboardValues: keyboardValues ?? {},
      previewKeyboard: true,
      allowScript: allowScript === true,
      globalScript: current.globalScript,
      now: Date.now(),
      recordRow: dataset?.rows[recordIndex],
      activeDataset: datasetName
    }
  }, [activeTab?.datasetName, activeTab?.recordIdx, keyboardValues, allowScript])

  const updateObject = useCallback((id: string, patch: Partial<LabelObject>) => {
    // 改数据源的补丁要同时推给同名共享变量的其它对象（最后一个修改为准）。
    applyDocument((current) => {
      const updated = updateObjectWithSharedSources(current.objects, id, patch)
      const objects = fitTextAfterPatch(current.objects, updated, fitContext(current), current.printer)
      return { ...current, objects }
    }, { coalesceKey: `object:${id}` })
  }, [applyDocument, fitContext])

  /** 多选格式操作：同一份补丁应用到所有选中对象（粗体/字体/字号/颜色…）。 */
  const updateObjects = useCallback((ids: string[], patch: Partial<LabelObject>) => {
    if (!ids.length) return
    const key = `objects:${[...ids].sort().join(',')}`
    applyDocument((current) => {
      const updated = updateObjectsById(current.objects, ids, patch)
      const objects = fitTextAfterPatch(current.objects, updated, fitContext(current), current.printer)
      return { ...current, objects }
    }, { coalesceKey: key })
  }, [applyDocument, fitContext])

  const handleSync = useCallback((objects: LabelObject[]) => {
    applyDocument((current) => ({
      ...current,
      objects: fitTextAfterCanvasSync(current.objects, objects, fitContext(current), current.printer)
    }))
  }, [applyDocument, fitContext])

  const deleteObject = useCallback((id: string) => {
    applyDocument((doc) => ({ ...doc, objects: removeObjectById(doc.objects, id) }))
    patchTab(active, (tab) => tab.selectedId === id ? { ...tab, selectedId: null } : tab)
    setStatus(tr('status.objectDeleted'))
  }, [active, applyDocument, patchTab, setStatus, tr])

  const deleteObjects = useCallback((ids: string[]) => {
    if (!ids.length) {
      setStatus(tr('status.selectObjectFirst'))
      return
    }
    const idSet = new Set(ids)
    applyDocument((doc) => ({ ...doc, objects: ids.reduce((objects, id) => removeObjectById(objects, id), doc.objects) }))
    patchTab(active, (tab) => tab.selectedId && idSet.has(tab.selectedId) ? { ...tab, selectedId: null } : tab)
    setStatus(ids.length > 1 ? tr('status.objectsDeleted', { count: ids.length }) : tr('status.objectDeleted'))
  }, [active, applyDocument, patchTab, setStatus, tr])

  const toggleVisible = useCallback((id: string) => {
    applyDocument((doc) => {
      const object = findObjectById(doc.objects, id)
      return object ? { ...doc, objects: updateObjectById(doc.objects, id, { visible: object.visible === false }) } : doc
    })
  }, [applyDocument])

  const reorderObject = useCallback((id: string, direction: -1 | 1) => {
    applyDocument((doc) => {
      const objects = reorderObjectById(doc.objects, id, direction)
      return objects === doc.objects ? doc : { ...doc, objects }
    })
  }, [applyDocument])

  const copySelected = useCallback(() => {
    const objects = selectedObjects()
    if (!objects.length) return
    clipboardReadVersion.current++
    clipboardRef.current = structuredClone(objects)
    pasteOffsetRef.current = { signature: '', count: 0 }
    setCanPaste(true)
    // Keep an app-local copy for deterministic same-session pastes and mirror
    // it to the system clipboard so Ctrl+C/Ctrl+V also works across templates
    // and after switching windows, as in 原版.
    void writeObjectClipboard(objects).catch(() => {})
    setStatus(objects.length > 1 ? tr('status.objectsCopied', { count: objects.length }) : tr('status.objectCopied'))
  }, [doc, selectedObj, selectedIds, setStatus, tr])

  const pasteClipboard = useCallback(async () => {
    const version = ++clipboardReadVersion.current
    const sources = await readSystemClipboard()
    if (version !== clipboardReadVersion.current) return
    clipboardRef.current = structuredClone(sources)
    setCanPaste(sources.length > 0)
    if (!sources.length) return
    const layerId = newObjectLayerId()
    if (!layerId) {
      setStatus(tr('status.layerReadOnly'))
      return
    }
    const offset = nextPasteOffset(sources)
    const copies = sources.map((source) => assignLayerDeep(cloneWithFreshIds(source, offset), layerId))
    applyDocument((current) => ({ ...current, objects: [...current.objects, ...copies] }))
    patchTab(active, (tab) => ({ ...tab, selectedId: copies[copies.length - 1].id }))
    setStatus(copies.length > 1 ? tr('status.objectsPasted', { count: copies.length }) : tr('status.objectPasted'))
  }, [active, applyDocument, newObjectLayerId, patchTab, setStatus, tr])

  /**
   * Ctrl+拖拽复制：调用方给出被拖动的对象 id 与它们**拖动前**的 mm 坐标，
   * 在这些坐标上补一份副本——被拖走的那个已经落在别处了。
   *
   * 选中态刻意不动：用户眼里「我拖出来的是副本」，副本就在光标下落的位置，
   * 把选中态挪回原处那份反而像是拖错了对象。
   */
  const duplicateAt = useCallback((ids: string[], positions: Record<string, { x: number; y: number }>) => {
    if (!doc || !ids.length) return
    const copies = ids
      .map((id) => findObjectById(doc.objects, id))
      .filter((object): object is LabelObject => Boolean(object))
      .map((object) => {
        const copy = cloneWithFreshIds(object)
        const at = positions[object.id]
        return at ? { ...copy, x: round2(at.x), y: round2(at.y) } : copy
      })
    if (!copies.length) return
    const layerId = newObjectLayerId()
    if (!layerId) {
      setStatus(tr('status.layerReadOnly'))
      return
    }
    const placed = copies.map((copy) => assignLayerDeep(copy, layerId))
    applyDocument((current) => ({ ...current, objects: [...current.objects, ...placed] }))
    setStatus(copies.length > 1 ? tr('status.objectsCopied', { count: copies.length }) : tr('status.objectCopied'))
  }, [applyDocument, doc, newObjectLayerId, setStatus, tr])

  const handleCut = useCallback(() => {
    const objects = selectedObjects()
    if (!objects.length) return
    clipboardReadVersion.current++
    clipboardRef.current = structuredClone(objects)
    pasteOffsetRef.current = { signature: '', count: 0 }
    setCanPaste(true)
    void writeObjectClipboard(objects).catch(() => {})
    const ids = new Set(objects.map((object) => object.id))
    applyDocument((current) => ({ ...current, objects: [...ids].reduce((next, id) => removeObjectById(next, id), current.objects) }))
    patchTab(active, (tab) => ids.has(tab.selectedId ?? '') ? { ...tab, selectedId: null } : tab)
    setStatus(objects.length > 1 ? tr('status.objectsCut', { count: objects.length }) : tr('status.objectCut'))
  }, [active, applyDocument, doc, selectedObj, selectedIds, patchTab, setStatus, tr])

  const handleLockToggle = useCallback(() => {
    const ids = selectedIds()
    if (!ids.length) {
      setStatus(tr('status.selectObjectFirst'))
      return
    }
    applyDocument((doc) => {
      let objects = doc.objects
      for (const id of ids) {
        const object = findObjectById(objects, id)
        if (object) objects = updateObjectById(objects, id, { locked: object.locked !== true })
      }
      return objects === doc.objects ? doc : { ...doc, objects }
    })
    setStatus(tr('status.lockToggled'))
  }, [applyDocument, selectedIds, setStatus, tr])

  const moveSelectedBy = useCallback((dx: number, dy: number) => {
    const ids = selectedIds()
    if (!ids.length) return
    applyDocument((doc) => {
      let objects = doc.objects
      for (const id of ids) {
        const object = findObjectById(objects, id)
        // 帮助 label_object_move_key.html + label_object_align_pos.html：方向键移动
        // 同样受位置锁定约束，锁定的对象不能被移动。
        if (object && object.locked !== true) objects = updateObjectById(objects, id, { x: round2(object.x + dx), y: round2(object.y + dy) })
      }
      return objects === doc.objects ? doc : { ...doc, objects }
    })
  }, [applyDocument, selectedIds])

  // ========== 图层命令（019 / Q1~Q6） ==========
  const createLayer = useCallback(() => {
    if (!doc) return
    const id = uid()
    const layer = {
      id,
      name: tr('layer.newName', { index: (doc.layers?.length ?? 1) }),
      visible: true,
      locked: false
    }
    applyDocument((current) => addLayer(current, layer))
    setActiveLayer(id)
    setStatus(tr('status.layerCreated'))
  }, [applyDocument, doc, setActiveLayer, setStatus, tr])

  const renameLayerById = useCallback((id: string, name: string) => {
    if (!doc) return
    // 同名允许（按 id 区分），但要提示 —— FR-022
    const duplicated = hasDuplicateLayerName(doc.layers, id, name)
    applyDocument((current) => renameLayerInDoc(current, id, name))
    setStatus(duplicated
      ? tr('status.layerRenamedDuplicate', { name: name.trim() })
      : tr('status.layerRenamed'))
  }, [applyDocument, doc, setStatus, tr])

  const deleteLayerById = useCallback((id: string) => {
    if (!doc || id === DEFAULT_LAYER_ID) return
    const next = deleteLayerInDoc(doc, id)
    if (next === doc) return
    applyDocument(() => next)
    setActiveLayer(activeLayerAfterDelete(doc.layers, id, activeLayerId))
    setStatus(tr('status.layerDeleted'))
  }, [activeLayerId, applyDocument, doc, setActiveLayer, setStatus, tr])

  const copyLayerById = useCallback((id: string) => {
    if (!doc) return
    const { doc: next, layerId } = duplicateLayer(doc, id, uid, tr('layer.duplicateSuffix'))
    if (next === doc) return
    applyDocument(() => next)
    setActiveLayer(layerId)
    setStatus(tr('status.layerCopied'))
  }, [applyDocument, doc, setActiveLayer, setStatus, tr])

  const moveLayerById = useCallback((id: string, dir: -1 | 1) => {
    if (!doc) return
    applyDocument((current) => moveLayerInDoc(current, id, dir))
  }, [applyDocument, doc])

  const toggleLayerVisible = useCallback((id: string) => {
    if (!doc) return
    const layer = doc.layers?.find((item) => item.id === id)
    applyDocument((current) => setLayerVisible(current, id, layer?.visible === false))
  }, [applyDocument, doc])

  const toggleLayerLock = useCallback((id: string) => {
    if (!doc) return
    const layer = doc.layers?.find((item) => item.id === id)
    applyDocument((current) => setLayerLocked(current, id, layer?.locked !== true))
  }, [applyDocument, doc])

  const moveObjectsToLayerById = useCallback((ids: string[], layerId: string) => {
    if (!doc || !ids.length) return
    applyDocument((current) => moveObjectsToLayer(current, new Set(ids), layerId))
  }, [applyDocument, doc])

  return {
    addImageFile,
    appendObject,
    updateObject,
    updateObjects,
    handleSync,
    deleteObject,
    deleteObjects,
    toggleVisible,
    reorderObject,
    copySelected,
    duplicateAt,
    pasteClipboard,
    handleCut,
    handleLockToggle,
    moveSelectedBy,
    canPaste,
    setCanPaste,
    // 图层（019）
    createLayer,
    renameLayerById,
    deleteLayerById,
    copyLayerById,
    moveLayerById,
    toggleLayerVisible,
    toggleLayerLock,
    moveObjectsToLayerById
  }
}

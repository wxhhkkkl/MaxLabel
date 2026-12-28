import type { LabelDoc } from './document'

/**
 * 企业模板「开放元素」规则（唯一判定来源）。
 *
 * - `LabelDoc.openObjectIds` 存在（即使是空数组）表示该模板启用了元素级限制；
 *   只有列表里的顶层对象允许被无模板编辑权限的可访问用户修改。
 * - 企业模板库打开时，有编辑权限的成员（后端 canEdit=true）可全量编辑并可配置开放清单；
 *   其余可访问成员进入受限模式。本地另存的受限文件保留该字段，重新打开仍受限。
 */
export type ElementEditMode = 'full' | 'restricted'

export interface ElementEditContext {
  /** 云空间来源：1 个人 / 2 企业；非云打开时省略。 */
  cloudScope?: number
  /** 企业模板编辑权限（后端内容详情返回）；未提供时按旧版行为处理。 */
  cloudCanEdit?: boolean
}

export interface ElementEditPolicy {
  mode: ElementEditMode
  /** 受限模式下允许修改的顶层对象 id；全量编辑时为 null。 */
  editableIds: ReadonlySet<string> | null
}

/** 企业模板库打开的模板一律带限制标记；缺失时补空列表（= 默认全部锁定）。 */
export function withElementEditMarker(doc: LabelDoc, context?: ElementEditContext): LabelDoc {
  if (context?.cloudScope === 2 && !Array.isArray(doc.openObjectIds)) {
    return { ...doc, openObjectIds: [] }
  }
  return doc
}

/** 打开模板时决定该标签页的编辑模式。 */
export function elementEditModeOnOpen(doc: LabelDoc, context?: ElementEditContext): ElementEditMode {
  if (context?.cloudScope === 2) {
    if (context.cloudCanEdit === true) return 'full'
    if (context.cloudCanEdit === false) return 'restricted'
  }
  return Array.isArray(doc.openObjectIds) ? 'restricted' : 'full'
}

/** 计算当前文档在指定模式下的可编辑元素集合；仅顶层对象可被开放。 */
export function elementEditPolicy(doc: LabelDoc, mode: ElementEditMode): ElementEditPolicy {
  if (mode === 'full') return { mode, editableIds: null }
  const open = new Set(Array.isArray(doc.openObjectIds) ? doc.openObjectIds : [])
  const topLevel = doc.objects.map((object) => object.id)
  return { mode, editableIds: new Set(topLevel.filter((id) => open.has(id))) }
}

function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== typeof b) return false
  if (a === null || b === null || typeof a !== 'object') {
    return typeof a === 'number' && typeof b === 'number' && Number.isNaN(a) && Number.isNaN(b)
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
    return a.every((value, index) => sameValue(value, b[index]))
  }
  const left = a as Record<string, unknown>
  const right = b as Record<string, unknown>
  const keys = new Set([...Object.keys(left), ...Object.keys(right)])
  for (const key of keys) {
    const av = left[key]
    const bv = right[key]
    if (av === undefined && bv === undefined) continue
    if (!sameValue(av, bv)) return false
  }
  return true
}

/**
 * 受限模式下，任何一次文档修改都必须满足：
 * - 除 `objects` 与 `printer`（打印目标属于本机打印行为）外的文档级字段保持不变；
 * - 对象数量和顺序不变（不能新增、删除、重排或取消组合）；
 * - 未开放对象完全不变；
 * - 开放对象只允许改自身属性，不能改 id / type / layerId。
 */
export function restrictedDocumentMutationAllowed(
  before: LabelDoc,
  after: LabelDoc,
  editableIds: ReadonlySet<string>
): boolean {
  if (before === after) return true
  const beforeRecord = before as unknown as Record<string, unknown>
  const afterRecord = after as unknown as Record<string, unknown>
  const docKeys = new Set([...Object.keys(beforeRecord), ...Object.keys(afterRecord)])
  for (const key of docKeys) {
    if (key === 'objects' || key === 'printer') continue
    if (!sameValue(beforeRecord[key], afterRecord[key])) return false
  }
  if (!Array.isArray(before.objects) || !Array.isArray(after.objects)) return false
  if (before.objects.length !== after.objects.length) return false
  for (let index = 0; index < before.objects.length; index += 1) {
    const oldObject = before.objects[index]
    const newObject = after.objects[index]
    if (oldObject.id !== newObject.id || oldObject.type !== newObject.type) return false
    if (editableIds.has(oldObject.id)) {
      if ((oldObject.layerId ?? '') !== (newObject.layerId ?? '')) return false
      continue
    }
    if (!sameValue(oldObject, newObject)) return false
  }
  return true
}

/** 编辑者切换某个顶层元素的「开放」状态；未变化或对象不存在时返回原文档。 */
export function setOpenElement(doc: LabelDoc, id: string, open: boolean): LabelDoc {
  if (!doc.objects.some((object) => object.id === id)) return doc
  const current = Array.isArray(doc.openObjectIds) ? doc.openObjectIds : []
  if (current.includes(id) === open) return doc
  const nextSet = new Set(current)
  if (open) nextSet.add(id)
  else nextSet.delete(id)
  const next = doc.objects.map((object) => object.id).filter((objectId) => nextSet.has(objectId))
  return { ...doc, openObjectIds: next }
}

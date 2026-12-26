import {
  elementEditPolicy,
  restrictedDocumentMutationAllowed,
  type ElementEditMode,
  type ElementEditPolicy
} from '../../../../shared/domain/elementEditPolicy'
import type { LabelDoc } from '../../types'

export interface ElementEditTabLike {
  doc?: LabelDoc
  elementEditMode?: ElementEditMode
  cloudOrigin?: { scope?: number; canEdit?: boolean }
}

/** 标签页的元素级编辑模式：优先使用打开文档时确定的模式，缺失时按文档标记兜底。 */
export function resolveTabElementEditMode(
  doc: Pick<LabelDoc, 'openObjectIds'> | undefined,
  mode: ElementEditMode | undefined
): ElementEditMode {
  if (mode) return mode
  return doc && Array.isArray(doc.openObjectIds) ? 'restricted' : 'full'
}

export function tabElementPolicy(tab: ElementEditTabLike): ElementEditPolicy {
  if (!tab.doc) return { mode: 'full', editableIds: null }
  return elementEditPolicy(tab.doc, resolveTabElementEditMode(tab.doc, tab.elementEditMode))
}

/** 受限标签页的文档变更守卫；打印推进序列号等内部更新可显式 bypass。 */
export function tabDocumentChangeAllowed(
  tab: ElementEditTabLike,
  next: LabelDoc,
  bypass = false
): boolean {
  if (!tab.doc || bypass) return true
  const policy = tabElementPolicy(tab)
  if (policy.mode !== 'restricted') return true
  return restrictedDocumentMutationAllowed(tab.doc, next, policy.editableIds ?? new Set())
}

/** 只有企业模板库中有编辑权限的成员才能配置开放元素。 */
export function canConfigureOpenElements(
  origin: { scope?: number; canEdit?: boolean } | undefined,
  restricted: boolean
): boolean {
  return !restricted && origin?.scope === 2 && origin.canEdit !== false
}

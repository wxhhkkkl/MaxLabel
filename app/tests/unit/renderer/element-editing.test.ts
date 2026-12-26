import { describe, expect, it } from 'vitest'
import {
  canConfigureOpenElements,
  resolveTabElementEditMode,
  tabDocumentChangeAllowed,
  tabElementPolicy
} from '@/features/editor/elementEditing'
import { cloudContentCanEdit } from '@/features/cloud/shareLibrary'
import type { LabelDoc } from '@shared/domain/document'
import type { LabelObject } from '@shared/domain/objects'

function object(id: string, extra: Record<string, unknown> = {}): LabelObject {
  return { id, type: 'text', x: 0, y: 0, w: 10, h: 5, rotation: 0, text: id, ...extra } as unknown as LabelObject
}

function doc(overrides: Partial<LabelDoc> = {}): LabelDoc {
  return {
    version: 3,
    name: '模板',
    widthMm: 60,
    heightMm: 40,
    objects: [object('a'), object('b')],
    ...overrides
  } as LabelDoc
}

describe('tab element edit mode', () => {
  it('uses the stored tab mode and falls back to the document marker', () => {
    const restricted = doc({ openObjectIds: ['a'] })
    expect(resolveTabElementEditMode(restricted, undefined)).toBe('restricted')
    expect(resolveTabElementEditMode(doc(), undefined)).toBe('full')
    // 编辑者另存本地后仍是 full（本标签页会话），重新打开该本地文件则由 marker 判定为 restricted
    expect(resolveTabElementEditMode(restricted, 'full')).toBe('full')
    expect(resolveTabElementEditMode(doc(), 'restricted')).toBe('restricted')
  })

  it('allows only open top-level elements in restricted mode', () => {
    const tab = { doc: doc({ openObjectIds: ['a', 'missing'] }), elementEditMode: 'restricted' as const }
    const policy = tabElementPolicy(tab)
    expect(policy.mode).toBe('restricted')
    expect(policy.editableIds).toEqual(new Set(['a']))
  })

  it('lets full mode edit every object', () => {
    const tab = { doc: doc({ openObjectIds: ['a'] }), elementEditMode: 'full' as const }
    const policy = tabElementPolicy(tab)
    expect(policy.mode).toBe('full')
    expect(policy.editableIds).toBeNull()
  })
})

describe('tab document change guard', () => {
  const tab = { doc: doc({ openObjectIds: ['a'] }), elementEditMode: 'restricted' as const }

  it('allows edits to open elements and rejects edits outside them', () => {
    const openEdit = { ...tab.doc, objects: [{ ...tab.doc.objects[0], x: 5 }, tab.doc.objects[1]] }
    const lockedEdit = { ...tab.doc, objects: [tab.doc.objects[0], { ...tab.doc.objects[1], x: 5 }] }
    expect(tabDocumentChangeAllowed(tab, openEdit)).toBe(true)
    expect(tabDocumentChangeAllowed(tab, lockedEdit)).toBe(false)
  })

  it('lets internal print updates bypass the restriction', () => {
    const internal = { ...tab.doc, objects: [tab.doc.objects[0], { ...tab.doc.objects[1], locked: true }] }
    expect(tabDocumentChangeAllowed(tab, internal)).toBe(false)
    expect(tabDocumentChangeAllowed(tab, internal, true)).toBe(true)
  })
})

describe('open-element configuration permission', () => {
  it('only enterprise template editors may configure open elements', () => {
    expect(canConfigureOpenElements({ scope: 2, canEdit: true }, false)).toBe(true)
    expect(canConfigureOpenElements({ scope: 2, canEdit: true }, true)).toBe(false)
    expect(canConfigureOpenElements({ scope: 2, canEdit: false }, false)).toBe(false)
    expect(canConfigureOpenElements({ scope: 1, canEdit: true }, false)).toBe(false)
    expect(canConfigureOpenElements(undefined, false)).toBe(false)
  })
})

describe('cloud content edit capability', () => {
  it('keeps personal items editable and uses explicit enterprise canEdit when provided', () => {
    expect(cloudContentCanEdit({ scope: 1 })).toBe(true)
    expect(cloudContentCanEdit({ scope: 2, canEdit: true })).toBe(true)
    expect(cloudContentCanEdit({ scope: 2, canEdit: false })).toBe(false)
    expect(cloudContentCanEdit({ scope: 2 })).toBe(true)
  })
})

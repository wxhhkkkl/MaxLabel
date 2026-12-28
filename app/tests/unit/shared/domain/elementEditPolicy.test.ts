import { describe, expect, it } from 'vitest'
import { normalizeDocument, type LabelDoc } from '@shared/domain/document'
import type { LabelObject } from '@shared/domain/objects'
import {
  elementEditModeOnOpen,
  elementEditPolicy,
  restrictedDocumentMutationAllowed,
  setOpenElement,
  withElementEditMarker
} from '@shared/domain/elementEditPolicy'

function object(id: string, extra: Record<string, unknown> = {}): LabelObject {
  return { id, type: 'text', x: 1, y: 2, w: 10, h: 5, rotation: 0, text: id, ...extra } as unknown as LabelObject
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

describe('document.openObjectIds —— 归一化与序列化', () => {
  it('preserves an explicit empty open list as the restriction marker', () => {
    const normalized = normalizeDocument(doc({ openObjectIds: [] }))
    expect(normalized.openObjectIds).toEqual([])
  })

  it('trims, dedupes and drops blank ids while keeping object order untouched', () => {
    const normalized = normalizeDocument(doc({ openObjectIds: [' a ', 'missing', 'a', '', '  '] }))
    expect(normalized.openObjectIds).toEqual(['a', 'missing'])
  })

  it('rejects non-array openObjectIds', () => {
    expect(() => normalizeDocument({ ...doc(), openObjectIds: 'a' })).toThrow(/openObjectIds/)
  })

  it('keeps openObjectIds absent when the template did not declare restriction', () => {
    expect(normalizeDocument(doc()).openObjectIds).toBeUndefined()
  })
})

describe('element edit mode resolution', () => {
  it('treats enterprise cloud editors as full edit even when a restriction marker exists', () => {
    const d = doc({ openObjectIds: ['a'] })
    expect(elementEditModeOnOpen(d, { cloudScope: 2, cloudCanEdit: true })).toBe('full')
  })

  it('treats enterprise cloud viewers as restricted even without an open list', () => {
    expect(elementEditModeOnOpen(doc(), { cloudScope: 2, cloudCanEdit: false })).toBe('restricted')
  })

  it('keeps local and personal-cloud files carrying the marker restricted', () => {
    const restricted = doc({ openObjectIds: ['a'] })
    expect(elementEditModeOnOpen(restricted)).toBe('restricted')
    expect(elementEditModeOnOpen(restricted, { cloudScope: 1, cloudCanEdit: true })).toBe('restricted')
    expect(elementEditPolicy(restricted, 'restricted').editableIds).toEqual(new Set(['a']))
  })

  it('leaves ordinary local templates fully editable', () => {
    expect(elementEditModeOnOpen(doc())).toBe('full')
  })

  it('adds the restriction marker to enterprise templates opened from the library', () => {
    expect(withElementEditMarker(doc(), { cloudScope: 2, cloudCanEdit: true }).openObjectIds).toEqual([])
    expect(withElementEditMarker(doc({ openObjectIds: ['a'] }), { cloudScope: 2, cloudCanEdit: false }).openObjectIds).toEqual(['a'])
    expect(withElementEditMarker(doc(), { cloudScope: 1, cloudCanEdit: true }).openObjectIds).toBeUndefined()
    expect(withElementEditMarker(doc()).openObjectIds).toBeUndefined()
  })

  it('resolves restricted editable ids from top-level objects only', () => {
    const grouped = object('g', { type: 'group', children: [object('child')] })
    const d = doc({ objects: [grouped, object('b')], openObjectIds: ['g', 'child', 'b', 'missing'] })
    const policy = elementEditPolicy(d, 'restricted')
    expect(policy.mode).toBe('restricted')
    expect(policy.editableIds).toEqual(new Set(['g', 'b']))
    expect(elementEditPolicy(doc({ objects: [grouped, object('b')] }), 'restricted').editableIds).toEqual(new Set())
    expect(elementEditPolicy(d, 'full')).toEqual({ mode: 'full', editableIds: null })
  })
})

describe('restricted document mutations', () => {
  const policy = () => elementEditPolicy(doc({ openObjectIds: ['a'] }), 'restricted')
  const editable = policy().editableIds!

  it('allows editing any property of an open top-level element', () => {
    const before = doc({ openObjectIds: ['a'] })
    const after = { ...before, objects: [{ ...before.objects[0], x: 20, text: '改了', locked: true }, before.objects[1]] }
    expect(restrictedDocumentMutationAllowed(before, after, editable)).toBe(true)
  })

  it('allows changing the printer used for printing', () => {
    const before = doc({ openObjectIds: ['a'] })
    const after = { ...before, printer: { driver: 'tspl', dpi: 203, port: { type: 'usb', name: 'USB001' } } } as unknown as LabelDoc
    expect(restrictedDocumentMutationAllowed(before, after, editable)).toBe(true)
  })

  it('rejects changes to locked elements and structure', () => {
    const before = doc({ openObjectIds: ['a'] })
    const editLocked = { ...before, objects: [before.objects[0], { ...before.objects[1], x: 99 }] }
    const added = { ...before, objects: [...before.objects, object('c')] }
    const removed = { ...before, objects: [before.objects[0]] }
    const reordered = { ...before, objects: [before.objects[1], before.objects[0]] }
    const geometry = { ...before, widthMm: 80 }
    const openList = { ...before, openObjectIds: ['a', 'b'] }
    const layers = { ...before, layers: [{ id: 'default', name: '默认', visible: false, locked: false }] }
    expect(restrictedDocumentMutationAllowed(before, editLocked, editable)).toBe(false)
    expect(restrictedDocumentMutationAllowed(before, added, editable)).toBe(false)
    expect(restrictedDocumentMutationAllowed(before, removed, editable)).toBe(false)
    expect(restrictedDocumentMutationAllowed(before, reordered, editable)).toBe(false)
    expect(restrictedDocumentMutationAllowed(before, geometry, editable)).toBe(false)
    expect(restrictedDocumentMutationAllowed(before, openList, editable)).toBe(false)
    expect(restrictedDocumentMutationAllowed(before, layers, editable)).toBe(false)
  })

  it('rejects changing an open element id, type or layer', () => {
    const before = doc({ openObjectIds: ['a'] })
    const target = before.objects[0]
    expect(restrictedDocumentMutationAllowed(before, { ...before, objects: [{ ...target, id: 'a2' }, before.objects[1]] }, editable)).toBe(false)
    expect(restrictedDocumentMutationAllowed(before, { ...before, objects: [{ ...target, type: 'rect' } as unknown as LabelObject, before.objects[1]] }, editable)).toBe(false)
    expect(restrictedDocumentMutationAllowed(before, { ...before, objects: [{ ...target, layerId: 'other' }, before.objects[1]] }, editable)).toBe(false)
  })

  it('allows editing the contents of an open group as a whole', () => {
    const group = object('g', { type: 'group', children: [object('child')] })
    const before = doc({ objects: [group, object('b')], openObjectIds: ['g'] })
    const after = {
      ...before,
      objects: [{ ...group, children: [object('child', { x: 30 })] } as unknown as LabelObject, before.objects[1]]
    }
    expect(restrictedDocumentMutationAllowed(before, after, new Set(['g']))).toBe(true)
  })
})

describe('setOpenElement', () => {
  it('adds and removes top-level element ids, creating the marker when needed', () => {
    const base = doc()
    const opened = setOpenElement(base, 'b', true)
    expect(opened.openObjectIds).toEqual(['b'])
    const both = setOpenElement(opened, 'a', true)
    expect(both.openObjectIds).toEqual(['a', 'b'])
    expect(setOpenElement(both, 'a', false).openObjectIds).toEqual(['b'])
    expect(setOpenElement(base, 'missing', true)).toBe(base)
  })

  it('does not allow opening nested group children directly', () => {
    const group = object('g', { type: 'group', children: [object('child')] })
    const base = doc({ objects: [group] })
    expect(setOpenElement(base, 'child', true)).toBe(base)
  })

  it('returns the same document when the open state is unchanged', () => {
    const base = doc({ openObjectIds: ['a'] })
    expect(setOpenElement(base, 'a', true)).toBe(base)
    expect(setOpenElement(base, 'b', false)).toBe(base)
  })
})

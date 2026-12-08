import { afterEach, describe, expect, it, vi } from 'vitest'
import { findCreatedShareTemplateId, findShareTemplateByName, fetchShareTemplates } from '@/features/cloud/shareLibrary'

const context = { baseUrl: 'https://mall.test', tenantId: 1 }

afterEach(() => { vi.unstubAllGlobals() })

describe('share library helpers', () => {
  it('passes scope and folder to the content page', async () => {
    const page = vi.fn(async () => ({
      ok: true,
      items: [{ id: 1, scope: 1, contentType: 1, name: 'a.msdx' }],
      total: 1
    }))
    vi.stubGlobal('window', { maxlabel: { share: { content: { page } } } })
    const result = await fetchShareTemplates(context, 1, 0, 2, 50)
    expect(page).toHaveBeenCalledWith(context, expect.objectContaining({ scope: 1, folderId: 0, contentType: 1, pageNo: 2, pageSize: 50 }))
    expect(result.items).toHaveLength(1)
  })

  it('finds a same-folder name across pages and stops after the last page', async () => {
    const page = vi.fn()
      .mockResolvedValueOnce({ ok: true, items: Array.from({ length: 2 }, (_, i) => ({ id: i + 1, scope: 1, contentType: 1, name: `other-${i}.msdx` })), total: 3 })
      .mockResolvedValueOnce({ ok: true, items: [{ id: 3, scope: 1, contentType: 1, name: 'target.msdx' }], total: 3 })
    vi.stubGlobal('window', { maxlabel: { share: { content: { page } } } })
    const found = await findShareTemplateByName(context, 1, 0, 'target.msdx', 2)
    expect(found).toMatchObject({ id: 3, name: 'target.msdx' })
    expect(page).toHaveBeenCalledTimes(2)
  })

  it('matches only root-folder items when the personal root is requested', async () => {
    const page = vi.fn(async () => ({
      ok: true,
      items: [
        { id: 1, scope: 1, folderId: 10, contentType: 1, name: 'target.msdx' },
        { id: 2, scope: 1, folderId: null, contentType: 1, name: 'target.msdx' }
      ],
      total: 2
    }))
    vi.stubGlobal('window', { maxlabel: { share: { content: { page } } } })
    const found = await findShareTemplateByName(context, 1, null, 'target.msdx', 10)
    expect(found).toMatchObject({ id: 2, folderId: null })
    expect(page).toHaveBeenCalledWith(context, expect.not.objectContaining({ folderId: expect.anything() }))
  })

  it('returns undefined for a missing name after scanning all pages', async () => {
    const page = vi.fn(async () => ({ ok: true, items: [{ id: 1, scope: 1, contentType: 1, name: 'a.msdx' }], total: 1 }))
    vi.stubGlobal('window', { maxlabel: { share: { content: { page } } } })
    expect(await findShareTemplateByName(context, 1, 0, 'missing.msdx', 2)).toBeUndefined()
  })

  it('confirms only an exact match for a create with no ID', async () => {
    const item = { id: 12, scope: 1, folderId: 0, contentType: 1, name: 'label.msdx', content: 'saved' }
    const page = vi.fn(async () => ({ ok: true, items: [item], total: 1 }))
    const get = vi.fn()
      .mockResolvedValueOnce({ ok: true, item: { ...item, content: 'different' } })
      .mockResolvedValueOnce({ ok: true, item: { ...item, folderId: 9 } })
      .mockResolvedValueOnce({ ok: true, item })
    vi.stubGlobal('window', { maxlabel: { share: { content: { page, get } } } })
    const confirm = () => findCreatedShareTemplateId(context, 1, null, item.name, 'saved')
    await expect(confirm()).resolves.toBeUndefined()
    await expect(confirm()).resolves.toBeUndefined()
    await expect(confirm()).resolves.toBe(12)
  })
})

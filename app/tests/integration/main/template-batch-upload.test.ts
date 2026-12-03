// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { runTemplateLibraryUpload } from '@/features/cloud/runTemplateLibraryUpload'

vi.mock('@/io/lsdxImport', () => ({
  importLsdx: vi.fn(async () => ({ doc: { version: 3, name: 'converted', widthMm: 60, heightMm: 40, objects: [] }, warnings: ['legacy warning'] }))
}))

const context = { baseUrl: 'https://mall.test', tenantId: 1 }
const msdx = JSON.stringify({ format: 'maxlabel-msdx', version: 3, app: 'MaxLabel', doc: { version: 3, name: 'batch', widthMm: 60, heightMm: 40, objects: [] } })

function stubApi(overrides: {
  page?: ReturnType<typeof vi.fn>
  create?: ReturnType<typeof vi.fn>
  update?: ReturnType<typeof vi.fn>
} = {}) {
  const page = overrides.page ?? vi.fn(async () => ({ ok: true, items: [], total: 0 }))
  const create = overrides.create ?? vi.fn(async (_context: unknown, payload: { name: string }) => ({ ok: true, id: 1, name: payload.name }))
  const update = overrides.update ?? vi.fn(async () => ({ ok: true }))
  const openTemplatePath = vi.fn(async (path: string) => ({
    ok: true,
    filePath: path,
    content: msdx
  }))
  ;(window as unknown as { maxlabel: unknown }).maxlabel = {
    openTemplatePath,
    share: { content: { page, create, update } }
  }
  return { page, create, update, openTemplatePath }
}

afterEach(() => { vi.restoreAllMocks() })

function configFolderId(input: unknown): unknown {
  return (input as { folderId?: unknown } | undefined)?.folderId
}

describe('template library batch upload orchestration', () => {
  it('queries the target folder before creating each converted template', async () => {
    const api = stubApi()
    const result = await runTemplateLibraryUpload({
      context,
      scope: 1,
      folderId: null,
      paths: ['/tmp/one.msdx', '/tmp/old.lsdx'],
      askConflict: async () => 'skip'
    })
    expect(result).toMatchObject({ successCount: 2, failureCount: 0, skippedCount: 0 })
    expect(api.page).toHaveBeenCalledWith(context, expect.objectContaining({ scope: 1, contentType: 1 }))
    expect(configFolderId((api.page.mock.calls[0] as unknown[])[1])).toBeUndefined()
    expect(api.create).toHaveBeenCalledTimes(2)
    expect(api.create.mock.calls.map((call) => (call[1] as { name: string }).name)).toEqual(['one.msdx', 'old.msdx'])
    for (const call of api.create.mock.calls) expect((call[1] as { folderId?: number }).folderId).toBeUndefined()
    expect(api.openTemplatePath).toHaveBeenCalledTimes(2)
  })

  it('overwrites an existing same-folder template instead of creating a duplicate', async () => {
    const page = vi.fn()
      .mockResolvedValueOnce({ ok: true, items: [{ id: 7, scope: 1, contentType: 1, name: 'one.msdx' }], total: 1 })
      .mockResolvedValueOnce({ ok: true, items: [], total: 0 })
    const api = stubApi({ page })
    const askConflict = vi.fn(async () => 'overwrite' as const)
    const result = await runTemplateLibraryUpload({
      context,
      scope: 1,
      folderId: 0,
      paths: ['/tmp/one.msdx'],
      askConflict
    })
    expect(result.successCount).toBe(1)
    expect(askConflict).toHaveBeenCalledWith({ name: 'one.msdx', existing: expect.objectContaining({ id: 7, name: 'one.msdx' }) })
    expect(api.update).toHaveBeenCalledWith(context, expect.objectContaining({ id: 7, scope: 1, contentType: 1, name: 'one.msdx' }))
    expect(api.create).not.toHaveBeenCalled()
  })
})

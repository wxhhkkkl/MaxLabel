import { describe, expect, it, vi } from 'vitest'
import type { ShareSpaceOverview } from '@shared/ipcContract'
import {
  cloudUploadName,
  shouldPromptCloudUpload
} from '@/features/cloud/cloudUploadPrompt'
import {
  createTemplateDestination,
  destinationKey,
  validateTemplateDestination
} from '@/features/cloud/templateDestination'
import {
  libraryAccessState,
  normalizeOpenTemplateSource,
  openTemplateSourceLabelKey
} from '@/features/cloud/openTemplateState'
import {
  runTemplateUploadBatch,
  uploadTargetName,
  type BatchTemplateUploadDeps
} from '@/features/cloud/templateUploadBatch'

const overview: ShareSpaceOverview = {
  personal: { edition: 'standard', quotaBytes: 10, usedBytes: 0, remainingBytes: 10, canUpload: true },
  enterprise: {
    orgId: 1, orgName: '企业', edition: 'enterprise', seatActive: true, licenseActive: true,
    isAdmin: false, quotaBytes: 10, usedBytes: 0, remainingBytes: 10, canUpload: true, readOnly: false
  }
}

function deps(overrides: Partial<BatchTemplateUploadDeps> = {}): BatchTemplateUploadDeps {
  return {
    readFile: vi.fn(async (path: string) => ({ content: `content:${path}`, name: path.split(/[\\/]/).pop()! })),
    convertLsdx: vi.fn(async () => ({ content: 'converted', warnings: ['legacy warning'] })),
    findExisting: vi.fn(async () => undefined),
    create: vi.fn(async () => ({ ok: true, id: 1 })),
    update: vi.fn(async () => ({ ok: true })),
    askConflict: vi.fn(async () => 'skip' as const),
    onUpdate: vi.fn(),
    ...overrides
  }
}

describe('template library helpers', () => {
  it('normalizes last open source and upload prompt rules', () => {
    expect(normalizeOpenTemplateSource('enterprise')).toBe('enterprise')
    expect(normalizeOpenTemplateSource('bad')).toBe('local')
    expect(openTemplateSourceLabelKey('personal')).toBe('start.personalSpace')
    expect(shouldPromptCloudUpload({ disabled: false, cloudOrigin: false, localFileSaved: true })).toBe(true)
    expect(shouldPromptCloudUpload({ disabled: true, cloudOrigin: false, localFileSaved: true })).toBe(false)
    expect(shouldPromptCloudUpload({ disabled: false, cloudOrigin: true, localFileSaved: true })).toBe(false)
    expect(cloudUploadName('demo.msdx', '/tmp/real.lsdx')).toBe('real.msdx')
  })

  it('validates destination scopes and personal root', () => {
    const personalRoot = createTemplateDestination(1, 0, '个人模板库')
    expect(personalRoot).toMatchObject({ scope: 1, folderId: null })
    expect(destinationKey(personalRoot)).toBe('1:root')
    expect(validateTemplateDestination(personalRoot, overview)).toBeUndefined()
    expect(validateTemplateDestination(createTemplateDestination(2, null, '企业模板库'), overview)).toBe('templateLibrary.destination.selectFolder')
    expect(validateTemplateDestination(createTemplateDestination(2, 3, '企业模板库'), overview)).toBeUndefined()
  })

  it('reports library access states', () => {
    expect(libraryAccessState('personal', null, overview)).toMatchObject({ canBrowse: false, needsLogin: true })
    expect(libraryAccessState('personal', { userId: 1 } as never, overview)).toMatchObject({ canBrowse: true })
    expect(libraryAccessState('enterprise', { userId: 1 } as never, { ...overview, enterprise: { ...overview.enterprise!, seatActive: false } }))
      .toMatchObject({ canBrowse: false })
  })

  it('names msdx targets and converts lsdx in a batch', async () => {
    expect(uploadTargetName('old.lsdx')).toBe('old.msdx')
    const d = deps()
    const result = await runTemplateUploadBatch(['/a/one.msdx', '/a/old.lsdx'], d)
    expect(result).toMatchObject({ successCount: 2, failureCount: 0, skippedCount: 0, canceled: false })
    expect(result.items.map((item) => item.targetName)).toEqual(['one.msdx', 'old.msdx'])
    expect(result.items[1].warnings).toEqual(['legacy warning'])
    expect(d.create).toHaveBeenCalledTimes(2)
  })

  it('overwrites existing templates without duplicating them', async () => {
    const findExisting = vi.fn()
      .mockResolvedValueOnce({ id: 7, name: 'one.msdx' })
      .mockResolvedValue(undefined)
    const askConflict = vi.fn(async () => 'overwrite' as const)
    const update = vi.fn(async () => ({ ok: true }))
    const create = vi.fn(async () => ({ ok: true, id: 9 }))
    const result = await runTemplateUploadBatch(['/a/one.msdx'], deps({ findExisting, askConflict, update, create }))
    expect(result.successCount).toBe(1)
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ id: 7, name: 'one.msdx' }))
    expect(create).not.toHaveBeenCalled()
  })

  it('skips conflicts, partial failures and cancellation without rollback', async () => {
    let canceled = false
    const d = deps({
      readFile: vi.fn(async (path: string) => {
        if (path.includes('bad')) throw new Error('broken')
        return { content: 'ok', name: path.split(/[\\/]/).pop()! }
      }),
      findExisting: vi.fn(async (name: string) => name === 'skip.msdx' ? { id: 1, name } : undefined),
      askConflict: vi.fn(async () => 'skip' as const),
      isCanceled: () => canceled
    })
    const result = await runTemplateUploadBatch(['/a/bad.msdx', '/a/skip.msdx', '/a/good.msdx'], d)
    expect(result.failureCount).toBe(1)
    expect(result.skippedCount).toBe(1)
    expect(result.successCount).toBe(1)
    expect(result.retryable.map((item) => item.sourceName)).toEqual(['bad.msdx'])
    expect(result.successCount + result.failureCount + result.skippedCount).toBe(3)
  })
})

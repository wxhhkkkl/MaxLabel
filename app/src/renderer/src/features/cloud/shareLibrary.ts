import type { MallContext, ShareContentItem, ShareFolderItem, ShareSpaceOverview } from '../../../../shared/ipcContract'

export type ShareLibraryScope = 1 | 2

/**
 * 云内容详情的模板编辑权限：个人空间必然本人可编辑；企业内容以后端显式 canEdit 为准，
 * 仅在旧版服务端未返回该字段时按兼容口径视为可编辑。
 */
export function cloudContentCanEdit(item: { scope?: number; canEdit?: boolean }): boolean {
  if (item.scope !== 2) return true
  return item.canEdit !== false
}

export interface ShareLibrarySnapshot {
  overview: ShareSpaceOverview | null
  folders: ShareFolderItem[]
  items: ShareContentItem[]
  total: number
}

export function shareContext(options: { mallBaseUrl: string; mallTenantId: number }): MallContext {
  return { baseUrl: options.mallBaseUrl, tenantId: options.mallTenantId }
}

export async function fetchShareOverview(context: MallContext): Promise<ShareSpaceOverview | null> {
  const result = await window.maxlabel.share.overview(context)
  if (!result.ok || !result.overview) throw new Error(result.error || '读取模板库失败')
  return result.overview
}

export async function fetchShareFolders(context: MallContext, scope: ShareLibraryScope): Promise<ShareFolderItem[]> {
  const result = scope === 1
    ? await window.maxlabel.share.personalFolders.list(context)
    : await window.maxlabel.share.folders.list(context)
  if (!result.ok) throw new Error(result.error || '读取模板库文件夹失败')
  return result.items ?? []
}

export async function fetchShareTemplates(
  context: MallContext,
  scope: ShareLibraryScope,
  folderId: number | null | undefined,
  pageNo = 1,
  pageSize = 200
): Promise<{ items: ShareContentItem[]; total: number }> {
  const result = await window.maxlabel.share.content.page(context, {
    scope,
    ...(folderId == null ? {} : { folderId }),
    contentType: 1,
    pageNo,
    pageSize
  })
  if (!result.ok) throw new Error(result.error || '读取模板库失败')
  return { items: result.items ?? [], total: result.total ?? result.items?.length ?? 0 }
}

/** 同名只按 scope + folderId 判定；个人根目录 null/0 等价。 */
export async function findShareTemplateByName(
  context: MallContext,
  scope: ShareLibraryScope,
  folderId: number | null | undefined,
  name: string,
  pageSize = 200
): Promise<ShareContentItem | undefined> {
  const target = name.trim()
  if (!target) return undefined
  // 个人根目录不向服务端传 folderId（服务端会拒绝 0），但仍只匹配根目录内容。
  const rootOnly = scope === 1 && folderId == null
  for (let pageNo = 1; ; pageNo++) {
    const page = await fetchShareTemplates(context, scope, folderId, pageNo, pageSize)
    const found = page.items.find((item) => item.name === target && (!rootOnly || item.folderId == null || item.folderId === 0))
    if (found) return found
    if (page.items.length < pageSize || page.total <= pageNo * pageSize) return undefined
  }
}

/** Resolve an acknowledged create without an ID by checking the saved copy itself. */
export async function findCreatedShareTemplateId(
  context: MallContext,
  scope: ShareLibraryScope,
  folderId: number | null,
  name: string,
  content: string
): Promise<number | undefined> {
  const candidate = await findShareTemplateByName(context, scope, folderId, name)
  if (!candidate || !Number.isSafeInteger(candidate.id) || candidate.id <= 0) return undefined
  const { ok, item } = await window.maxlabel.share.content.get(context, candidate.id)
  if (ok && item && item.id === candidate.id && item.scope === scope && (item.folderId ?? 0) === (folderId ?? 0) &&
    item.contentType === 1 && item.name === name && item.content === content) {
    return candidate.id
  }
  return undefined
}

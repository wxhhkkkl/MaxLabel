import type { MallContext, ShareContentItem, ShareFolderItem, ShareSpaceOverview } from '../../../../shared/ipcContract'

export type ShareLibraryScope = 1 | 2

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
    const found = page.items.find((item) => item.name === target && (!rootOnly || item.folderId == null))
    if (found) return found
    if (page.items.length < pageSize || page.total <= pageNo * pageSize) return undefined
  }
}

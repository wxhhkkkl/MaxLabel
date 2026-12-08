import type { ShareSpaceOverview } from '../../../../shared/ipcContract'

export type TemplateLibraryScope = 1 | 2

export interface TemplateLibraryDestination {
  scope: TemplateLibraryScope
  /** 个人根目录用 null/0；企业必须是具体文件夹。 */
  folderId: number | null
  /** 目标库/文件夹的界面路径。 */
  label: string
}

export function createTemplateDestination(
  scope: TemplateLibraryScope,
  folderId: number | null | undefined,
  label: string
): TemplateLibraryDestination {
  return { scope, folderId: folderId == null || folderId === 0 ? null : folderId, label }
}

export function destinationKey(destination: TemplateLibraryDestination): string {
  return `${destination.scope}:${destination.folderId ?? 'root'}`
}

/** 个人库根目录允许 null/0；企业库必须选具体文件夹。 */
export function validateTemplateDestination(
  destination: TemplateLibraryDestination,
  overview: ShareSpaceOverview | null | undefined
): string | undefined {
  if (!overview) return 'templateLibrary.destination.loading'
  if (destination.scope === 1) {
    if (overview.personal.canUpload !== true) return 'templateLibrary.destination.personalFull'
    return undefined
  }
  const enterprise = overview.enterprise
  if (!enterprise) return 'templateLibrary.destination.enterpriseUnavailable'
  if (!enterprise.seatActive) return 'templateLibrary.destination.seatRequired'
  if (!enterprise.licenseActive) return 'templateLibrary.destination.licenseExpired'
  if (enterprise.readOnly) return 'templateLibrary.destination.readOnly'
  if (enterprise.canUpload !== true) return 'templateLibrary.destination.enterpriseFull'
  if (destination.folderId == null) return 'templateLibrary.destination.selectFolder'
  return undefined
}

/** Default template filename for new cloud saves. */
export function cloudTemplateName(docName: string | undefined, filePath?: string): string {
  const source = (filePath?.split(/[\\/]/).pop() || docName || '未命名模板').trim()
  return `${source.replace(/\.(msdx|json|lsdx)$/i, '') || '未命名模板'}.msdx`
}

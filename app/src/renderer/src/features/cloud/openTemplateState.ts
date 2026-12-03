import type { MallMember, ShareSpaceOverview } from '../../../../shared/ipcContract'

export type OpenTemplateSource = 'local' | 'personal' | 'enterprise'

export function normalizeOpenTemplateSource(value: unknown): OpenTemplateSource {
  return value === 'personal' || value === 'enterprise' ? value : 'local'
}

export function openTemplateSourceLabelKey(source: OpenTemplateSource): string {
  if (source === 'personal') return 'start.personalSpace'
  if (source === 'enterprise') return 'start.enterpriseSpace'
  return 'start.localFiles'
}

export interface LibraryAccessState {
  canBrowse: boolean
  canUpload: boolean
  /** 需要展示的提示；无提示时为 undefined。 */
  message?: string
  needsLogin: boolean
}

export function libraryAccessState(
  source: 'personal' | 'enterprise',
  member: MallMember | null,
  overview: ShareSpaceOverview | null | undefined
): LibraryAccessState {
  if (!member) return { canBrowse: false, canUpload: false, needsLogin: true, message: 'templateLibrary.access.loginRequired' }
  if (source === 'personal') {
    return { canBrowse: true, canUpload: overview?.personal.canUpload === true, needsLogin: false }
  }
  const enterprise = overview?.enterprise
  if (!enterprise) return { canBrowse: false, canUpload: false, needsLogin: false, message: 'templateLibrary.access.enterpriseUnavailable' }
  if (!enterprise.seatActive) return { canBrowse: false, canUpload: false, needsLogin: false, message: 'templateLibrary.access.seatRequired' }
  return {
    canBrowse: true,
    canUpload: enterprise.licenseActive && !enterprise.readOnly && enterprise.canUpload === true,
    needsLogin: false
  }
}

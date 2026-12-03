import type { MallContext } from '../../../../shared/ipcContract'
import { importLsdx } from '../../io/lsdxImport'
import { toMsdx } from '../../io/msdx'
import { findShareTemplateByName } from './shareLibrary'
import { runTemplateUploadBatch, type BatchTemplateUploadItem, type BatchTemplateUploadResult, type ConflictChoice } from './templateUploadBatch'
import type { TemplateLibraryScope } from './templateDestination'

export interface TemplateLibraryUploadRequest {
  context: MallContext
  scope: TemplateLibraryScope
  folderId: number | null
  paths: readonly string[]
  askConflict: (input: { name: string; existing: { id: number; name: string } }) => Promise<ConflictChoice>
  askRename?: (name: string) => Promise<string | undefined>
  isCanceled?: () => boolean
  onUpdate?: (items: readonly BatchTemplateUploadItem[]) => void
}

/** 把本机 .msdx/.lsdx 批量上传到个人/企业模板库；转换复用现有 lsdx 导入器。 */
export async function runTemplateLibraryUpload(request: TemplateLibraryUploadRequest): Promise<BatchTemplateUploadResult> {
  return runTemplateUploadBatch(request.paths, {
    async readFile(path) {
      const result = await window.maxlabel.openTemplatePath(path)
      if (!result.ok || typeof result.content !== 'string') throw new Error(result.message || '读取模板失败')
      const name = (result.filePath ?? path).split(/[\\/]/).pop() || path
      return { content: result.content, name }
    },
    async convertLsdx(content, name, path) {
      const imported = await importLsdx(content, name, { sourcePath: path })
      return { content: toMsdx(imported.doc), warnings: imported.warnings }
    },
    findExisting: (name) => findShareTemplateByName(
      request.context,
      request.scope,
      request.folderId ?? (request.scope === 1 ? 0 : null),
      name
    ),
    create: async ({ name, content }) => {
      const result = await window.maxlabel.share.content.create(request.context, {
        scope: request.scope,
        folderId: request.folderId ?? (request.scope === 1 ? 0 : null),
        contentType: 1,
        name,
        content
      })
      return { ok: result.ok, id: result.id, error: result.error }
    },
    update: async ({ id, name, content }) => {
      const result = await window.maxlabel.share.content.update(request.context, {
        id,
        scope: request.scope,
        contentType: 1,
        name,
        content
      })
      return { ok: result.ok, error: result.error }
    },
    askConflict: request.askConflict,
    askRename: request.askRename,
    isCanceled: request.isCanceled,
    onUpdate: request.onUpdate
  })
}

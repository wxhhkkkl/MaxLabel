export type TemplateUploadFormat = 'msdx' | 'lsdx'

export type TemplateUploadStatus =
  | 'pending'
  | 'converting'
  | 'uploading'
  | 'success'
  | 'failed'
  | 'skipped'

export interface BatchTemplateUploadItem {
  key: string
  sourcePath: string
  sourceName: string
  format: TemplateUploadFormat | 'unknown'
  targetName: string
  status: TemplateUploadStatus
  warnings: string[]
  error?: string
  cloudId?: number
}

export interface BatchTemplateUploadResult {
  items: BatchTemplateUploadItem[]
  successCount: number
  failureCount: number
  skippedCount: number
  canceled: boolean
  retryable: BatchTemplateUploadItem[]
}

export type ConflictChoice = 'overwrite' | 'skip' | 'rename' | 'cancel'

export interface BatchTemplateUploadDeps {
  readFile(path: string): Promise<{ content: string; name: string }>
  convertLsdx(content: string, name: string, path: string): Promise<{ content: string; warnings: string[] }>
  findExisting(name: string): Promise<{ id: number; name: string } | undefined>
  create(input: { name: string; content: string }): Promise<{ ok: boolean; id?: number; error?: string }>
  update(input: { id: number; name: string; content: string }): Promise<{ ok: boolean; error?: string }>
  askConflict(input: { name: string; existing: { id: number; name: string } }): Promise<ConflictChoice>
  askRename?(name: string): Promise<string | undefined>
  isCanceled?(): boolean
  onUpdate?(items: readonly BatchTemplateUploadItem[]): void
}

function basename(filePath: string): string {
  const index = Math.max(filePath.lastIndexOf('\\'), filePath.lastIndexOf('/'))
  return index >= 0 ? filePath.slice(index + 1) : filePath
}

export function uploadFormatOf(filePath: string): TemplateUploadFormat | 'unknown' {
  const lower = filePath.toLowerCase()
  if (lower.endsWith('.msdx')) return 'msdx'
  if (lower.endsWith('.lsdx')) return 'lsdx'
  return 'unknown'
}

export function uploadTargetName(sourceName: string): string {
  const base = sourceName.replace(/\.(msdx|lsdx|json)$/i, '').trim() || '未命名模板'
  return `${base}.msdx`
}

function normalizeRename(name: string | undefined): string | undefined {
  const base = String(name ?? '').trim().replace(/\.(msdx|lsdx|json)$/i, '').trim()
  return base ? `${base}.msdx` : undefined
}

function emit(deps: BatchTemplateUploadDeps, items: BatchTemplateUploadItem[]): void {
  deps.onUpdate?.(items.map((item) => ({ ...item, warnings: [...item.warnings] })))
}

function summarize(items: BatchTemplateUploadItem[], canceled: boolean): BatchTemplateUploadResult {
  return {
    items,
    successCount: items.filter((item) => item.status === 'success').length,
    failureCount: items.filter((item) => item.status === 'failed').length,
    skippedCount: items.filter((item) => item.status === 'skipped').length,
    canceled,
    retryable: items.filter((item) => item.status === 'failed')
  }
}

/**
 * 逐文件串行上传模板；调用方提供读取/转换/查重/创建/覆盖/冲突询问。
 * 部分失败不回滚已成功项；取消只影响未完成项。
 */
export async function runTemplateUploadBatch(
  paths: readonly string[],
  deps: BatchTemplateUploadDeps
): Promise<BatchTemplateUploadResult> {
  const items: BatchTemplateUploadItem[] = paths.map((sourcePath, index) => {
    const sourceName = basename(sourcePath)
    const format = uploadFormatOf(sourcePath)
    return {
      key: `${index}:${sourcePath}`,
      sourcePath,
      sourceName,
      format,
      targetName: uploadTargetName(sourceName),
      status: 'pending',
      warnings: []
    }
  })
  let canceled = false
  emit(deps, items)

  for (let index = 0; index < items.length; index++) {
    const item = items[index]
    if (canceled || deps.isCanceled?.()) {
      canceled = true
      for (let rest = index; rest < items.length; rest++) {
        if (items[rest].status === 'pending') {
          items[rest].status = 'skipped'
          items[rest].error = '已取消'
        }
      }
      emit(deps, items)
      break
    }
    if (item.format === 'unknown') {
      item.status = 'failed'
      item.error = '仅支持 .msdx 或 .lsdx 模板'
      emit(deps, items)
      continue
    }

    item.status = 'converting'
    emit(deps, items)
    let content: string
    try {
      const read = await deps.readFile(item.sourcePath)
      if (read.name) item.sourceName = read.name
      content = read.content
      if (item.format === 'lsdx') {
        const converted = await deps.convertLsdx(read.content, item.sourceName, item.sourcePath)
        content = converted.content
        item.warnings = converted.warnings
      }
      item.targetName = uploadTargetName(item.sourceName)
    } catch (error) {
      item.status = 'failed'
      item.error = error instanceof Error ? error.message : String(error)
      emit(deps, items)
      continue
    }

    item.status = 'uploading'
    emit(deps, items)
    try {
      let existing = await deps.findExisting(item.targetName)
      let skipped = false
      while (existing) {
        const choice = await deps.askConflict({ name: item.targetName, existing })
        if (choice === 'cancel') {
          item.status = 'skipped'
          item.error = '用户取消'
          canceled = true
          for (let rest = index + 1; rest < items.length; rest++) {
            if (items[rest].status === 'pending') {
              items[rest].status = 'skipped'
              items[rest].error = '已取消'
            }
          }
          skipped = true
          break
        }
        if (choice === 'skip') {
          item.status = 'skipped'
          item.error = '同名模板已跳过'
          skipped = true
          break
        }
        if (choice === 'overwrite') {
          const updated = await deps.update({ id: existing.id, name: item.targetName, content })
          if (!updated.ok) throw new Error(updated.error || '覆盖上传失败')
          item.status = 'success'
          item.cloudId = existing.id
          skipped = true
          break
        }
        const renamed = normalizeRename(await deps.askRename?.(item.targetName))
        if (!renamed) {
          item.status = 'skipped'
          item.error = '未提供新名称'
          skipped = true
          break
        }
        item.targetName = renamed
        existing = await deps.findExisting(renamed)
      }
      if (skipped) {
        emit(deps, items)
        if (canceled) break
        continue
      }
      const created = await deps.create({ name: item.targetName, content })
      if (!created.ok) throw new Error(created.error || '上传失败')
      item.status = 'success'
      item.cloudId = created.id
    } catch (error) {
      item.status = 'failed'
      item.error = error instanceof Error ? error.message : String(error)
    }
    emit(deps, items)
  }

  const result = summarize(items, canceled)
  return result
}

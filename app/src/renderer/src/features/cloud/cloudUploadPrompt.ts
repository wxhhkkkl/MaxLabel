/** 保存本机文件后是否提示上传到云模板库。 */
export function shouldPromptCloudUpload(input: {
  disabled: boolean
  cloudOrigin: boolean
  localFileSaved: boolean
}): boolean {
  return input.localFileSaved && !input.disabled && !input.cloudOrigin
}

export function normalizeCloudUploadPromptDisabled(value: unknown): boolean {
  return value === true
}

/** 从本机文件路径/文档名得到默认上传名；始终以 .msdx 结尾。 */
export function cloudUploadName(docName: string | undefined, filePath?: string): string {
  const source = (filePath?.split(/[\\/]/).pop() || docName || '未命名模板').trim()
  return `${source.replace(/\.(msdx|json|lsdx)$/i, '') || '未命名模板'}.msdx`
}

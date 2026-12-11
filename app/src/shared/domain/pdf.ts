/** PDF 导入的大小上限（主进程读取时校验）。 */
export const MAX_PDF_BYTES = 50 * 1024 * 1024

/** 只按文件头识别 PDF；正文解析交给渲染层的 pdf.js。 */
export function isPdfBuffer(bytes: Uint8Array): boolean {
  const header = [0x25, 0x50, 0x44, 0x46, 0x2d] // "%PDF-"
  if (!bytes || bytes.length < header.length) return false
  for (let index = 0; index < header.length; index += 1) {
    if (bytes[index] !== header[index]) return false
  }
  return true
}

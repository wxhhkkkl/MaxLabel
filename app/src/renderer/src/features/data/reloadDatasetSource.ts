import type { Dataset } from '../../../../shared/domain/datasource'
import { fileToDataset, type FileImportOptions } from '../../editor/dataImport'

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
  return bytes
}

/**
 * 「更新数据库」重新读取文件数据集（CSV/TXT/Excel）的源文件。
 * 按导入时保存的分隔符/编码/首行/工作表重新解析，并保留原数据集名称
 * （对象的数据库绑定按数据集名 + 字段名解析，名称不能变）。
 */
export async function reloadDatasetFromSource(dataset: Dataset): Promise<Dataset> {
  const sourcePath = dataset.sourcePath?.trim()
  if (!sourcePath) throw new Error('数据集没有源文件路径')
  const result = await window.maxlabel.readDatasetSource(sourcePath)
  if (!result.ok || !result.base64) throw new Error(result.message ?? '读取数据源文件失败')
  const fileName = result.fileName ?? sourcePath.split(/[\\/]/).pop() ?? 'data.csv'
  const bytes = base64ToBytes(result.base64)
  const buffer = new ArrayBuffer(bytes.length)
  new Uint8Array(buffer).set(bytes)
  const file = new File([buffer], fileName)
  const format = dataset.sourceFormat ?? {}
  const options: FileImportOptions = {
    sourcePath,
    recordsPerLabel: dataset.recordsPerLabel ?? 1,
    ...(format.delimiter ? { delimiter: format.delimiter } : {}),
    ...(format.encoding !== undefined ? { encoding: format.encoding as FileImportOptions['encoding'] } : {}),
    ...(format.hasHeader !== undefined ? { hasHeader: format.hasHeader } : {}),
    ...(format.sheetName ? { sheetName: format.sheetName } : {})
  }
  const parsed = await fileToDataset(file, options)
  if (!parsed.columns.length) throw new Error('文件为空或格式不正确')
  return { ...parsed, name: dataset.name, recordsPerLabel: dataset.recordsPerLabel ?? parsed.recordsPerLabel ?? 1 }
}

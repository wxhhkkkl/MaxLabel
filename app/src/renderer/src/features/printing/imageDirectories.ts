import type { LabelObject } from '../../../../shared/domain/objects'

// Keep a single ordered file list for every batch of a job. Images are decoded on demand.
export async function snapshotImageDirectories(objects: readonly LabelObject[]) {
  const directories = new Map<string, readonly string[]>()
  for (const object of objects) {
    if (object.type !== 'image' || object.imgType !== 'directory') continue
    const path = object.linkPath ?? ''
    if (!directories.has(path)) {
      const result = await window.maxlabel.listDirectoryImages(path)
      directories.set(path, result.paths)
      if (!result.ok && (!object.missingImage || object.missingImage === 'error')) {
        throw new Error(result.message || '无法读取图片目录：' + path)
      }
    }
    if (!directories.get(path)?.length && (!object.missingImage || object.missingImage === 'error')) {
      throw new Error('目录中没有支持的图片：' + path)
    }
  }
  return directories
}

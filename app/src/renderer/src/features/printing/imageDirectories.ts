import type { LabelObject } from '../../../../shared/domain/objects'

// Keep a single ordered file list for every batch of a job. Images are decoded on demand.
export class DirectoryManifest extends Map<string, readonly string[]> {
  readonly versions = new Map<string, readonly string[]>()
}
export async function snapshotImageDirectories(objects: readonly LabelObject[], preview?: DirectoryManifest) {
  const directories = new DirectoryManifest()
  for (const object of objects) {
    if (object.type !== 'image' || object.imgType !== 'directory') continue
    const path = object.linkPath ?? ''
    if (!directories.has(path)) {
      const result = await window.maxlabel.listDirectoryImages(path, true)
      const original = preview?.get(path)
      if (preview && (!original || !result.ok || original.length !== result.paths.length ||
          original.some((file, i) => file !== result.paths[i] || preview.versions.get(path)?.[i] !== result.versions?.[i]))) {
        throw new Error('图片目录内容已变化，请重新预览后再打印')
      }
      directories.set(path, original ?? result.paths)
      directories.versions.set(path, result.versions ?? [])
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

import { describe, expect, it } from 'vitest'
import { normalizeDocument } from '@shared/domain/document'
import { resolveImageDataSourcePath, type ImageObj } from '@shared/domain/objects'
import { resolveImageSource } from '@/rendering/fabricObjects'
import { sampleDoc } from '../../helpers/factories'

function datasourceImage(overrides: Partial<ImageObj> = {}): ImageObj {
  return {
    id: 'pic', type: 'image', x: 0, y: 0, w: 10, h: 10, rotation: 0,
    src: '', imgType: 'datasource',
    source: { kind: 'constant', value: 'aaa.jpg' },
    ...overrides
  } as ImageObj
}

describe('数据源图片路径', () => {
  it('数据源给完整路径时直接作为文件地址，给文件名时拼到图片目录后', () => {
    expect(resolveImageDataSourcePath('C:/images', 'D:/aaa.jpg')).toBe('D:/aaa.jpg')
    expect(resolveImageDataSourcePath('C:\\images', '\\\\server\\share\\aaa.jpg')).toBe('\\\\server\\share\\aaa.jpg')
    expect(resolveImageDataSourcePath('C:/images\\', 'aaa.jpg')).toBe('C:/images/aaa.jpg')
    expect(resolveImageDataSourcePath('', 'D:/aaa.jpg')).toBe('D:/aaa.jpg')
    expect(resolveImageDataSourcePath('C:/images', '  ')).toBe('')
  })

  it('resolveImageSource 用数据源解析出的文件名/路径确定图片地址', async () => {
    const capture = async (path: string) => path
    const absolute = datasourceImage({ linkPath: 'C:/images', source: { kind: 'constant', value: 'D:/aaa.jpg' } })
    expect(await resolveImageSource(absolute, undefined, capture)).toBe('D:/aaa.jpg')
    const relative = datasourceImage({ linkPath: 'C:/images', source: { kind: 'constant', value: 'aaa.jpg' } })
    expect(await resolveImageSource(relative, undefined, capture)).toBe('C:/images/aaa.jpg')
  })

  it('保存时保留图片的数据源与子串', () => {
    const doc = {
      ...sampleDoc(),
      objects: [datasourceImage({
        linkPath: 'C:/images',
        source: { kind: 'constant', value: 'aaa.jpg' },
        subSources: [{ kind: 'constant', value: '-1' }]
      })]
    }
    const normalized = normalizeDocument(JSON.parse(JSON.stringify(doc)))
    const image = normalized.objects[0] as ImageObj
    expect(image.imgType).toBe('datasource')
    expect(image.source).toEqual({ kind: 'constant', value: 'aaa.jpg' })
    expect(image.subSources).toEqual([{ kind: 'constant', value: '-1' }])
  })
})

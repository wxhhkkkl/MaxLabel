import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { optimizeDocumentImages, prepareEmbeddedImage, readValidatedImageFile } from '@/print/imageValidation'
import { sampleDoc } from '../helpers/factories'

const bmp = 'data:image/bmp;base64,' + 'A'.repeat(160)
const png = 'data:image/png;base64,AA=='
const draw = vi.fn()

describe('embedded BMP compression', () => {
  beforeEach(() => {
    draw.mockClear()
    vi.stubGlobal('Image', class {
      naturalWidth = 20
      naturalHeight = 12
      onload?: () => void
      set src(_value: string) { this.onload?.() }
    })
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: draw } as unknown as CanvasRenderingContext2D)
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(function (this: HTMLCanvasElement) {
      return this.width === 20 && this.height === 12 ? png : 'data:,'
    })
  })
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals() })

  it('preserves dimensions and converts inserted BMP files only when smaller', async () => {
    const file = new File([new Uint8Array(120)], 'test.bmp', { type: 'image/bmp' })
    expect(await readValidatedImageFile(file)).toBe(png)
    expect(draw).toHaveBeenCalledWith(expect.anything(), 0, 0)
    expect(await prepareEmbeddedImage(png)).toBe(png)
    expect(draw).toHaveBeenCalledOnce()
    vi.mocked(HTMLCanvasElement.prototype.toDataURL).mockReturnValue(png + 'A'.repeat(200))
    expect(await prepareEmbeddedImage(bmp)).toBe(bmp)
    vi.mocked(HTMLCanvasElement.prototype.toDataURL).mockImplementation(() => { throw new Error('canvas unavailable') })
    expect(await prepareEmbeddedImage(bmp)).toBe(bmp)
  })

  it('converts nested images once and leaves external references untouched', async () => {
    const base = { x: 1, y: 2, w: 3, h: 4, rotation: 0 }
    const image = { ...base, type: 'image' as const, id: '1', src: bmp }
    const nested = { ...image, id: '2' }
    const link = { ...image, id: '3', imgType: 'link' as const, linkPath: 'a.bmp' }
    const doc = sampleDoc({ objects: [image, { ...base, id: 'g', type: 'group', children: [nested, link] }] })
    await optimizeDocumentImages(doc)
    expect(image.src).toBe(png)
    expect(nested.src).toBe(png)
    expect(link.src).toBe(bmp)
    expect(draw).toHaveBeenCalledOnce()
  })
})

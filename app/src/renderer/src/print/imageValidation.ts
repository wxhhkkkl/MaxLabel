import type { LabelDoc, LabelObject } from '../types'
import { MAX_IMAGE_DECOMPRESSED_BYTES, MAX_IMAGE_PIXELS } from '../../../shared/print/limits'

const MAX_IMAGE_BYTES = 32 * 1024 * 1024
const ALLOWED_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/bmp'])

/** Read an embedded image only after validating both compressed and decoded size. */
export async function readValidatedImageFile(file: File): Promise<string> {
  if (!ALLOWED_IMAGE_TYPES.has(file.type) || file.size > MAX_IMAGE_BYTES || file.size > MAX_IMAGE_DECOMPRESSED_BYTES) {
    throw new Error('仅支持 PNG/JPG/GIF/WEBP/BMP 图片，且大小不能超过 32 MB')
  }
  const src = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result ?? ''))
    reader.onerror = () => reject(new Error('无法读取图片文件'))
    reader.readAsDataURL(file)
  })
  return prepareEmbeddedImage(src)
}

export async function validateImageDataUrl(src: string): Promise<void> {
  await validatedImage(src)
}

async function validatedImage(src: string): Promise<HTMLImageElement> {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const probe = new Image()
    probe.onload = () => {
      if (probe.naturalWidth <= 0 || probe.naturalHeight <= 0) reject(new Error('图片尺寸无效'))
      else if (probe.naturalWidth * probe.naturalHeight > MAX_IMAGE_PIXELS) reject(new Error('图片像素尺寸过大（最大 4000 万像素）'))
      else resolve(probe)
    }
    probe.onerror = () => reject(new Error('图片内容无法解码'))
    probe.src = src
  })
}

// Only replace the embedded bytes. Keep original pixel dimensions and placement.
export function smallerPng(image: CanvasImageSource, width: number, height: number, originalLength: number): string | undefined {
  if (!width || !height || width * height > MAX_IMAGE_PIXELS) return
  const canvas = document.createElement('canvas')
  try {
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.drawImage(image, 0, 0)
    const png = canvas.toDataURL('image/png')
    if (png.startsWith('data:image/png;base64,') && png.length < originalLength) return png
  } catch {
    // Low memory or unsupported canvas size. Keep the validated original.
  } finally {
    canvas.width = canvas.height = 0
  }
}

const isBmp = (src: string) => /^data:image\/(?:x-ms-)?bmp;base64,/i.test(src)

export async function prepareEmbeddedImage(src: string): Promise<string> {
  const image = await validatedImage(src)
  if (!isBmp(src)) return src
  return smallerPng(image, image.naturalWidth, image.naturalHeight, src.length) ?? src
}

/** Called on a newly parsed document, before opening its first editor tab. */
export async function optimizeDocumentImages(doc: LabelDoc): Promise<void> {
  const cache = new Map<string, string>()
  async function visit(objects: LabelObject[]) {
    for (const object of objects) {
      if (object.type === 'group') await visit(object.children)
      if (object.type !== 'image' || (object.imgType && object.imgType !== 'embed') || object.cloudImage || !isBmp(object.src)) continue
      const src = object.src
      if (!cache.has(src)) cache.set(src, await prepareEmbeddedImage(src).catch(() => src))
      object.src = cache.get(src)!
    }
  }
  await visit(doc.objects)
}

async function decodeImage(src: string): Promise<HTMLImageElement> {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const probe = new Image()
    probe.onload = () => resolve(probe)
    probe.onerror = () => reject(new Error('图片内容无法解码'))
    probe.src = src
  })
}

function monochromeVerdict(img: HTMLImageElement): 'mono' | 'color' | 'unknown' {
  const w = Math.max(1, Math.min(128, img.naturalWidth))
  const h = Math.max(1, Math.min(128, img.naturalHeight))
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) return 'unknown'
  ctx.drawImage(img, 0, 0, w, h)
  const data = ctx.getImageData(0, 0, w, h).data
  const seen = new Set<number>()
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 8) continue // 全透明像素不参与判定
    seen.add((data[i] << 16) | (data[i + 1] << 8) | data[i + 2])
    if (seen.size > 2) return 'color'
  }
  return 'mono'
}

/** 图片原始尺寸（毫米）：按 96dpi 换算，与画布/打印场景同一口径。 */
export interface ImageNaturalSizeMm { width: number; height: number }

export interface ImageInfo {
  mono: 'mono' | 'color' | 'unknown'
  naturalMm: ImageNaturalSizeMm | null
}

/**
 * 一次解码同时取「单色判定」与原始尺寸（属性页宽高联动要用后者）。
 * 无法解码时按 'unknown' / null 保守处理。
 */
export async function inspectImage(src: string): Promise<ImageInfo> {
  if (!src) return { mono: 'unknown', naturalMm: null }
  try {
    const img = await decodeImage(src)
    const naturalMm = img.naturalWidth > 0 && img.naturalHeight > 0
      ? { width: img.naturalWidth * 25.4 / 96, height: img.naturalHeight * 25.4 / 96 }
      : null
    return { mono: monochromeVerdict(img), naturalMm }
  } catch {
    return { mono: 'unknown', naturalMm: null }
  }
}

/**
 * 帮助 color_main.html：「图片只有单色的黑白图片支持可变颜色」。
 * 真正解码位图后统计非透明像素里的不同颜色数：≤2 视为单色黑白（黑/白或黑/透明）。
 * 采样上限 128×128，避免大图卡住属性对话框。
 * 返回 'mono' | 'color' | 'unknown'（unknown=无法解码，调用方按保守策略处理）。
 */
export async function detectMonochrome(src: string): Promise<'mono' | 'color' | 'unknown'> {
  return (await inspectImage(src)).mono
}

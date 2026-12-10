const BAYER_4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]

export type MonoImageMode = 'dither' | 'threshold'

function luma(data: Uint8ClampedArray, offset: number): number {
  return 0.299 * data[offset] + 0.587 * data[offset + 1] + 0.114 * data[offset + 2]
}

/**
 * 自适应阈值（Otsu）：只在 image coverage 覆盖到的像素上统计。
 * 文档页是「大片白底 + 深色细线/小字」，Otsu 能稳定落在两者之间；
 * 统计退化时回退到 160。
 */
function otsuThreshold(data: Uint8ClampedArray, coverage?: Uint8ClampedArray): number {
  const histogram = new Uint32Array(256)
  let total = 0
  for (let offset = 0; offset < data.length; offset += 4) {
    if (coverage && coverage[offset + 3] === 0) continue
    histogram[Math.max(0, Math.min(255, Math.round(luma(data, offset))))] += 1
    total += 1
  }
  if (!total) return 160
  let sum = 0
  for (let value = 0; value < 256; value += 1) sum += value * histogram[value]
  let weightBackground = 0
  let sumBackground = 0
  let best = 160
  let bestVariance = -1
  for (let value = 0; value < 256; value += 1) {
    weightBackground += histogram[value]
    if (!weightBackground) continue
    const weightForeground = total - weightBackground
    if (!weightForeground) break
    sumBackground += value * histogram[value]
    const meanBackground = sumBackground / weightBackground
    const meanForeground = (sum - sumBackground) / weightForeground
    const variance = weightBackground * weightForeground * (meanBackground - meanForeground) ** 2
    if (variance > bestVariance) {
      bestVariance = variance
      best = value
    }
  }
  if (!(bestVariance > 0)) return 160
  return Math.max(32, Math.min(240, best))
}

/**
 * 把图片像素量化成 1-bit。
 * - dither（默认）：4×4 Bayer，保留照片的明暗层次；
 * - threshold：Otsu 自适应阈值，适合文档/PDF 页——抖动会把细线和小字打散成稀疏点，
 *   预览看着清楚、打印却几乎看不清。
 * coverage 的值为 0 的像素（被上层对象遮挡或非图片区域）保持不变。
 */
export function ditherImagePixels(
  data: Uint8ClampedArray,
  width: number,
  originX: number,
  originY: number,
  coverage?: Uint8ClampedArray,
  mode: MonoImageMode = 'dither'
): void {
  const thresholdValue = mode === 'threshold' ? otsuThreshold(data, coverage) : 0
  for (let offset = 0; offset < data.length; offset += 4) {
    if (coverage && coverage[offset + 3] === 0) continue
    const index = offset / 4
    const x = originX + index % width
    const y = originY + Math.floor(index / width)
    const value = luma(data, offset)
    const threshold = mode === 'threshold' ? thresholdValue : (BAYER_4[(y & 3) * 4 + (x & 3)] + 0.5) * 16
    const color = value < threshold ? 0 : 255
    data[offset] = data[offset + 1] = data[offset + 2] = color
  }
}

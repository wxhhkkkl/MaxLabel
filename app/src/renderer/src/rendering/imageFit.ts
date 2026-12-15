export interface ImageDrawSize {
  widthPx: number
  heightPx: number
}

/**
 * 图片绘制尺寸（像素/同单位）。
 * - original：原始自然尺寸；
 * - scale：自然尺寸 × 百分比；
 * - fit / fitBox：keepAspect 时等比缩放到框内，否则拉伸铺满边框；
 *   fitBox 只允许编辑边框，内部图片按 keepAspect 决定保持比例或随边框拉伸。
 */
export function imageDrawSize(
  frameW: number,
  frameH: number,
  naturalW: number,
  naturalH: number,
  fit: 'original' | 'scale' | 'fit' | 'fitBox' | undefined,
  keepAspect: boolean,
  widthPercent = 100,
  heightPercent = 100
): ImageDrawSize {
  const fw = Math.max(1, frameW)
  const fh = Math.max(1, frameH)
  const nw = Math.max(1, naturalW)
  const nh = Math.max(1, naturalH)
  if (fit === 'scale') {
    return {
      widthPx: nw * Math.max(1, widthPercent) / 100,
      heightPx: nh * Math.max(1, heightPercent) / 100
    }
  }
  if (fit === 'fit' || fit === 'fitBox') {
    if (keepAspect) {
      const ratio = Math.min(fw / nw, fh / nh)
      return { widthPx: nw * ratio, heightPx: nh * ratio }
    }
    return { widthPx: fw, heightPx: fh }
  }
  return { widthPx: nw, heightPx: nh }
}

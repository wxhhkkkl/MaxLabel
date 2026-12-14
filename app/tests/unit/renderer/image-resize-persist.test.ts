// @vitest-environment jsdom
import * as fabric from 'fabric'
import { describe, expect, it } from 'vitest'
import { syncFromFabric } from '@/features/canvas/syncFromFabric'
import { constrainFabricResize } from '@/features/editor/resizeBehavior'
import type { ImageObj } from '@shared/domain/objects'

const SC = 96 / 25.4

/**
 * jsdom 里不需要真的加载图片：fabric.Image 只读元素的宽高。
 * natural 是原图像素，drawnMm 是当前「比例缩放」实际绘制尺寸。
 */
function imageNode(naturalPx: { w: number; h: number }, drawnMm: { w: number; h: number }): fabric.Image {
  const element = document.createElement('img')
  element.width = naturalPx.w
  element.height = naturalPx.h
  return new fabric.Image(element, {
    width: naturalPx.w,
    height: naturalPx.h,
    scaleX: (drawnMm.w * SC) / naturalPx.w,
    scaleY: (drawnMm.h * SC) / naturalPx.h,
    left: 10 * SC,
    top: 10 * SC,
    originX: 'left',
    originY: 'top'
  })
}

function scaleImage(overrides: Partial<ImageObj> = {}): ImageObj {
  return {
    id: 'img-1',
    type: 'image',
    x: 10,
    y: 10,
    w: 127,
    h: 63.5,
    rotation: 0,
    src: 'data:image/png;base64,',
    imgType: 'embed',
    imageFit: 'scale',
    keepAspect: true,
    widthPercent: 50,
    heightPercent: 50,
    ...overrides
  } as ImageObj
}

describe('比例缩放图片拖动手柄后保持新尺寸', () => {
  it('放大图片时把缩放百分比写回模型', () => {
    // 960×480px @96dpi = 254×127mm；50% = 127×63.5mm。
    const node = imageNode({ w: 960, h: 480 }, { w: 127, h: 63.5 })
    node.set({ scaleX: (node.scaleX ?? 1) * 2, scaleY: (node.scaleY ?? 1) * 2 })
    node.setCoords()

    const synced = syncFromFabric(scaleImage(), node, SC) as ImageObj
    expect(synced.widthPercent).toBeCloseTo(100, 1)
    expect(synced.heightPercent).toBeCloseTo(100, 1)
    // 模型框同步放大到新的绘制尺寸，重开后落位一致。
    expect(synced.w).toBeCloseTo(254, 1)
    expect(synced.h).toBeCloseTo(127, 1)
  })

  it('缩小图片时同样写回百分比', () => {
    const node = imageNode({ w: 960, h: 480 }, { w: 127, h: 63.5 })
    node.set({ scaleX: (node.scaleX ?? 1) / 2, scaleY: (node.scaleY ?? 1) / 2 })
    node.setCoords()

    const synced = syncFromFabric(scaleImage(), node, SC) as ImageObj
    expect(synced.widthPercent).toBeCloseTo(25, 1)
    expect(synced.heightPercent).toBeCloseTo(25, 1)
  })

  it('保持长宽比拖动后，宽高百分比仍然相等', () => {
    const node = imageNode({ w: 960, h: 480 }, { w: 127, h: 63.5 })
    const baseScaleX = node.scaleX ?? 1
    const baseScaleY = node.scaleY ?? 1
    // 用户只横向拖了 2 倍、纵向 1.2 倍（自由缩放）；保持长宽比应收成同一比例。
    node.set({ scaleX: baseScaleX * 2, scaleY: baseScaleY * 1.2 })
    const resized = constrainFabricResize({
      object: scaleImage(),
      baseWidthPx: node.width ?? 1,
      baseHeightPx: node.height ?? 1,
      scaleX: node.scaleX ?? 1,
      scaleY: node.scaleY ?? 1,
      baseScaleX,
      baseScaleY,
      corner: 'br',
      shiftKey: false,
      pixelsPerMm: SC
    })
    node.set({ scaleX: resized.scaleX, scaleY: resized.scaleY })
    node.setCoords()

    const synced = syncFromFabric(scaleImage(), node, SC) as ImageObj
    expect(synced.widthPercent).toBeCloseTo(100, 1)
    expect(synced.heightPercent).toBeCloseTo(100, 1)
    expect(synced.w / synced.h).toBeCloseTo(2, 1)
  })

  it('只移动不缩放时保留原百分比', () => {
    const node = imageNode({ w: 960, h: 480 }, { w: 127, h: 63.5 })
    node.set({ left: 30 * SC, top: 20 * SC })
    node.setCoords()

    const synced = syncFromFabric(scaleImage(), node, SC) as ImageObj
    expect(synced.widthPercent).toBeCloseTo(50, 2)
    expect(synced.heightPercent).toBeCloseTo(50, 2)
    expect(synced.x).toBeCloseTo(30, 1)
    expect(synced.y).toBeCloseTo(20, 1)
  })
})

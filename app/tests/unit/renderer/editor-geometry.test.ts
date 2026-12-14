// @vitest-environment jsdom
import * as fabric from 'fabric'
import { describe, expect, it } from 'vitest'
import type { GroupObj, TextObj } from '@shared/domain/objects'
import { boxAlignment, modelBoxOffset, syncFromFabric } from '@/features/canvas/syncFromFabric'
import { makeObject } from '@/rendering/fabricObjects'
import { barcodeObject, textObject } from '../../helpers/color'
import { rectObject } from '../../helpers/canvas'

describe('Fabric ↔ model group geometry', () => {
  it('preserves group centre, rotation and child transforms', async () => {
    const group: GroupObj = {
      id: 'group',
      type: 'group',
      x: 35,
      y: 30,
      w: 50,
      h: 20,
      rotation: 30,
      children: [
        { id: 'left', type: 'rect', x: 10, y: 20, w: 10, h: 10, rotation: 0, fill: '#fff', stroke: '#000', strokeWidth: 0 },
        { id: 'right', type: 'rect', x: 50, y: 30, w: 10, h: 10, rotation: 15, fill: '#fff', stroke: '#000', strokeWidth: 0 }
      ]
    }

    const fabricGroup = await makeObject(group, 1)
    expect(fabricGroup?.type).toBe('group')
    if (!fabricGroup) throw new Error('group was not created')
    const synced = syncFromFabric(group, fabricGroup, 1) as GroupObj

    const close = (actual: number, expected: number) => expect(Math.abs(actual - expected)).toBeLessThanOrEqual(0.02)
    close(synced.x, group.x)
    close(synced.y, group.y)
    close(synced.rotation, group.rotation)
    for (const expected of group.children) {
      const actual = synced.children.find((child) => child.id === expected.id)
      expect(actual).toBeDefined()
      if (!actual) continue
      close(actual.x, expected.x)
      close(actual.y, expected.y)
      close(actual.rotation, expected.rotation)
    }
  })

  it('keeps text and barcode model sizes unchanged after a pure move', async () => {
    const close = (actual: number, expected: number) => expect(Math.abs(actual - expected)).toBeLessThanOrEqual(0.02)

    const text = textObject({ align: 'right', verticalAlign: 'bottom' })
    const fabricText = await makeObject(text, 1)
    if (!fabricText) throw new Error('text was not created')
    const textBase = syncFromFabric(text, fabricText, 1)
    fabricText.set({ left: Number(fabricText.left ?? 0) + 50, top: Number(fabricText.top ?? 0) + 30 })
    fabricText.setCoords()
    const syncedText = syncFromFabric(text, fabricText, 1)
    close(syncedText.x - textBase.x, 50)
    close(syncedText.y - textBase.y, 30)
    close(syncedText.w, text.w)
    close(syncedText.h, text.h)

    for (const [align, expectedX] of [['left', -50], ['center', -25], ['right', 0]] as const) {
      const barcode = barcodeObject({ barcodeAlign: align })
      expect(boxAlignment(barcode)).toEqual({ x: align, y: 'middle' })
      expect(modelBoxOffset(barcode, 100, 40, 50, 20)).toEqual({ x: expectedX, y: -10 })
    }
    // LabelShop 条码对象默认「左齐」；未显式设置时不再按居中回写。
    expect(boxAlignment(barcodeObject())).toEqual({ x: 'left', y: 'middle' })

    // 方形二维码的码区顶部钉在对象框顶部（码区可能因 X 尺寸取整略高于框）。
    const qr = barcodeObject({ symbology: 'qrcode' })
    expect(boxAlignment(qr)).toEqual({ x: 'center', y: 'top' })
    // 人读文字在上方时图片顶边是文字，仍按 middle 回写。
    expect(boxAlignment(barcodeObject({ symbology: 'qrcode', barcodeOptions: { humanPosition: 'above' } }))).toEqual({ x: 'center', y: 'middle' })
  })

  it('keeps 撑满 alignment and the object frame after resizing a justify text', async () => {
    const text = textObject({ align: 'justify', textDock: 'both', w: 40, h: 8 })
    const fabricText = await makeObject(text, 1)
    if (!fabricText) throw new Error('text was not created')
    if (!(fabricText instanceof fabric.Text)) throw new Error('expected fabric.Text')
    // 单行撑满的画布框宽度 = 对象框（行宽度），高度仍是文字内容高度（不留底部空白）。
    expect((fabricText.width ?? 0) * (fabricText.scaleX ?? 1)).toBeCloseTo(40, 1)
    const contentHeight = fabricText.height ?? 0
    expect(contentHeight).toBeGreaterThan(0)
    expect(contentHeight).toBeLessThan(8)
    // 拖动手柄后走文本重算分支：对齐方式不能变成 left；横向只改框、不折成字宽，
    // 纵向仍按普通文字缩放字号（框高跟着文字走）。
    fabricText.set({ scaleX: (fabricText.scaleX ?? 1) * 1.2, scaleY: (fabricText.scaleY ?? 1) * 1.5 })
    fabricText.setCoords()
    const synced = syncFromFabric(text, fabricText, 1) as TextObj
    expect(synced.align).toBe('justify')
    expect(synced.textDock).toBe('both')
    expect(synced.w).toBeCloseTo(48, 1)
    expect(synced.h).toBeCloseTo(contentHeight * 1.5, 1)
    expect(synced.fontSize).toBeCloseTo(6, 1)
    expect(synced.fontWidthScale ?? 1).toBeCloseTo(1, 6)
  })

  it('updates multi-line text width when fabric changes the box width directly', async () => {
    // 多行 Textbox 横向拉手柄时 fabric 改的是 width（scaleX 不变），不能当成纯移动。
    const text = textObject({ textType: 'multi', align: 'center', w: 16.5, h: 4.64, source: { kind: 'constant', value: '接天莲叶无穷碧，\n映日荷花别样红' } })
    const node = await makeObject(text, 10)
    if (!node) throw new Error('text was not created')
    expect(node).toBeInstanceOf(fabric.Textbox)
    node.set({ width: (node.width ?? 0) * 2 })
    node.setCoords()
    const synced = syncFromFabric(text, node, 10) as TextObj
    expect(synced.w).toBeCloseTo(33, 1)
    expect(synced.fontWidthScale ?? 1).toBeCloseTo(1, 6)

    // 纯移动仍然保留模型框尺寸。
    const movedNode = await makeObject(text, 10)
    if (!movedNode) throw new Error('text was not created')
    movedNode.set({ left: Number(movedNode.left ?? 0) + 50, top: Number(movedNode.top ?? 0) + 20 })
    movedNode.setCoords()
    const moved = syncFromFabric(text, movedNode, 10) as TextObj
    expect(moved.w).toBe(16.5)
    expect(moved.h).toBe(4.64)
  })

  it('justifies every multi-line line to the box width (CJK without spaces)', async () => {
    const text = textObject({
      textType: 'multi',
      align: 'justify',
      textDock: 'both',
      w: 33,
      h: 8,
      fontSize: 4,
      source: { kind: 'constant', value: '接天莲叶无穷碧，\n映日荷花别样红' }
    })
    const node = await makeObject(text, 10)
    if (!(node instanceof fabric.Textbox)) throw new Error('expected fabric.Textbox')
    const boxWidth = Number(node.width ?? 0)
    expect(boxWidth).toBeCloseTo(330, 1)
    const lines = (node as unknown as { _textLines: string[][] })._textLines
    const charBounds = (node as unknown as { __charBounds: Array<Array<{ left: number; width: number }>> }).__charBounds
    expect(lines.length).toBeGreaterThanOrEqual(2)
    // 每行（含最后一行）的最后一个字符右端都应落在对象框右边缘。
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i]
      const last = charBounds[i]?.[line.length - 1]
      expect(last).toBeDefined()
      if (last) expect(last.left + last.width).toBeCloseTo(boxWidth, 1)
    }
  })

  it('keeps text position correct when it is temporarily inside an ActiveSelection', async () => {
    const close = (actual: number, expected: number) => expect(Math.abs(actual - expected)).toBeLessThanOrEqual(0.02)
    const text = textObject()
    const rect = rectObject('r', 60, 4, 10, 10)
    const fabricText = await makeObject(text, 1)
    const fabricRect = await makeObject(rect, 1)
    if (!fabricText || !fabricRect) throw new Error('objects were not created')
    const before = syncFromFabric(text, fabricText, 1)

    // 多选时 Fabric 会把对象放进 ActiveSelection：子对象的 left/top 变成组内局部坐标。
    const selection = new fabric.ActiveSelection([fabricText, fabricRect])
    selection.set({ left: Number(selection.left ?? 0) + 50, top: Number(selection.top ?? 0) + 30 })
    selection.setCoords()

    const synced = syncFromFabric(text, fabricText, 1)
    close(synced.x - before.x, 50)
    close(synced.y - before.y, 30)
    close(synced.w, text.w)
    close(synced.h, text.h)
  })

  it('moves nested groups without changing child geometry', async () => {
    const group: GroupObj = {
      id: 'outer',
      type: 'group',
      x: 20,
      y: 20,
      w: 40,
      h: 20,
      rotation: 0,
      children: [
        {
          id: 'inner',
          type: 'group',
          x: 30,
          y: 25,
          w: 15,
          h: 8,
          rotation: 0,
          children: [rectObject('leaf', 32, 27, 6, 4)]
        }
      ]
    }
    const fabricGroup = await makeObject(group, 1)
    if (!fabricGroup) throw new Error('group was not created')
    fabricGroup.set({ left: Number(fabricGroup.left ?? 0) + 30, top: Number(fabricGroup.top ?? 0) + 20 })
    fabricGroup.setCoords()
    const synced = syncFromFabric(group, fabricGroup, 1) as GroupObj
    const close = (actual: number, expected: number) => expect(Math.abs(actual - expected)).toBeLessThanOrEqual(0.02)
    close(synced.x, group.x + 30)
    close(synced.y, group.y + 20)
    const inner = synced.children[0] as GroupObj
    close(inner.w, 15)
    close(inner.h, 8)
    close(inner.children[0].w, 6)
    close(inner.children[0].h, 4)
  })
})

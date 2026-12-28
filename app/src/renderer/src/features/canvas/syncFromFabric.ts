import * as fabric from 'fabric'
import type { BarcodeObj, GroupObj, ImageObj, LabelObject, TableObj } from '../../types'
import { round2 } from '../../types'
import { isSquareMatrixCode, isTwoDimensional } from '../../editor/barcodeTypes'
import { affineRotationDegrees, applyAffine, identityAffine, invertAffine, multiplyAffine, rotationAround, type Affine2D } from '../../../../shared/domain/transform'
import { snapXSizeMil } from '../../../../shared/print/barcodeXSize'
import { isEanUpcStandardHumanText, scaleBarcodeHri } from '../../../../shared/domain/objects'

function matrixPoint(matrix: number[], x: number, y: number): { x: number; y: number } {
  return { x: matrix[0] * x + matrix[2] * y + matrix[4], y: matrix[1] * x + matrix[3] * y + matrix[5] }
}

function fabricMatrix(matrix: number[]): Affine2D {
  return { a: matrix[0], b: matrix[1], c: matrix[2], d: matrix[3], e: matrix[4], f: matrix[5] }
}

/**
 * 对象框（不含描边）的视觉中心（画布像素）。
 *
 * Fabric 的 `getCenterPoint()` 把 strokeWidth 也算进尺寸，比模型框中心偏半个描边；
 * 同步所有对象时会让没被操作的对象每轮漂移 ~0.15mm。这里扣掉描边沿对象自身轴
 * 旋转后的半个宽度，回到模型框中心。
 */
function boxCenterPoint(fabricObject: fabric.Object, matrix: number[]): { x: number; y: number } {
  const center = fabricObject.getCenterPoint()
  const stroke = Number(fabricObject.strokeWidth ?? 0)
  if (!stroke) return center
  const angle = (affineRotationDegrees(fabricMatrix(matrix)) * Math.PI) / 180
  const scaleX = Math.hypot(matrix[0], matrix[1])
  const scaleY = Math.hypot(matrix[2], matrix[3])
  const halfX = fabricObject.strokeUniform ? stroke / 2 : (stroke * scaleX) / 2
  const halfY = fabricObject.strokeUniform ? stroke / 2 : (stroke * scaleY) / 2
  return {
    x: center.x - (Math.cos(angle) * halfX - Math.sin(angle) * halfY),
    y: center.y - (Math.sin(angle) * halfX + Math.cos(angle) * halfY)
  }
}

/** 条码/文字的 fabric 画布对象尺寸是「渲染内容」尺寸（条码按缩放比等比缩小放在对象框里、
 *  文字是文本自然宽度），与模型的「对象框」并不相等。round-114 实测：拿渲染框的 left/top
 *  直接回写模型，会让一次**纯拖动**把对象框改小并位移（条码 8mm → 5.08mm、文字 11mm → 16mm）。
 *  这里统一按创建时的对齐方式把渲染框换算回模型框。 */
export function boxAlignment(object: LabelObject): { x: 'left' | 'center' | 'right'; y: 'top' | 'middle' | 'bottom' } {
  if (object.type === 'text') {
    const align = (object as { align?: string }).align
    const vAlign = (object as { verticalAlign?: string }).verticalAlign
    // 单行「撑满」的画布框就是对象框（宽高按模型设置），文字在框内按停靠对齐，
    // 所以和普通文字一样按左端回写即可。
    return {
      x: align === 'center' ? 'center' : align === 'right' ? 'right' : 'left',
      y: vAlign === 'middle' ? 'middle' : vAlign === 'bottom' ? 'bottom' : 'top'
    }
  }
  if (object.type === 'barcode') {
    const align = (object as { barcodeAlign?: string }).barcodeAlign
    const bar = object as BarcodeObj
    // 方形二维码的码区顶部钉在对象框顶部（码区可能因 X 尺寸略高于框），
    // 同步时按「图片顶边」回写，不能用 barcodeAlign=middle；人读文字在上方时
    // 图片顶边是文字而不是码区，仍沿用旧的 middle 口径。
    const square = isSquareMatrixCode(bar.symbology, bar.barcodeOptions)
    const topPinned = square && bar.barcodeOptions?.humanPosition !== 'above'
    // 一维码默认「左齐」；方形二维码默认居中。
    const x = align === 'left' ? 'left' : align === 'right' ? 'right' : align === 'center' ? 'center' : square ? 'center' : 'left'
    return { x, y: topPinned ? 'top' : 'middle' }
  }
  // 其它对象（矩形/线条/表格/图片…）的画布框就是模型框，模型 x/y 存的是框左上角
  return { x: 'left', y: 'top' }
}

/** 模型框左上角相对「渲染框」的局部位移（像素）。renderW/renderH 是渲染框尺寸，
 *  boxWpx/boxHpx 是模型框尺寸。 */
export function modelBoxOffset(
  object: LabelObject,
  renderW: number,
  renderH: number,
  boxWpx: number,
  boxHpx: number
): { x: number; y: number } {
  const align = boxAlignment(object)
  return {
    x: align.x === 'center' ? -boxWpx / 2 : align.x === 'right' ? renderW / 2 - boxWpx : -renderW / 2,
    y: align.y === 'middle' ? -boxHpx / 2 : align.y === 'bottom' ? renderH / 2 - boxHpx : -renderH / 2
  }
}

/** 创建时记在画布对象上的缩放比/宽高（fabricObjects.ts 写入）。都没变说明用户只是
 *  移动/旋转，此时模型框尺寸必须原样保留；变了才是真的改过尺寸，按渲染框换算新尺寸。
 *  多行 Textbox 横向拉手柄改的是 width（scaleX 不动），所以宽度也必须参与判断。 */
function boxUnchanged(object: LabelObject, fabricObject: fabric.Object): boolean {
  if (object.type !== 'text' && object.type !== 'barcode') return false
  const data = fabricObject as { dataBoxScaleX?: number; dataBoxScaleY?: number; dataBoxWidth?: number; dataBoxHeight?: number }
  const baseX = Number(data.dataBoxScaleX)
  const baseY = Number(data.dataBoxScaleY)
  const baseWidth = Number(data.dataBoxWidth)
  const baseHeight = Number(data.dataBoxHeight)
  if (![baseX, baseY, baseWidth, baseHeight].every(Number.isFinite)) return false
  return Math.abs(Number(fabricObject.scaleX ?? 1) - baseX) < 1e-6 &&
    Math.abs(Number(fabricObject.scaleY ?? 1) - baseY) < 1e-6 &&
    Math.abs(Number(fabricObject.width ?? 0) - baseWidth) < 1e-6 &&
    Math.abs(Number(fabricObject.height ?? 0) - baseHeight) < 1e-6
}

/**
 * 条码/文字「纯移动」回写：直接用 fabric 的 left/top 位移加到创建时的模型 x/y 上。
 *
 * 二维码画布对象的框是「码区 + 可能溢出的文字/取整边」，旋转文字的框也受字体
 * 度量影响，与模型框并不重合；用框中心减半宽高反推会在每次保存/重开时产生不同
 * 结果（Data Matrix、旋转文字尤其明显）。只有尺寸、旋转都没变时才走这条捷径；
 * 拖动缩放仍交给下面的框换算。
 */
function modelMoveDelta(object: LabelObject, fabricObject: fabric.Object, scale: number): { x: number; y: number } | null {
  if (object.type !== 'barcode' && object.type !== 'text') return null
  const baseAngle = Number((fabricObject as { dataBaseAngle?: number }).dataBaseAngle)
  const modelX = Number((fabricObject as { dataModelX?: number }).dataModelX)
  const modelY = Number((fabricObject as { dataModelY?: number }).dataModelY)
  if (![baseAngle, modelX, modelY].every(Number.isFinite)) return null
  if (!boxUnchanged(object, fabricObject)) return null
  if (Math.abs(Number(fabricObject.angle ?? 0) - baseAngle) > 1e-6) return null
  // 多选（ActiveSelection）时对象的 left/top 是组内局部坐标，只有 getCenterPoint()
  // 始终是画布坐标；用中心位移回写，文字/条码才不会在整组拖动后跳到别处。
  const baseCenterX = Number((fabricObject as { dataBaseCenterX?: number }).dataBaseCenterX)
  const baseCenterY = Number((fabricObject as { dataBaseCenterY?: number }).dataBaseCenterY)
  if (Number.isFinite(baseCenterX) && Number.isFinite(baseCenterY)) {
    const center = fabricObject.getCenterPoint()
    return {
      x: round2(modelX + (center.x - baseCenterX) / scale),
      y: round2(modelY + (center.y - baseCenterY) / scale)
    }
  }
  // 旧画布对象没有中心快照；组内对象不能用 left/top，交给矩阵回写。
  if (fabricObject.group) return null
  const baseLeft = Number((fabricObject as { dataBaseLeft?: number }).dataBaseLeft)
  const baseTop = Number((fabricObject as { dataBaseTop?: number }).dataBaseTop)
  if (![baseLeft, baseTop].every(Number.isFinite)) return null
  return {
    x: round2(modelX + (Number(fabricObject.left ?? baseLeft) - baseLeft) / scale),
    y: round2(modelY + (Number(fabricObject.top ?? baseTop) - baseTop) / scale)
  }
}

/**
 * 拖动放大/缩小方形矩阵码（QR / 微型 QR / 汉信码 / Data Matrix 方形版本）时，
 * 把对象框尺寸反写回 X 尺寸：用户拖框的意图是「码区跟着框走」，
 * 而打印/预览的码区由 X × 模组数决定。仅对显式 X（非「固定宽度」）生效；
 * 模组数来自最近一次渲染的缓存（fabric 对象上的 `dataQrModules`）。
 */
function syncQrXSize(
  object: LabelObject,
  fabricObject: fabric.Object,
  widthMm: number,
  heightMm: number
): Partial<BarcodeObj> {
  if (object.type !== 'barcode' || !isSquareMatrixCode(object.symbology, object.barcodeOptions)) return {}
  const bo = object.barcodeOptions
  if (bo?.xSizeFixed === true) return {}
  if (!((bo?.xSizeMm ?? 0) > 0 || (bo?.xSizeMil ?? 0) > 0)) return {}
  const modules = Number((fabricObject as { dataQrModules?: number }).dataQrModules)
  if (!Number.isFinite(modules) || modules < 1) return {}
  if (Math.abs(widthMm - object.w) <= 1e-6 && Math.abs(heightMm - object.h) <= 1e-6) return {}
  const xMm = Math.min(widthMm, heightMm) / modules
  if (!(xMm > 0)) return {}
  const current = bo?.xSizeMm ?? ((bo?.xSizeMil ?? 0) * 0.0254)
  const dpi = Number((fabricObject as { dataQrPrinterDpi?: number }).dataQrPrinterDpi)
  if (Number.isFinite(dpi) && dpi > 0) {
    // 按打印机整数点取整，并把对象框收成**实际码区**：框与码区一致，不会空一条边。
    const dpm = dpi / 25.4
    const raw = xMm * dpm
    // 拖动放大时向上取整，至少铺到目标框；整数点附近不跳格。
    const moduleDots = Math.max(1, Math.abs(raw - Math.round(raw)) < 0.05 ? Math.round(raw) : Math.ceil(raw))
    const x = moduleDots / dpm
    const side = round2((modules * moduleDots) / dpm)
    if (Math.abs(current - x) < 0.0005 && Math.abs(side - object.w) < 0.01 && Math.abs(side - object.h) < 0.01) return {}
    return {
      w: side,
      h: side,
      barcodeOptions: {
        ...(bo ?? {}),
        xSizeMm: Math.round(x * 1000) / 1000,
        xSizeMil: Math.round((x / 0.0254) * 100) / 100
      }
    }
  }
  if (Math.abs(current - xMm) < 0.0005) return {}
  return {
    barcodeOptions: {
      ...(bo ?? {}),
      xSizeMm: Math.round(xMm * 1000) / 1000,
      xSizeMil: Math.round((xMm / 0.0254) * 100) / 100
    }
  }
}

/**
 * 一维码横向被用户拉伸：按打印机点阵的 X 阶梯吸附，而不是连续拉伸。
 * 新 X = snap(当前 X × 新框宽 / 当前柱体自然宽度)；对象框宽也收成该 X 下的实际柱体宽度，
 * 所以拖动时宽度按 X mil 的档位跳变（LabelShop 的阶梯感）。
 */
function syncBarcodeStretch(object: LabelObject, fabricObject: fabric.Object, widthMm: number): Partial<BarcodeObj> {
  if (object.type !== 'barcode') return {}
  const bar = object as BarcodeObj
  if (isTwoDimensional(bar.symbology)) return {}
  if (isSquareMatrixCode(bar.symbology, bar.barcodeOptions)) return {}
  if (bar.barcodeOptions?.xSizeFixed === true) return {}
  const baseX = Math.abs(Number((fabricObject as { dataBoxScaleX?: number }).dataBoxScaleX ?? 1)) || 1
  const factor = Math.abs(Number(fabricObject.scaleX ?? 1)) / baseX
  if (!Number.isFinite(factor) || Math.abs(factor - 1) <= 1e-6) return {}
  // 用「当前 X 下的柱体自然宽度」和新的框宽求目标 X，再吸附到打印机支持的点阵档位。
  const symbolWidthMm = Number((fabricObject as { dataBarcodeSymbolWidthMm?: number }).dataBarcodeSymbolWidthMm)
  const currentX = bar.barcodeOptions?.xSizeMm && bar.barcodeOptions.xSizeMm > 0
    ? bar.barcodeOptions.xSizeMm
    : bar.barcodeOptions?.xSizeMil && bar.barcodeOptions.xSizeMil > 0
      ? bar.barcodeOptions.xSizeMil * 0.0254
      : 0.254
  if (symbolWidthMm > 0 && widthMm > 0 && currentX > 0) {
    const dpi = Number((fabricObject as { dataBarcodePrinterDpi?: number }).dataBarcodePrinterDpi) || 203
    const nextXMil = snapXSizeMil((currentX * widthMm / symbolWidthMm) / 0.0254, dpi)
    const nextX = nextXMil * 0.0254
    const nextSymbolWidthMm = symbolWidthMm * nextX / currentX
    return {
      w: round2(nextSymbolWidthMm),
      barcodeStretch: false,
      barcodeOptions: {
        ...(bar.barcodeOptions ?? {}),
        xSizeMm: Math.round(nextX * 1000) / 1000,
        xSizeMil: nextXMil
      }
    }
  }
  return { barcodeStretch: true }
}

/**
 * 单行「撑满」在 fabric 内部按 left 绘制（靠 origin / 字间距定位，多行 Textbox 才用
 * fabric 的 justify）。回写时不能把模型的 align 改成 textAlign，否则拖动一次手柄
 * 撑满就变成左对齐。模型仍是唯一的对齐来源。
 */
function textAlignFromFabric(object: LabelObject, text: fabric.Text): 'left' | 'center' | 'right' | 'justify' {
  if (object.type === 'text' && object.align === 'justify') return 'justify'
  return (text.textAlign as 'left' | 'center' | 'right' | 'justify') || 'left'
}

/** 单行「撑满」的画布框就是对象框；拖手柄只改框，排版由撑满规则重新计算，
 *  不能把拖动的 scaleX/scaleY 再折成 fontWidthScale/字号（会二次缩放）。 */
function isSingleLineJustifyText(object: LabelObject): boolean {
  if (object.type !== 'text' || object.align !== 'justify' || object.vertical === true) return false
  return object.textType !== 'multi' && object.lineWidth === undefined
}

function syncWorldLeaf(object: LabelObject, fabricObject: fabric.Object, scale: number, modelToWorld: Affine2D = identityAffine): LabelObject {
  const matrix = fabricObject.calcTransformMatrix()
  const inverse = invertAffine(modelToWorld)
  const worldScaleX = Math.hypot(matrix[0], matrix[1])
  const worldScaleY = Math.hypot(matrix[2], matrix[3])
  // Stroke participates in the visual anchor but is not part of the model's
  // logical width/height, matching the top-level sync behavior.
  const renderedWidth = Number(fabricObject.width ?? 0) * worldScaleX / scale
  const renderedHeight = Number(fabricObject.height ?? 0) * worldScaleY / scale
  const keepBox = boxUnchanged(object, fabricObject)
  // 方形二维码：模型框必须保持正方形。画布图片在带人读文字时是「码 + 文字」的长方形，
  // 若直接按渲染宽高回写，模型会变成非正方形并在每次重画后逐轮走样。
  const squareMatrix = !keepBox && object.type === 'barcode' && isSquareMatrixCode((object as BarcodeObj).symbology, (object as BarcodeObj).barcodeOptions)
  const squareSide = squareMatrix ? Math.max(renderedWidth, renderedHeight) : 0
  // 一维码等非方形条码的画布框是「渲染符号」宽度，和对象框 w 可能差半个打印点
  // （如 22.52mm 框 vs 22.18mm 符号）。只拖高度/上下手柄时横向缩放与自然宽度都没变，
  // 必须保留模型 w；否则第一次拉高会把 w 改成符号宽、标尺顶部选区色带跟着跳变。
  const barcodeData = fabricObject as { dataBoxScaleX?: number; dataBoxWidth?: number }
  const barcodeBaseX = Number(barcodeData.dataBoxScaleX)
  const barcodeBaseWidth = Number(barcodeData.dataBoxWidth)
  const horizontalUnchangedBarcode = object.type === 'barcode' && !squareMatrix &&
    Number.isFinite(barcodeBaseX) && Number.isFinite(barcodeBaseWidth) &&
    Math.abs(Number(fabricObject.scaleX ?? 1) - barcodeBaseX) < 1e-6 &&
    Math.abs(Number(fabricObject.width ?? 0) - barcodeBaseWidth) < 1e-6
  const width = keepBox ? object.w : squareMatrix ? squareSide : horizontalUnchangedBarcode ? object.w : renderedWidth
  const height = keepBox ? object.h : squareMatrix ? squareSide : renderedHeight
  const rotation = round2(affineRotationDegrees(fabricMatrix(matrix)) - affineRotationDegrees(modelToWorld))
  // 画布框 = 模型框的对象（图形/椭圆/线条/表格/图片）：按视觉中心回写未旋转的左上角。
  // 旋转后 Fabric 的 left/top 是为绕中心旋转补偿过的原点，直接用矩阵反算会把旋转后的角
  // 当成 x/y（组内旋转子对象同理）。
  if (object.type === 'rect' || object.type === 'ellipse' || object.type === 'line' || object.type === 'table' || object.type === 'image') {
    const centerWorld = boxCenterPoint(fabricObject, matrix)
    const center = applyAffine(inverse, { x: centerWorld.x / scale, y: centerWorld.y / scale })
    const base = {
      ...object,
      x: round2(center.x - width / 2),
      y: round2(center.y - height / 2),
      w: round2(Math.max(width, 0.1)),
      h: round2(Math.max(height, 0.1)),
      rotation
    }
    if (object.type === 'rect' || object.type === 'ellipse') {
      const shape = fabricObject as fabric.Rect
      return { ...object, ...base, fill: (shape.fill as string) || '#ffffff', stroke: (shape.stroke as string) || '#000000', strokeWidth: round2(((shape.strokeWidth ?? 0) * (shape.scaleX ?? 1)) / scale) } as LabelObject
    }
    return base
  }
  // 渲染框 / 模型框的对齐换算（见 modelBoxOffset 注释）：组内子对象同样要按模型框回写，
  // 否则拖动整组会把组里的条码/文字越拖越小。位移必须**在对象自己的局部坐标系里**算、
  // 再经矩阵变换（组/对象自身可能带旋转，直接在画布坐标里加减宽高的一半会偏）。
  const offset = modelBoxOffset(
    object,
    Number(fabricObject.width ?? 0) * Math.abs(Number(fabricObject.scaleX ?? 1)),
    Number(fabricObject.height ?? 0) * Math.abs(Number(fabricObject.scaleY ?? 1)),
    width * scale,
    height * scale
  )
  // modelBoxOffset 给的是**世界像素**位移；fabric 矩阵作用于对象局部单位（已含对象自身的
  // scaleX/scaleY）。像素位移直接喂进矩阵会被再缩放一次——组内条码/文字拖动后比组多走
  // 半个框，模型坐标与画布不一致，打印（以及重开文档）时整组内容偏右。
  const boxTopLeftPx = matrixPoint(matrix, offset.x / (worldScaleX || 1), offset.y / (worldScaleY || 1))
  const point = applyAffine(inverse, { x: boxTopLeftPx.x / scale, y: boxTopLeftPx.y / scale })
  const base = { ...object, x: round2(point.x), y: round2(point.y), w: round2(Math.max(width, 0.1)), h: round2(Math.max(height, 0.1)), rotation }
  if (object.type === 'text') {
    const text = fabricObject as fabric.Text
    return { ...object, ...base, fontFamily: text.fontFamily || 'Arial', fontSize: round2((text.fontSize ?? 10) / scale), bold: text.fontWeight === 'bold', italic: text.fontStyle === 'italic', underline: text.underline === true, align: textAlignFromFabric(object, text), color: (text.fill as string) || '#000000' } as LabelObject
  }
  return { ...base, ...syncQrXSize(object, fabricObject, width, height), ...syncBarcodeStretch(object, fabricObject, width) } as LabelObject
}

function syncWorldGroup(object: GroupObj, fabricObject: fabric.Group, scale: number, parentTransform: Affine2D = identityAffine): GroupObj {
  const center = fabricObject.getCenterPoint()
  const worldCenter = { x: center.x / scale, y: center.y / scale }
  const inverseParent = invertAffine(parentTransform)
  const groupCenter = applyAffine(inverseParent, worldCenter)
  const worldAngle = affineRotationDegrees(fabricMatrix(fabricObject.calcTransformMatrix()))
  const localRotation = round2(worldAngle - affineRotationDegrees(parentTransform))
  const modelToWorld = multiplyAffine(parentTransform, rotationAround(groupCenter.x, groupCenter.y, localRotation))
  const children = object.children.map((child) => {
    const target = fabricObject.getObjects().find((item) => (item as fabric.Object & { dataId?: string }).dataId === child.id)
    if (!target) return child
    if (child.type === 'group' && target.type === 'group') return syncWorldGroup(child, target as fabric.Group, scale, modelToWorld)
    return syncWorldLeaf(child, target, scale, modelToWorld)
  })
  const groupScaleX = Number(fabricObject.scaleX ?? 1)
  const groupScaleY = Number(fabricObject.scaleY ?? 1)
  return {
    ...object,
    x: round2(groupCenter.x),
    y: round2(groupCenter.y),
    // Fabric recomputes a group's measured bounds when a child is rotated.
    // Preserve the document dimensions for move/rotate operations and only
    // change them when the group itself was scaled.
    w: round2(Math.max(object.w * groupScaleX, 0.1)),
    h: round2(Math.max(object.h * groupScaleY, 0.1)),
    rotation: localRotation,
    children
  }
}

/**
 * 文字被拉动手柄后，把 fabric 的 scaleX/scaleY 折算回模型能表达的两种缩放：
 *
 * - 字号只跟**纵向**伸缩走（字形自然高度随字号线性变化）；
 * - `fontWidthScale` 是横向拉伸，纵向放大时按比例除回去，避免「拉高」顺手把字也拉宽。
 *
 * `dataBoxScaleX/Y` 是创建画布对象时记录的基准缩放（文字的 scaleX 初始等于 fontWidthScale），
 * 所以先除掉它再算「用户拉了多少」。
 */
export function textStretchAfterResize(
  object: { fontSize: number; fontWidthScale?: number },
  fabricScale: { scaleX?: number; scaleY?: number; dataBoxScaleX?: number; dataBoxScaleY?: number }
): { fontSize: number; fontWidthScale: number } {
  const baseX = Math.abs(fabricScale.dataBoxScaleX ?? 1) || 1
  const baseY = Math.abs(fabricScale.dataBoxScaleY ?? 1) || 1
  const stretchX = Math.abs(fabricScale.scaleX ?? 1) / baseX
  const stretchY = Math.abs(fabricScale.scaleY ?? 1) / baseY
  return {
    fontSize: round2(Math.max(0.1, object.fontSize * stretchY)),
    fontWidthScale: round2(Math.max(0.01, (object.fontWidthScale ?? 1) * stretchX / (stretchY || 1)))
  }
}

/** Fabric 对象变换后的毫米模型同步；这是画布适配器，不包含应用状态。 */
export function syncFromFabric(object: LabelObject, fabricObject: fabric.Object, scale: number): LabelObject {
  if (object.type === 'group' && fabricObject.type === 'group') return syncWorldGroup(object, fabricObject as fabric.Group, scale)
  const keepBox = boxUnchanged(object, fabricObject)
  const renderedWidth = ((fabricObject.width ?? 0) * (fabricObject.scaleX ?? 1)) / scale
  const renderedHeight = ((fabricObject.height ?? 0) * (fabricObject.scaleY ?? 1)) / scale
  // 方形二维码：模型框 = 码区（正方形）。带人读文字时画布图片是「码 + 框外文字」的长方形，
  // 不能拿「渲染高度 − 模型字号估算的文字高」反推码区：HRI 字号会被可用宽度压小
  // （clampBarcodeHumanTextStyle），按模型字号算会多减 1~2mm，每次松手都把二维码改小
  // （现场「二维码越拖越小」）。创建时记录的基准缩放 × 本次拖动的倍数才是精确的码区尺寸。
  const squareMatrix = !keepBox && object.type === 'barcode' && isSquareMatrixCode((object as BarcodeObj).symbology, (object as BarcodeObj).barcodeOptions)
  let squareSide = 0
  if (squareMatrix) {
    const baseX = Math.abs(Number((fabricObject as { dataBoxScaleX?: number }).dataBoxScaleX ?? 1)) || 1
    const baseY = Math.abs(Number((fabricObject as { dataBoxScaleY?: number }).dataBoxScaleY ?? 1)) || 1
    const factor = Math.max(
      Math.abs(Number(fabricObject.scaleX ?? 1)) / baseX,
      Math.abs(Number(fabricObject.scaleY ?? 1)) / baseY
    )
    squareSide = Math.max(0.1, object.w * factor)
  }
  // 同 syncWorldLeaf：一维码只拖高度时横向缩放/自然宽度都没变，保留模型 w，
  // 否则第一次拉高会把 w 改成符号宽，顶部标尺选区色带会跳一下。
  const topBarcodeData = fabricObject as { dataBoxScaleX?: number; dataBoxWidth?: number }
  const topBarcodeBaseX = Number(topBarcodeData.dataBoxScaleX)
  const topBarcodeBaseWidth = Number(topBarcodeData.dataBoxWidth)
  const topHorizontalUnchangedBarcode = object.type === 'barcode' && !squareMatrix &&
    Number.isFinite(topBarcodeBaseX) && Number.isFinite(topBarcodeBaseWidth) &&
    Math.abs(Number(fabricObject.scaleX ?? 1) - topBarcodeBaseX) < 1e-6 &&
    Math.abs(Number(fabricObject.width ?? 0) - topBarcodeBaseWidth) < 1e-6
  const width = keepBox ? object.w : squareMatrix ? squareSide : topHorizontalUnchangedBarcode ? object.w : renderedWidth
  const height = keepBox ? object.h : squareMatrix ? squareSide : renderedHeight
  // 条码/文字的画布框是渲染内容尺寸：位置一律按「模型框」回写（见 modelBoxOffset）。
  // 顶层对象的 x/y 是「未旋转框的左上角」，所以这里在文档坐标里直接减半个框，
  // 不能走矩阵（对象自身的旋转不该参与——旋转是绕框中心做的）。
  const boxTopLeft = (): { x: number; y: number } => {
    const center = matrixPoint(fabricObject.calcTransformMatrix(), 0, 0)
    const offset = modelBoxOffset(
      object,
      Math.abs(Number(fabricObject.width ?? 0) * Number(fabricObject.scaleX ?? 1)),
      Math.abs(Number(fabricObject.height ?? 0) * Number(fabricObject.scaleY ?? 1)),
      width * scale,
      height * scale
    )
    return { x: round2((center.x + offset.x) / scale), y: round2((center.y + offset.y) / scale) }
  }
  const base = { ...object, x: round2((fabricObject.left ?? 0) / scale), y: round2((fabricObject.top ?? 0) / scale), w: round2(Math.max(width, 0.1)), h: round2(Math.max(height, 0.1)), rotation: round2(fabricObject.angle ?? 0) }
  /**
   * 图形/椭圆/线条/表格/图片的画布框就是模型框，模型 x/y 是「未旋转框的左上角」。
   * Fabric 的 left/top 在旋转后是为绕中心旋转而补偿过的原点，不能直接当 x/y；
   * 用视觉中心减半宽高才和 rotateObjects 的约定一致。
   */
  const centerWorld = boxCenterPoint(fabricObject, fabricObject.calcTransformMatrix())
  const centerBase = {
    ...object,
    x: round2(centerWorld.x / scale - width / 2),
    y: round2(centerWorld.y / scale - height / 2),
    w: round2(Math.max(width, 0.1)),
    h: round2(Math.max(height, 0.1)),
    rotation: round2(fabricObject.angle ?? 0)
  }
  if (object.type === 'text') {
    const moved = modelMoveDelta(object, fabricObject, scale)
    if (moved) return { ...object, ...moved } as LabelObject
    if (object.arc || object.textType === 'circle') return { ...object, ...base, fontSize: round2(object.fontSize * (fabricObject.scaleY ?? 1)) } as LabelObject
    const text = fabricObject as fabric.Text
    const resized = textStretchAfterResize(object, fabricObject as never)
    // 单行撑满：横向由撑满规则重新排版（不能改 fontWidthScale），纵向拉伸手柄
    // 仍然按普通文字缩放字号，框高才会跟着文字走。
    const stretch = isSingleLineJustifyText(object) ? { fontSize: resized.fontSize } : resized
    // 多行文本若显式设过「行宽度」，拖手柄改的是画布框宽；模型 w 和 lineWidth 必须一起走，
    // 否则重绘仍按旧的 lineWidth 折行，看起来「拉不动文本框」。
    const lineWidth = !object.vertical && object.lineWidth !== undefined
      ? { lineWidth: round2(Math.max(width, 0.1)) }
      : {}
    return { ...object, ...base, ...boxTopLeft(), ...stretch, ...lineWidth, fontFamily: text.fontFamily || 'Arial', bold: text.fontWeight === 'bold', italic: text.fontStyle === 'italic', underline: text.underline === true, align: textAlignFromFabric(object, text), color: (text.fill as string) || '#000000' } as LabelObject
  }
  if (object.type === 'rect' || object.type === 'ellipse') {
    const shape = fabricObject as fabric.Rect
    return { ...object, ...centerBase, fill: (shape.fill as string) || '#ffffff', stroke: (shape.stroke as string) || '#000000', strokeWidth: round2(((shape.strokeWidth ?? 0) * (shape.scaleX ?? 1)) / scale) } as LabelObject
  }
  if (object.type === 'line') {
    const line = fabricObject as fabric.Line
    return { ...object, ...centerBase, stroke: (line.stroke as string) || '#000000', strokeWidth: round2(((line.strokeWidth ?? 0) * (line.scaleX ?? 1)) / scale) } as LabelObject
  }
  if (object.type === 'table') {
    const table = object as TableObj
    return { ...table, ...centerBase }
  }
  if (object.type === 'image') {
    // 「比例缩放」图片的绘制尺寸由 widthPercent/heightPercent 决定，w/h 只是框；
    // 拖动手柄后必须把新的绘制尺寸折回百分比，否则重绘仍按旧百分比，图片看起来拉不动。
    // 缺图占位框不是 fabric.Image（没有 getSrc），不参与百分比换算。
    const imageNode = fabricObject as fabric.Image & { getSrc?: unknown; dataImagePlaceholder?: boolean }
    const image = object as ImageObj
    if ((image.imageFit ?? 'fit') === 'scale' && imageNode.dataImagePlaceholder !== true && typeof imageNode.getSrc === 'function') {
      const naturalWidthMm = Math.max(1, Number(fabricObject.width ?? 0)) * 25.4 / 96
      const naturalHeightMm = Math.max(1, Number(fabricObject.height ?? 0)) * 25.4 / 96
      const clampPercent = (value: number) => Math.max(1, Math.min(1000, round2(value)))
      const widthPercent = clampPercent(Math.abs(renderedWidth) / naturalWidthMm * 100)
      const heightPercent = clampPercent(Math.abs(renderedHeight) / naturalHeightMm * 100)
      // 框与绘制尺寸对齐，重开后图片不会因为框/绘制尺寸不一致而偏移。
      return {
        ...image,
        ...centerBase,
        w: round2(Math.max(naturalWidthMm * widthPercent / 100, 0.1)),
        h: round2(Math.max(naturalHeightMm * heightPercent / 100, 0.1)),
        widthPercent,
        heightPercent
      } as LabelObject
    }
    return { ...object, ...centerBase }
  }
  if (object.type === 'barcode') {
    const moved = modelMoveDelta(object, fabricObject, scale)
    if (moved) return { ...object, ...moved } as LabelObject
    // 只有 EAN/UPC 标准布局（有保护条脚）随 X 尺寸/宽度同步缩放人读文字，
    // 撑满两侧保护条之间的区间；其他条码保持原字号。
    const dataScaleX = Math.abs(Number((fabricObject as { dataBoxScaleX?: number }).dataBoxScaleX ?? 1)) || 1
    const dataScaleY = Math.abs(Number((fabricObject as { dataBoxScaleY?: number }).dataBoxScaleY ?? 1)) || 1
    const widthFactor = Math.abs(Number(fabricObject.scaleX ?? 1)) / dataScaleX
    const heightFactor = Math.abs(Number(fabricObject.scaleY ?? 1)) / dataScaleY
    const scaleHri = object.showText === true &&
      isEanUpcStandardHumanText(object.symbology, object.barcodeOptions)
    const hri = scaleHri ? scaleBarcodeHri(object, widthFactor, heightFactor) : null
    return {
      ...base,
      ...(hri ? { fontSize: hri.fontSize, fontWidthScale: hri.fontWidthScale, h: hri.h } : {}),
      ...boxTopLeft(),
      ...syncQrXSize(object, fabricObject, width, height),
      ...syncBarcodeStretch(object, fabricObject, width)
    } as LabelObject
  }
  return { ...object, ...base }
}

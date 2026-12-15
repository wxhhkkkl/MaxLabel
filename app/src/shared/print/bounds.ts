/**
 * 对象（含旋转）在标签坐标系里的轴对齐包围盒（毫米）。
 *
 * 模型约定旋转绕对象框中心（渲染层 makeObject 已把 fabric 的 origin 补偿到框中心），
 * 因此包围盒也绕框中心旋转；align/verticalAlign 只影响文字排版，不改变旋转中心。
 * 逐对象位图要按真实包围盒取画布，否则旋转过的图形/文字会被裁掉或整体位移。
 */
export interface ObjectBoundsInput {
  x: number
  y: number
  w: number
  h: number
  rotation: number
  /** 水平对齐：left / center / right（保留字段兼容旧调用；不参与旋转中心计算）。 */
  align?: string
  /** 垂直对齐：top / middle / bottom（保留字段兼容旧调用；不参与旋转中心计算）。 */
  verticalAlign?: string
}

export function rotatedObjectBounds(
  object: ObjectBoundsInput,
  paddingMm = 0
): { x: number; y: number; w: number; h: number } {
  const centerX = object.x + object.w / 2
  const centerY = object.y + object.h / 2
  const radians = (object.rotation * Math.PI) / 180
  const cos = Math.cos(radians)
  const sin = Math.sin(radians)
  let minX = Number.POSITIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY
  for (const [dx, dy] of [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]]) {
    const px = dx * object.w
    const py = dy * object.h
    const rx = px * cos - py * sin
    const ry = px * sin + py * cos
    if (rx < minX) minX = rx
    if (rx > maxX) maxX = rx
    if (ry < minY) minY = ry
    if (ry > maxY) maxY = ry
  }
  return {
    x: centerX + minX - paddingMm,
    y: centerY + minY - paddingMm,
    w: maxX - minX + paddingMm * 2,
    h: maxY - minY + paddingMm * 2
  }
}


/** 打印场景里非文字对象的旋转绕框中心：90/270 交换宽高，中心不变。 */
export function centeredObjectBounds(
  object: { x: number; y: number; w: number; h: number; rotation: number },
  paddingMm = 0
): { x: number; y: number; w: number; h: number } {
  const deg = ((object.rotation % 360) + 360) % 360
  const swapped = Math.abs(deg - 90) < 0.001 || Math.abs(deg - 270) < 0.001
  const w = swapped ? object.h : object.w
  const h = swapped ? object.w : object.h
  const cx = object.x + object.w / 2
  const cy = object.y + object.h / 2
  return { x: cx - w / 2 - paddingMm, y: cy - h / 2 - paddingMm, w: w + paddingMm * 2, h: h + paddingMm * 2 }
}

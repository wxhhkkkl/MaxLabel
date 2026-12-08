import type { PurchasedLabelSpec } from '../shared/ipcContract'

export type { PurchasedLabelSpec }

/** 商城订单里的标签纸规格（供「选择规格 → 已购买标签」列表使用）。 */

/** 已支付/已发货/已完成；未支付与已取消不算「已购买」。 */
const PAID_ORDER_STATUS = new Set([10, 20, 30])

/** 商品名/规格里的「宽 × 高」；允许 40×30、100mm x 70mm、40*30。 */
const SIZE_PATTERN = /(\d+(?:\.\d+)?)\s*(?:mm)?\s*[x×*]\s*(\d+(?:\.\d+)?)\s*(?:mm)?/i

/** 只把标签纸类商品纳入「已购买标签」，碳带/打印机等跳过。 */
const LABEL_PRODUCT_PATTERN = /标签|不干胶|热敏|铜版|铜板|PET|纸/i

function positiveSize(value: string): number | undefined {
  const n = Number(value)
  return Number.isFinite(n) && n > 0 && n <= 10000 ? n : undefined
}

/** 从商品名/规格文本里解析「宽 × 高」，单位毫米。 */
export function extractLabelSizeMm(text: string): { widthMm: number; heightMm: number } | undefined {
  const match = SIZE_PATTERN.exec(text)
  if (!match) return undefined
  const widthMm = positiveSize(match[1])
  const heightMm = positiveSize(match[2])
  return widthMm === undefined || heightMm === undefined ? undefined : { widthMm, heightMm }
}

function orderTime(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string') {
    const parsed = Date.parse(value)
    return Number.isFinite(parsed) ? parsed : 0
  }
  return 0
}

/** 从商城订单列表里提取已购买的标签纸规格（按尺寸去重、按时间倒序）。 */
export function collectPurchasedLabels(orders: unknown[]): PurchasedLabelSpec[] {
  const collected: PurchasedLabelSpec[] = []
  for (const order of orders) {
    if (!order || typeof order !== 'object') continue
    const raw = order as { id?: unknown; no?: unknown; status?: unknown; createTime?: unknown; items?: unknown }
    if (typeof raw.status !== 'number' || !PAID_ORDER_STATUS.has(raw.status)) continue
    if (!Array.isArray(raw.items)) continue
    for (const item of raw.items) {
      if (!item || typeof item !== 'object') continue
      const entry = item as { spuName?: unknown; properties?: unknown }
      const productName = typeof entry.spuName === 'string' ? entry.spuName : ''
      if (!productName) continue
      const propertyText = Array.isArray(entry.properties)
        ? entry.properties
            .map((property) => {
              if (!property || typeof property !== 'object') return ''
              const value = (property as { valueName?: unknown }).valueName
              return typeof value === 'string' ? value : ''
            })
            .join(' ')
        : ''
      const source = `${productName} ${propertyText}`.trim()
      if (!LABEL_PRODUCT_PATTERN.test(source)) continue
      const size = extractLabelSizeMm(source)
      if (!size) continue
      collected.push({
        ...size,
        name: `${productName} · ${size.widthMm}×${size.heightMm}mm`,
        productName,
        ...(typeof raw.id === 'number' ? { orderId: raw.id } : {}),
        ...(typeof raw.no === 'string' ? { orderNo: raw.no } : {}),
        ...(raw.createTime !== undefined ? { createTime: raw.createTime as number | string } : {})
      })
    }
  }
  // 同一尺寸只保留最新的一单；列表按购买时间倒序。
  collected.sort((a, b) => orderTime(b.createTime) - orderTime(a.createTime))
  const seen = new Set<string>()
  return collected.filter((label) => {
    const key = `${label.widthMm}x${label.heightMm}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

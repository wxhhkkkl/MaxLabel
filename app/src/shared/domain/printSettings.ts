/** 随模板保存的高级打印选项（原版 print_dlg_dbs 一组）。 */
export interface BorderSettings {
  strokeMm?: number
  insetMm?: number
  shape?: 'label' | 'rect' | 'ellipse'
  fitPrintable?: boolean
}
export function borderSettings(value?: BorderSettings): Required<BorderSettings> {
  return {
    strokeMm: Number.isFinite(value?.strokeMm) ? Math.max(0.05, Math.min(3, value!.strokeMm!)) : 0.25,
    insetMm: Number.isFinite(value?.insetMm) ? Math.max(0, Math.min(50, value!.insetMm!)) : 0.5,
    shape: value?.shape === 'rect' || value?.shape === 'ellipse' ? value.shape : 'label',
    fitPrintable: value?.fitPrintable === true
  }
}
export interface PrintAdvancedSettings {
  border?: BorderSettings
  autoCount: boolean
  copyField: boolean
  copyFieldName: string
  firstCopyAsk: boolean
  dupcheck: boolean
  currentOnly: boolean
  updateSerial: boolean
  rotate180: boolean
  printBorder: boolean
  trackStartLabel: boolean
  headerFooter: boolean
  headerFooterTemplate: string
  headerFooterOffsetMm: number
  cropMarks: boolean
  cropMarkOffsetMm: number
}

export const DEFAULT_PRINT_ADVANCED: Readonly<PrintAdvancedSettings> = Object.freeze({
  autoCount: false,
  copyField: false,
  copyFieldName: '',
  firstCopyAsk: false,
  dupcheck: false,
  currentOnly: false,
  updateSerial: false,
  rotate180: false,
  printBorder: false,
  trackStartLabel: false,
  headerFooter: false,
  headerFooterTemplate: '&D &T &F - &P',
  headerFooterOffsetMm: 0,
  cropMarks: true,
  cropMarkOffsetMm: -5
})

const BOOLEAN_KEYS = [
  'autoCount', 'copyField', 'firstCopyAsk', 'dupcheck', 'currentOnly',
  'updateSerial', 'rotate180', 'printBorder', 'trackStartLabel',
  'headerFooter', 'cropMarks'
] as const

/** 文档里的高级打印选项归一化；不存在或不是对象时返回 undefined。 */
export function normalizePrintAdvanced(value: unknown): PrintAdvancedSettings | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const raw = value as Record<string, unknown>
  const next: PrintAdvancedSettings = { ...DEFAULT_PRINT_ADVANCED }
  if (raw.border && typeof raw.border === 'object') next.border = borderSettings(raw.border)
  for (const key of BOOLEAN_KEYS) {
    // 「打印标签边框」按产品要求不记忆：旧配置/模板里即使存了 true 也始终从 false 开始，
    // 用户要加边框需在本次打印对话框里重新勾选（勾选仍对当前打印生效）。
    if (key === 'printBorder') continue
    if (typeof raw[key] === 'boolean') (next as unknown as Record<string, unknown>)[key] = raw[key]
  }
  if (typeof raw.copyFieldName === 'string') next.copyFieldName = raw.copyFieldName.trim().slice(0, 255)
  if (typeof raw.headerFooterTemplate === 'string') next.headerFooterTemplate = raw.headerFooterTemplate.slice(0, 1024)
  if (typeof raw.headerFooterOffsetMm === 'number' && Number.isFinite(raw.headerFooterOffsetMm)) {
    next.headerFooterOffsetMm = Math.max(-1000, Math.min(1000, raw.headerFooterOffsetMm))
  }
  if (typeof raw.cropMarkOffsetMm === 'number' && Number.isFinite(raw.cropMarkOffsetMm)) {
    next.cropMarkOffsetMm = Math.max(-1000, Math.min(1000, raw.cropMarkOffsetMm))
  }
  return next
}

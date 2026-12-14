import type { CommandSet } from '../domain/printer'

/**
 * 打印机内建字体目录 + 「打印机字体 → 模拟显示字体」映射（对标 LabelShop 内置目录）。
 *
 * 打印机字体本身在打印机固件里，电脑上无法还原真实字形；字体页按**当前打印机品牌**
 * 列出该品牌的字库名，界面/预览用一个最接近的 Windows 字体近似显示。
 * `value` 是写入文档 `printerFont` 的协议值；显示字体只用于屏幕与预览，不参与指令。
 */
export interface PrinterFontEntry {
  driver: CommandSet
  /** 品牌（与打印机目录的品牌一致）；缺省为通用/跨品牌条目。 */
  brand?: string
  /** 写入文档的协议值（TSPL 的 FontN / 固件字库名等）。 */
  value: string
  /** 字体页下拉显示文案。 */
  label: string
  /** 模拟显示字体（Windows 字体名，单一字体，便于 GDI 测量）。 */
  displayFamily: string
  /** 点阵格宽/格高（dot）；缺省按等宽近似。 */
  widthDots?: number
  heightDots?: number
  /** 可缩放/按字号近似显示：示例区不再按 16 dot 基准放大。 */
  scalable?: boolean
  /** 含中文字形（字库本身可打印中文）。 */
  chinese?: boolean
}

// LabelShop 的字库记录将屏幕替代字体与固件字库编号分别保存。
const MONO = 'Courier New'
const SONG = '宋体'
const SERIF = 'Times New Roman'
const SANS = 'Arial'
const OCR_A = 'OCR A Extended'
const OCR_B = 'OCR-B-10 BT'

const TSPL_BITMAP_METRICS: Record<string, [number, number]> = {
  '0': [8, 12], '1': [8, 12], '2': [12, 20], '3': [16, 24], '4': [24, 32],
  '5': [32, 48], '6': [14, 19], '7': [21, 27], '8': [28, 36]
}

function tsplBrandFonts(brand: string, labelBrand: string, digits: number[]): PrinterFontEntry[] {
  return digits.map((digit) => {
    const [widthDots, heightDots] = TSPL_BITMAP_METRICS[String(digit)] ?? [8, 12]
    return {
      driver: 'tspl' as const,
      brand,
      value: `Font${digit}`,
      label: `${labelBrand} Font ${digit}`,
      displayFamily: (brand === 'TSC' && digit <= 2 || brand === 'XPrinter' && digit === 0) ? SANS : MONO,
      widthDots,
      heightDots
    }
  })
}

function tpclDisplayFamily(value: string): string {
  if (value <= 'F') return SERIF
  return value <= 'N' ? SANS : MONO
}

function satoDisplayFamily(value: string): string {
  return value.startsWith('X') ? SANS : MONO
}

function cjk(brand: string | undefined, value: string, label: string, displayFamily: string, size = 24): PrinterFontEntry {
  return {
    driver: 'tspl',
    ...(brand ? { brand } : {}),
    value,
    label,
    displayFamily,
    widthDots: size,
    heightDots: size,
    scalable: true,
    chinese: true
  }
}

const TSPL_BRAND_NAMES = ['TSC', 'Gprinter', 'XPrinter', 'ZJ', 'RTA', 'SPRT', 'HPRT', 'Argox', 'Leden'] as const

const GENERIC_ENTRIES: PrinterFontEntry[] = [
  ...['0', '1', '2', '3', '4', '5', '6', '7', '8'].map((digit) => {
    const [widthDots, heightDots] = TSPL_BITMAP_METRICS[digit]
    return {
      driver: 'tspl' as const,
      value: `Font${digit}`,
      label: `Font${digit}（${widthDots}×${heightDots} 点阵）`,
      displayFamily: digit === '0' ? SANS : MONO,
      widthDots,
      heightDots
    }
  }),
  cjk(undefined, 'TSS16.BF2', 'TSS16.BF2（宋体 16×16）', SONG, 16),
  cjk(undefined, 'TSS24.BF2', 'TSS24.BF2（宋体 24×24）', SONG),
  cjk(undefined, 'TST24.BF2', 'TST24.BF2（繁体 24×24）', SONG),
  { driver: 'tspl', value: 'ROMAN.TTF', label: 'ROMAN.TTF（Roman 8×12）', displayFamily: SANS, widthDots: 8, heightDots: 12, scalable: true },
  // ZPL：A–Z / 0（Zebra 字库名按字母区分；其余品牌按字母复用）。
  ...[...'ABCDEFGHIJKLMNOPQRSTUVWXYZ', ...'0123456789'].map((value) => ({
    driver: 'zpl' as const,
    value,
    label: value === '0' ? '0（可缩放）' : value,
    displayFamily: value === '0' ? SANS : value === 'E' ? OCR_B : MONO,
    scalable: value === '0'
  })),
  ...['Font0', 'Font1', 'Font2', 'Font3', 'Font4', 'Font5', 'Font6', 'Font7'].map((value) => ({ driver: 'cpcl' as const, value, label: value, displayFamily: MONO })),
  ...['1', '2', '3', '4', '5', '6'].map((value) => ({ driver: 'epl' as const, value, label: value, displayFamily: MONO })),
  ...[...'ABCDEFGHIJKLMNOPQR'].map((value) => ({ driver: 'tpcl' as const, value, label: value, displayFamily: tpclDisplayFamily(value) })),
  ...['U', 'S', 'M', 'WB', 'WL', 'XB', 'XL', 'XM', 'XS', 'XU'].map((value) => ({ driver: 'sato' as const, value, label: value, displayFamily: satoDisplayFamily(value) })),
  { driver: 'sato', value: 'OA', label: 'OA（OCR-A）', displayFamily: MONO },
  // LabelShop 的两处内置表对 OB 分别使用 Courier New 和 OCR-B-10 BT；沿用后者。
  { driver: 'sato', value: 'OB', label: 'OB（OCR-B）', displayFamily: OCR_B },
  { driver: 'pgl', value: 'OA', label: 'OA（OCR-A）', displayFamily: MONO },
  { driver: 'pgl', value: 'OB', label: 'OB（OCR-B）', displayFamily: OCR_B },
  ...['0', '1', '2', '3', '4', '5', '6', '7', '8', '000', '001', '002', '003', '004', '005', '006', '007', 'P06', 'P08', 'P10', 'P12', 'P14', 'P18'].map((value) => ({ driver: 'bpla' as const, value, label: value, displayFamily: MONO })),
  // ESC/POS：ESC M 选字库（0=A、1=B、3=部分机型扩展字库）。
  ...[['0', 'EPOS Font 0'], ['1', 'EPOS Font 1'], ['3', 'EPOS Font 3']].map(([value, label]) => ({
    driver: 'escpos' as const,
    value,
    label,
    displayFamily: MONO
  }))
]

const BRAND_ENTRIES: PrinterFontEntry[] = [
  // TSPL 系（TSC / 佳博 / 芯烨 / 资江 / RTA / SPRT / 汉印 / 立象 / 雷丹）
  ...tsplBrandFonts('TSC', 'Tsc', [0, 1, 2, 3, 4, 5, 6, 7, 8]),
  cjk('TSC', 'TSS16.BF2', 'TSS16.BF2', SONG, 16),
  cjk('TSC', 'TSS24.BF2', 'TSS24.BF2', SONG),
  cjk('TSC', 'TST24.BF2', 'TST24.BF2', SONG),
  { driver: 'tspl', brand: 'TSC', value: 'ROMAN.TTF', label: 'Tsc Roman', displayFamily: SANS, widthDots: 8, heightDots: 12, scalable: true },
  ...tsplBrandFonts('Gprinter', 'GP', [1, 2, 3, 4, 5, 6, 7, 8]),
  cjk('Gprinter', 'TSS24.BF2', 'GP TSS24', SONG),
  ...tsplBrandFonts('XPrinter', 'XP', [0, 1, 2, 3, 4, 5, 6, 7, 8]),
  { driver: 'tspl', brand: 'XPrinter', value: 'ROMAN.TTF', label: 'XP Roman', displayFamily: SANS, widthDots: 8, heightDots: 12, scalable: true },
  cjk('XPrinter', 'TSS16.BF2', 'XP TSS16(GBK)', SONG, 16),
  cjk('XPrinter', 'TSS24.BF2', 'XP TSS24(GBK)', SONG),
  cjk('XPrinter', 'TST24.BF2', 'XP TST24(BIG5)', SONG),
  ...tsplBrandFonts('ZJ', 'ZJ', [0, 1, 2, 3, 4, 5, 6, 7, 8]),
  cjk('ZJ', 'TSS24.BF2', 'ZJ TSS24(GB18030)', SONG),
  cjk('ZJ', 'TST24.BF2', 'ZJ TST24(BIG5)', SONG),
  ...tsplBrandFonts('RTA', 'RTA', [1, 2, 3, 4, 5, 6, 7, 8]),
  cjk('RTA', 'TSS24.BF2', 'RTA TSS24(GB)', SONG),
  cjk('RTA', 'TST24.BF2', 'RTA TST24(BIG5)', SONG),
  cjk('SPRT', 'TSS24.BF2', 'SPRT TSS24(GB)', SONG),
  cjk('SPRT', 'TST24.BF2', 'SPRT TST24(BIG5)', SONG),
  cjk('HPRT', 'TSS16.BF2', 'HPRT Font16', SONG, 16),
  cjk('HPRT', 'TSS24.BF2', 'HPRT Font24', SONG),
  ...tsplBrandFonts('Argox', 'Argox', [0, 1, 2, 3, 4, 5, 6]),
  { driver: 'tspl', brand: 'Argox', value: 'OCR-A', label: 'Argox OCR A', displayFamily: MONO },
  { driver: 'tspl', brand: 'Argox', value: 'OCR-B', label: 'Argox OCR B', displayFamily: OCR_B },
  { driver: 'tspl', brand: 'Leden', value: 'Arial P', label: 'LEDEN Arial P', displayFamily: SANS },
  { driver: 'tspl', brand: 'Leden', value: 'Courier', label: 'LEDEN Courier', displayFamily: MONO },
  { driver: 'tspl', brand: 'Leden', value: 'Courier New 20', label: 'LEDEN Courier New 20', displayFamily: MONO },
  // ZPL 系（Zebra / GoDEX）：ZPL 的 E=OCR-B、H=OCR-A，所以普通字库列出 A–D/F/G。
  ...['A', 'B', 'C', 'D', 'F', 'G'].map((value) => ({ driver: 'zpl' as const, brand: 'Zebra', value, label: `Zebra Font ${value}`, displayFamily: MONO })),
  { driver: 'zpl', brand: 'Zebra', value: '0', label: 'Zebra Scalable', displayFamily: SANS, scalable: true },
  { driver: 'zpl', brand: 'Zebra', value: 'H', label: 'Zebra OCR A', displayFamily: MONO },
  { driver: 'zpl', brand: 'Zebra', value: 'E', label: 'Zebra OCR B', displayFamily: OCR_B },
  ...[...'ABCDEFGHI'].map((value) => ({ driver: 'zpl' as const, brand: 'GoDEX', value, label: `EZ Font ${value}`, displayFamily: value === 'I' ? MONO : SANS })),
  // TPCL（东芝泰格）
  ...[...'ABCDEFGHIJKLMNOPQR'].map((value) => ({ driver: 'tpcl' as const, brand: 'TOSHIBA-TEC', value, label: `TEC Font ${value}`, displayFamily: tpclDisplayFamily(value) })),
  // EPL（博思得）
  ...['1', '2', '3', '4', '5', '6'].map((value) => ({ driver: 'epl' as const, brand: 'Postek', value, label: `Postek Font ${value}`, displayFamily: value === '6' ? SONG : MONO })),
  // BPLA（新北洋）
  ...['0', '1', '2', '3', '4', '5', '6', '7', '8'].map((value) => ({ driver: 'bpla' as const, brand: 'SNBC', value, label: `BY Font ${value}`, displayFamily: value === '8' ? OCR_B : MONO })),
  // CPCL（济强 / 芝柯 / 爱印 / 映之美 / 瑞工 / 维庭 / 汉印 / 启锐）
  ...['1', '2', '3', '4', '5', '6', '7'].map((value) => ({ driver: 'cpcl' as const, brand: 'JQTEK', value: `Font${value}`, label: `JQTEK Font ${value}`, displayFamily: MONO })),
  ...['16', '24'].map((value) => ({ driver: 'cpcl' as const, brand: 'ZICOX', value, label: `ZICOX Font${value}`, displayFamily: SONG })),
  ...['16', '24'].map((value) => ({ driver: 'cpcl' as const, brand: 'AIYIN', value, label: `AIYIN Font${value}`, displayFamily: SONG })),
  ...['16', '24'].map((value) => ({ driver: 'cpcl' as const, brand: 'iZM', value, label: `iZM Font${value}`, displayFamily: SONG })),
  ...['16', '24'].map((value) => ({ driver: 'cpcl' as const, brand: 'REGO', value, label: `REGO Font${value}`, displayFamily: SONG })),
  { driver: 'cpcl', brand: 'Weiting', value: '8', label: 'Weiting Font8', displayFamily: SONG },
  { driver: 'cpcl', brand: 'Weiting', value: '24', label: 'Weiting Font24', displayFamily: SONG },
  { driver: 'cpcl', brand: 'HPRT', value: '16', label: 'HPRT Font16', displayFamily: SONG },
  { driver: 'cpcl', brand: 'HPRT', value: '24', label: 'HPRT Font24', displayFamily: SONG },
  { driver: 'cpcl', brand: 'QIRUI', value: '16', label: 'QR Font16', displayFamily: SONG },
  // SATO / PGL 品牌名（值沿用协议字库代号）
  ...['U', 'S', 'M', 'WB', 'WL', 'XB', 'XL', 'XM', 'XS', 'XU'].map((value) => ({ driver: 'sato' as const, brand: 'SATO', value, label: `SATO Font ${value}`, displayFamily: satoDisplayFamily(value) })),
  { driver: 'sato', brand: 'SATO', value: 'OA', label: 'SATO OCR A', displayFamily: MONO },
  { driver: 'sato', brand: 'SATO', value: 'OB', label: 'SATO OCR B', displayFamily: OCR_B },
  { driver: 'pgl', brand: 'Printronix', value: 'OA', label: 'Printronix OCR-A', displayFamily: MONO },
  { driver: 'pgl', brand: 'Printronix', value: 'OB', label: 'Printronix OCR-B', displayFamily: OCR_B },
  // PGL FONT;FACE 93952（Courier New Bold）。
  { driver: 'pgl', brand: 'Printronix', value: '93952', label: 'Printronix Courier Bold', displayFamily: MONO }
]

/** 当前驱动下的字库目录；给定品牌时优先只列该品牌的字库（与 LabelShop 一致）。 */
export function printerFontCatalog(driver: CommandSet | undefined, brand?: string): PrinterFontEntry[] {
  if (!driver) return []
  if (brand) {
    const branded = BRAND_ENTRIES.filter((entry) => entry.driver === driver && entry.brand?.toLowerCase() === brand.toLowerCase())
    if (branded.length) return branded
  }
  return GENERIC_ENTRIES.filter((entry) => entry.driver === driver)
}

/** 当前驱动/品牌目录中新增的字库值（用于扩展现有 FontN/A-Z 列表）。 */
export function printerFontCatalogValues(driver: CommandSet | undefined, brand?: string): string[] {
  return printerFontCatalog(driver, brand).map((entry) => entry.value)
}

export function printerFontEntry(value: string | undefined, driver: CommandSet | undefined, brand?: string): PrinterFontEntry | undefined {
  if (!value || !driver) return undefined
  const key = value.toLowerCase()
  const all = [...BRAND_ENTRIES, ...GENERIC_ENTRIES].filter((entry) => entry.driver === driver)
  const match = (entry: PrinterFontEntry) => entry.value.toLowerCase() === key
  if (brand) {
    const branded = all.find((entry) => entry.brand?.toLowerCase() === brand.toLowerCase() && match(entry))
    if (branded) return branded
  }
  // 先找通用条目，再找任意品牌条目：驱动级校验（打印链路）没有品牌上下文时也能认出品牌字库。
  return all.find((entry) => !entry.brand && match(entry)) ?? all.find(match)
}

/**
 * 模拟显示字体：优先用目录映射；目录外的旧值按协议外形推断。
 * `driver` 省略时只对无歧义的值（FontN / CJK 固件名 / OCR / ROMAN）返回，
 * 单字母等跨协议值返回 null，避免把 TPCL 的 A 当成 ZPL 的点阵 A。
 */
export function printerFontDisplayFamily(value: string | undefined, driver?: CommandSet, brand?: string): string | null {
  if (!value) return null
  const entry = driver ? printerFontEntry(value, driver, brand) : undefined
  if (entry) return entry.displayFamily
  if (/\.BF2$/i.test(value)) return SONG
  if (/^ROMAN\.TTF$/i.test(value)) return SANS
  if (/OCR.?A/i.test(value)) return OCR_A
  if (/OCR.?B/i.test(value)) return OCR_B
  // Font0–8 只在 TSPL/CPCL 里出现，都是点阵字库，无驱动上下文也能安全映射。
  if (/^Font[0-8]$/i.test(value)) return /^Font0$/i.test(value) ? SANS : MONO
  if (driver && /^\d{1,3}$/.test(value)) return MONO
  if (driver) return /^[A-Z0-9]{1,3}$/i.test(value) ? MONO : SANS
  // 无驱动上下文时只处理无歧义的值；单字母可能是 ZPL/TPCL/SATO，返回 null 交给原字体。
  return null
}

/** 点阵字库的模拟显示尺寸（编辑器/预览按「字库格高 / 16 dot」放大，贴近打印最小字号）。 */
export function printerFontSimulation(value: string | undefined, driver?: CommandSet, brand?: string): { fontFamily: string; widthDots: number; heightDots: number } | null {
  if (!value) return null
  const entry = driver ? printerFontEntry(value, driver, brand) : undefined
  if (entry) {
    if (entry.scalable || !entry.widthDots || !entry.heightDots) return null
    return { fontFamily: entry.displayFamily, widthDots: entry.widthDots, heightDots: entry.heightDots }
  }
  // 无驱动上下文：FontN 只在 TSPL/CPCL 出现，格规格相同，可安全近似。
  const bitmap = /^Font([0-8])$/i.exec(value)
  if (bitmap) {
    const [widthDots, heightDots] = TSPL_BITMAP_METRICS[bitmap[1]] ?? [8, 12]
    return { fontFamily: bitmap[1] === '0' ? SANS : MONO, widthDots, heightDots }
  }
  return null
}

/**
 * TSPL Font0–8 的整数放大倍率，与打印指令 `TEXT ... x-multiplier,y-multiplier` 完全一致。
 * 0 号字库按 12 点字高、1–8 按 16 点基准；画布/预览也必须用同一个整数倍率，
 * 否则显示宽度和打印宽度的取整差会让居中文本整体偏移（字号越大偏得越多）。
 */
export function tsplBitmapFontMultiplier(value: string | undefined, fontSizeMm: number, dpi: number): number | null {
  const match = /^Font([0-8])$/i.exec(value ?? '')
  if (!match) return null
  const dots = Math.round(fontSizeMm * dpi / 25.4)
  const base = match[1] === '0' ? 12 : 16
  return Math.max(1, Math.round(dots / base))
}

/** 画布/预览里点阵字库应显示的等效字号（毫米），与 TSPL 打印的整数倍率一致。 */
export function tsplBitmapFontDisplayMm(value: string | undefined, fontSizeMm: number, dpi: number): number | null {
  const match = /^Font([0-8])$/i.exec(value ?? '')
  if (!match) return null
  const [, heightDots] = TSPL_BITMAP_METRICS[match[1]] ?? [8, 12]
  const multiplier = tsplBitmapFontMultiplier(value, fontSizeMm, dpi)
  return multiplier === null ? null : (heightDots * multiplier) / (dpi / 25.4)
}

/** 字体页下拉优先使用的品牌名（供 UI 判断当前是否可按品牌过滤）。 */
export function knownPrinterFontBrands(): string[] {
  return [...new Set(BRAND_ENTRIES.map((entry) => entry.brand).filter((brand): brand is string => Boolean(brand)))]
}

export { TSPL_BRAND_NAMES }

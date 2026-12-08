import { useEffect, useMemo, useRef, useState } from 'react'
import { paperPath, type PaperGeometry, type PaperShape } from '../../../shared/domain/paper'
import { bannerJointGeometry, bannerJointOrientation } from '../../../shared/domain/banner'
import type { LabelFormatRecord } from '../../../shared/domain/labelFormats.generated'
import { previewAnnotationLayout } from './previewAnnotation'
import { PAPER_HOLE_OPTIONS, PAPER_SHAPE_OPTIONS, holeSelectionOf, maxHoleSizeMm, withHoleSelection, type PaperHoleSelection } from './paperHoleFields'

/** 预览 svg 的最大像素尺寸（字号按实际渲染尺寸换算，见 previewAnnotation.ts）。
 *  实际画框按 viewBox 等比收缩，避免固定 430×345 时四周大片空白。 */
const PREVIEW_BOX_W = 380
const PREVIEW_BOX_H = 230
import { readDefaultPrinter, writeDefaultPrinter } from '../features/shell/printerPreferences'
import { applyPrinterSelection } from '../features/printing/printerSelectMode'
import { readLastLabelFormat, writeLastLabelFormat } from '../features/label-formats/lastFormat'
import { loadPrinterList, peekPrinterList, type PrinterListSnapshot } from '../features/shell/printerCache'
import { CONFIGURED_PRINTER_VALUE, mediaSupportOfSelection, mediaTypeOfSelection } from '../features/label-formats/mediaType'
import { distinctBrands, distinctCategories, formatsByMedia, nextFormatForMedia } from '../features/label-formats/catalog'
import { BANNER_FORMATS } from '../../../shared/domain/labelFormats.banner'
import { computePreviewGeometry, labelCellPositions } from '../features/label-formats/previewGeometry'
import {
  configFromCatalogEntry,
  installedBuiltInPrinters,
  builtInPrinterById,
  builtInPrinterValue,
  parseBuiltInPrinterValue,
  pickInitialPrinterValue,
  usbPortForCatalogEntry
} from '../features/shell/installedPrinters'
import { localizePropertyLabel } from '../../../shared/i18n/property.en-US'
import { useDialogDrag } from '../features/shell/useDialogDrag'
import { useI18n } from '../features/i18n/useI18n'
import LText from '../features/i18n/LText'
import { blankTemplate } from '../editor/demoTemplate'
import type { PurchasedLabelSpec } from '../../../shared/ipcContract'
import type { LabelDoc, PrinterConfig } from '../types'

export type LabelPreset = LabelFormatRecord

export interface LabelFormatSelection {
  rows: number
  cols: number
  rowGapMm?: number
  colGapMm?: number
  pagesPerBox?: number
  formatKind: 'preset' | 'custom'
  formatCode?: string
  pageWidthMm?: number
  pageHeightMm?: number
  pageLeftMm?: number
  pageTopMm?: number
  /** 打印位置微调（毫米）。 */
  offsetXMm?: number
  offsetYMm?: number
  /** 介质：0 卷筒 / 1 平张 / 2 条幅·飘带；随文档保存，编辑格式时恢复介质页签。 */
  mediaType?: 0 | 1 | 2
}

/** 「标签格式设置」编辑现有标签时的初值（来自当前文档，而不是目录默认值）。 */
export interface LabelFormatInitial {
  widthMm: number
  heightMm: number
  rows: number
  cols: number
  rowGapMm: number
  colGapMm: number
  pagesPerBox?: number
  pageWidthMm?: number
  pageHeightMm?: number
  pageLeftMm?: number
  pageTopMm?: number
  /** 打印位置微调（毫米）。 */
  offsetXMm?: number
  offsetYMm?: number
  shape?: PaperShape
  innerShape?: 'circle' | 'rectangle'
  innerDiameterMm?: number
  /** 介质：0 卷筒 / 1 平张 / 2 条幅·飘带 */
  mediaType?: 0 | 1 | 2
  /** 当前文档绑定的打印机的名字（标签格式设置初值；与右侧打印面板共用同一份设置）。 */
  printerName?: string
  /** 双联条幅：单联/双联；widthMm/heightMm 此时是单条尺寸。 */
  jointMode?: 'single' | 'double'
  jointWidthMm?: number
  jointOrientation?: 'vertical' | 'horizontal'
  labelColor?: string
  formatKind?: 'preset' | 'custom'
}

/** 「选择规格」下拉的四种来源。 */
type SpecMode = 'brand' | 'purchased' | 'custom' | 'recent'

export interface RecentLabelFormat {
  code?: string
  name: string
  mediaType: 0 | 1 | 2
  widthMm: number
  heightMm: number
  cols: number
  rows: number
  colGapMm: number
  rowGapMm: number
  pageWidthMm?: number
  pageHeightMm?: number
  pageLeftMm: number
  pageTopMm: number
  offsetXMm: number
  offsetYMm: number
  shape: PaperShape
  hole: PaperHoleSelection
  holeSizeMm: number
  labelColor: string
  savedAt: number
}

export const SPEC_MODE_STORAGE_KEY = 'maxlabel.labelFormatSpecMode'
export const RECENT_FORMATS_STORAGE_KEY = 'maxlabel.recentLabelFormats'

function readSpecMode(): SpecMode {
  try {
    const value = localStorage.getItem(SPEC_MODE_STORAGE_KEY)
    return value === 'purchased' || value === 'custom' || value === 'recent' ? value : 'brand'
  } catch {
    return 'brand'
  }
}

function readRecentFormats(): RecentLabelFormat[] {
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT_FORMATS_STORAGE_KEY) ?? '[]') as unknown
    if (!Array.isArray(raw)) return []
    return raw
      .filter((item): item is RecentLabelFormat => Boolean(
        item && typeof item === 'object' &&
        typeof (item as RecentLabelFormat).name === 'string' &&
        typeof (item as RecentLabelFormat).widthMm === 'number' &&
        typeof (item as RecentLabelFormat).heightMm === 'number'
      ))
      .slice(0, 8)
  } catch {
    return []
  }
}

interface Props {
  onSelect: (w: number, h: number, paper?: PaperGeometry, printerName?: string, format?: LabelFormatSelection) => void
  onClose: () => void
  /** 打开打印机设置：软件安装的打印机传入它的配置；系统打印机由调用方决定弹出的设置页。 */
  onPrinterSettings?: (printer?: PrinterConfig) => void
  /** 打开「安装 MaxLabel 打印机」对话框 */
  onInstallPrinter?: (printerName?: string) => void
  defaultW?: number
  defaultH?: number
  defaultShape?: PaperGeometry['shape']
  /** new = 新建标签；edit = 修改当前标签的格式（确认后作用于现有文档） */
  mode?: 'new' | 'edit'
  /** edit 模式的初值；不传则仍按打印机推断的目录默认值 */
  initial?: LabelFormatInitial
  /** 商城上下文；用于「已购买标签」和「去购买」。 */
  mallContext?: { baseUrl: string; tenantId: number }
}

/** 光盘类标签在格式库里标 corner=2，名称形如「…117mm/40mm…」，斜杠后即中心孔直径。
 *  形状只有三档，因此这里落成「圆形 + 圆洞」，而不是另立一档光盘形状。
 *  **用词口径**：真机 UI 第一档写作「方角矩形」，帮助 label_page_label.html 写作「直角矩形」
 *  —— 帮助与真机用词不一致，按「真机 UI 为准」取「方角矩形」（见 parity/diffs.md DIFF-67）。 */
function centerHoleMm(format: LabelFormatRecord): number {
  const matched = /(\d+(?:\.\d+)?)\s*mm\s*\/\s*(\d+(?:\.\d+)?)\s*mm/.exec(format.name)
  const hole = matched ? Number(matched[2]) : NaN
  return Number.isFinite(hole) && hole > 0 ? hole : 15
}

function paperFor(format: LabelFormatRecord | undefined, fallback: PaperGeometry['shape']): PaperGeometry {
  if (!format) return { shape: fallback }
  if (format.corner === 2) return { shape: 'ellipse', innerDiameterMm: centerHoleMm(format) }
  if (format.corner === 1) return { shape: 'roundRect' }
  return { shape: 'rect' }
}

function fixedMm(value: number): string {
  return value.toFixed(2)
}

/** 规格参数草稿：选类型时带出默认值，用户可改。 */
interface LabelFormatDraft {
  widthMm: number
  heightMm: number
  cols: number
  rows: number
  colGapMm: number
  rowGapMm: number
  /** 平张才有：每盒页数 */
  pagesPerBox?: number
  pageWidthMm: number
  pageHeightMm: number
  pageLeftMm: number
  pageTopMm: number
  /** 打印位置微调（毫米）：叠加在页面左空/上空之上的整页偏移。 */
  offsetXMm: number
  offsetYMm: number
  /** 标签形状 / 孔洞（与「标签格式设置」同一套语义） */
  shape: PaperShape
  hole: PaperHoleSelection
  holeSizeMm: number
  /** 条幅/飘带联数：单联 = 一条，双联 = 两条 + 中间不可打印中缝。 */
  bannerJoint: 'single' | 'double'
  /** 只影响预览与编辑背景，不参与实际打印底色 */
  labelColor: string
}

/** 卷筒的默认规格：高级热敏纸标签（6060xx）里的 40×30，默认按双列 */
const ROLL_DEFAULT_CODE = '606015'

type PaperPreset = 'a4' | 'a5' | 'letter' | 'custom'
const PAPER_PRESET_SIZES: Record<Exclude<PaperPreset, 'custom'>, { widthMm: number; heightMm: number }> = {
  a4: { widthMm: 210, heightMm: 297 },
  a5: { widthMm: 148, heightMm: 210 },
  letter: { widthMm: 215.9, heightMm: 279.4 }
}

function detectPaperPreset(widthMm: number, heightMm: number): PaperPreset {
  const same = (a: number, b: number) => Math.abs(a - b) < 0.01
  if (same(widthMm, 210) && same(heightMm, 297)) return 'a4'
  if (same(widthMm, 148) && same(heightMm, 210)) return 'a5'
  if (same(widthMm, 215.9) && same(heightMm, 279.4)) return 'letter'
  return 'custom'
}

/** 选中项 → 参数草稿；卷筒默认那条会套用 40×30 双列（目录里没有这个组合） */
function draftForSelection(format: LabelFormatRecord, mediaType: 0 | 1 | 2, fallbackShape: PaperShape): LabelFormatDraft {
  const base = draftFromFormat(format, mediaType, fallbackShape)
  if (mediaType === 0 && format.code === ROLL_DEFAULT_CODE) {
    // 卷筒默认按双列排版（与 604003 双列卷筒同几何）：纸宽 = 宽×列 + 列距 + 2×左空
    const cols = 2
    return {
      ...base,
      widthMm: 40,
      heightMm: 30,
      cols,
      rows: 1,
      pageWidthMm: cols * 40 + (cols - 1) * base.colGapMm + 2 * base.pageLeftMm,
      pageHeightMm: 30
    }
  }
  return base
}

/** 双联中缝宽度取「列距」（竖条）或「行距」（横条），与用户选择一致。 */
function bannerJointWidthMmOf(draft: Pick<LabelFormatDraft, 'widthMm' | 'heightMm' | 'colGapMm' | 'rowGapMm'>): number {
  return bannerJointOrientation(draft.widthMm, draft.heightMm) === 'vertical' ? draft.colGapMm : draft.rowGapMm
}

/**
 * 参数草稿 → 实际画布尺寸。条幅双联时宽/高是单条尺寸，画布是 2×单条+中缝；
 * 卷筒/平张仍按行列拼版。
 */
function effectiveDraftSize(draft: LabelFormatDraft, mediaType: 0 | 1 | 2): {
  widthMm: number
  heightMm: number
  jointWidthMm: number
  jointOrientation?: 'vertical' | 'horizontal'
} {
  if (mediaType === 2) {
    if (draft.bannerJoint !== 'double') {
      return { widthMm: draft.widthMm, heightMm: draft.heightMm, jointWidthMm: 0 }
    }
    const joint = bannerJointWidthMmOf(draft)
    return bannerJointGeometry(draft.widthMm, draft.heightMm, joint)
  }
  return {
    widthMm: draft.cols * draft.widthMm + Math.max(0, draft.cols - 1) * draft.colGapMm,
    heightMm: draft.rows * draft.heightMm + Math.max(0, draft.rows - 1) * draft.rowGapMm,
    jointWidthMm: 0
  }
}

/** 已有标签 → 参数草稿：几何全部取自当前文档，孔洞/颜色一并回填。 */
function draftFromInitial(initial: LabelFormatInitial, mediaType: 0 | 1 | 2, fallbackShape: PaperShape): LabelFormatDraft {
  const cols = Math.max(1, initial.cols)
  const rows = Math.max(1, initial.rows)
  const pageLeftMm = initial.pageLeftMm ?? 0
  const pageTopMm = initial.pageTopMm ?? 0
  const paper: PaperGeometry = {
    shape: initial.shape ?? fallbackShape,
    ...(initial.innerDiameterMm && initial.innerDiameterMm > 0
      ? { innerDiameterMm: initial.innerDiameterMm, ...(initial.innerShape ? { innerShape: initial.innerShape } : {}) }
      : {}),
    ...(initial.labelColor ? { labelColor: initial.labelColor } : {})
  }
  const double = mediaType === 2 && (initial.jointMode === 'double' || (initial.jointWidthMm ?? 0) > 0)
  const bannerJoint = double ? 'double' : 'single'
  const effective = double
    ? bannerJointGeometry(initial.widthMm, initial.heightMm, initial.jointWidthMm ?? 0)
    : {
        widthMm: cols * initial.widthMm + (cols - 1) * initial.colGapMm,
        heightMm: rows * initial.heightMm + (rows - 1) * initial.rowGapMm
      }
  return {
    widthMm: initial.widthMm,
    heightMm: initial.heightMm,
    cols,
    rows,
    colGapMm: initial.colGapMm,
    rowGapMm: initial.rowGapMm,
    ...(initial.pagesPerBox !== undefined ? { pagesPerBox: initial.pagesPerBox } : {}),
    pageWidthMm: initial.pageWidthMm ?? (mediaType === 1 ? 210 : effective.widthMm + 2 * pageLeftMm),
    pageHeightMm: initial.pageHeightMm ?? (mediaType === 1 ? 297 : effective.heightMm),
    pageLeftMm,
    pageTopMm,
    offsetXMm: initial.offsetXMm ?? 0,
    offsetYMm: initial.offsetYMm ?? 0,
    shape: paper.shape ?? fallbackShape,
    hole: holeSelectionOf(paper, initial.widthMm, initial.heightMm),
    holeSizeMm: initial.innerDiameterMm ?? 0,
    bannerJoint,
    labelColor: initial.labelColor ?? '#ffffff'
  }
}

function draftFromFormat(format: LabelFormatRecord, mediaType: 0 | 1 | 2, fallbackShape: PaperShape): LabelFormatDraft {
  const cols = Math.max(1, format.cols)
  const rows = Math.max(1, format.rows)
  const paper = paperFor(format, fallbackShape)
  // 条幅目录里的「双条」规格（cols/rows=2）现在表示双联，而不是两枚相同标签。
  const bannerJoint = mediaType === 2 && (cols > 1 || rows > 1) ? 'double' : 'single'
  const bannerEffective = bannerJoint === 'double'
    ? bannerJointGeometry(format.labelWidthMm, format.labelHeightMm, cols > 1 ? format.colGapMm : format.rowGapMm)
    : { widthMm: format.labelWidthMm, heightMm: format.labelHeightMm }
  return {
    widthMm: format.labelWidthMm,
    heightMm: format.labelHeightMm,
    cols,
    rows,
    colGapMm: format.colGapMm,
    rowGapMm: format.rowGapMm,
    ...(format.type === 1 ? { pagesPerBox: format.totalLabels } : {}),
    // 卷筒/条幅：纸面按网格算，左右各留一份左空；平张：纸张尺寸沿用格式（A4 等）
    pageWidthMm: mediaType === 0
      ? cols * format.labelWidthMm + (cols - 1) * format.colGapMm + 2 * format.pageLeftMm
      : mediaType === 2
        ? bannerEffective.widthMm + 2 * format.pageLeftMm
        : (format.pageWidthMm || 210),
    pageHeightMm: mediaType === 0
      ? rows * format.labelHeightMm + (rows - 1) * format.rowGapMm
      : mediaType === 2 ? bannerEffective.heightMm : (format.pageHeightMm || 297),
    pageLeftMm: format.pageLeftMm,
    pageTopMm: format.pageTopMm,
    offsetXMm: 0,
    offsetYMm: 0,
    shape: paper.shape ?? fallbackShape,
    hole: holeSelectionOf(paper, format.labelWidthMm, format.labelHeightMm),
    holeSizeMm: paper.innerDiameterMm ?? 0,
    bannerJoint,
    labelColor: '#ffffff'
  }
}

/**
 * 「查询常见品牌规格」清单：按当前介质列出目录里的规格，可按品牌 / 类型 / 规格名筛选，
 * 选中一条就把介质、类型、参数一起带出来。
 */
function FormatPickerDialog({ formats, onPick, onClose }: {
  formats: readonly LabelFormatRecord[]
  onPick: (format: LabelFormatRecord) => void
  onClose: () => void
}) {
  const { language } = useI18n()
  const L = (text: string) => localizePropertyLabel(text, language)
  const [keyword, setKeyword] = useState('')
  const [brandId, setBrandId] = useState<number | 'all'>('all')
  const [categoryId, setCategoryId] = useState<number | 'all'>('all')
  const brands = useMemo(() => distinctBrands(formats), [formats])
  // 类型随品牌联动：选了品牌就只列该品牌下的类型
  const categories = useMemo(
    () => distinctCategories(brandId === 'all' ? formats : formats.filter((format) => format.brandId === brandId)),
    [formats, brandId]
  )
  const rows = useMemo(() => {
    const needle = keyword.trim().toLowerCase()
    return formats
      .filter((format) => brandId === 'all' || format.brandId === brandId)
      .filter((format) => categoryId === 'all' || format.categoryId === categoryId)
      .filter((format) => !needle || `${format.brandName}${format.categoryName}${format.name}${format.code}`.toLowerCase().includes(needle))
      .slice(0, 300)
  }, [formats, keyword, brandId, categoryId])
  return (
    <div data-testid="format-picker-dialog" style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.35)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 320 }}>
      <div role="dialog" aria-modal="true" aria-label={L('查询常见品牌规格')} style={{ background: '#F5F5F5', width: 660, maxWidth: '94vw', maxHeight: '86vh', display: 'flex', flexDirection: 'column', boxShadow: '0 12px 48px rgba(0,0,0,0.35)' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 14px', borderBottom: '1px solid #D7D7D7' }}>
          <span style={{ fontSize: 15 }}><LText text="查询常见品牌规格"/></span>
          <button type="button" aria-label={L('关闭')} onClick={onClose} style={{ border: 0, background: 'transparent', fontSize: 22, lineHeight: 1, cursor: 'pointer' }}>×</button>
        </div>
        <div style={{ display: 'flex', gap: 8, padding: '10px 14px 6px' }}>
          <select
            data-testid="format-picker-brand"
            value={brandId}
            onChange={(event) => { const next = event.target.value; setBrandId(next === 'all' ? 'all' : Number(next)); setCategoryId('all') }}
            style={{ padding: '6px 8px', border: '1px solid #BDBDBD', borderRadius: 2, fontSize: 13, minWidth: 150 }}
          >
            <option value="all">{L('全部品牌')}</option>
            {brands.map((brand) => <option key={brand.id} value={brand.id}>{brand.name}</option>)}
          </select>
          <select
            data-testid="format-picker-category"
            value={categoryId}
            onChange={(event) => { const next = event.target.value; setCategoryId(next === 'all' ? 'all' : Number(next)) }}
            style={{ padding: '6px 8px', border: '1px solid #BDBDBD', borderRadius: 2, fontSize: 13, minWidth: 150 }}
          >
            <option value="all">{L('全部类型')}</option>
            {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
          </select>
          <input
            data-testid="format-picker-search"
            autoFocus
            value={keyword}
            onChange={(event) => setKeyword(event.target.value)}
            placeholder={L('输入品牌 / 类型 / 规格名筛选')}
            style={{ flex: 1, minWidth: 0, boxSizing: 'border-box', padding: '6px 8px', border: '1px solid #BDBDBD', borderRadius: 2, fontSize: 13 }}
          />
        </div>
        <div style={{ overflow: 'auto', flex: 1, padding: '0 14px 12px' }}>
          {rows.length === 0 && <div data-testid="format-picker-empty" style={{ padding: 12, color: '#666', fontSize: 13 }}><LText text="没有匹配的规格"/></div>}
          {rows.map((format) => (
            <button
              key={format.code}
              type="button"
              data-testid={`format-picker-row-${format.code}`}
              onClick={() => onPick(format)}
              style={{ display: 'block', width: '100%', textAlign: 'left', padding: '6px 8px', border: '1px solid #E0E0E0', background: '#fff', marginBottom: 4, cursor: 'pointer', fontSize: 12.5 }}
            >
              <b>{format.brandName}</b>{` · ${format.categoryName} · ${format.name}`}
              <span style={{ marginLeft: 8, color: '#888' }}>{`${format.labelWidthMm}×${format.labelHeightMm}mm ${format.cols}列×${format.rows}行`}</span>
            </button>
          ))}
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', padding: '10px 14px', borderTop: '1px solid #D7D7D7' }}>
          <button type="button" onClick={onClose} style={{ padding: '6px 18px', border: '1px solid #BDBDBD', background: '#fff', cursor: 'pointer', fontSize: 13 }}><LText text="取消"/></button>
        </div>
      </div>
    </div>
  )
}

export default function NewLabelDialog({ onSelect, onClose, onPrinterSettings, onInstallPrinter, defaultW, defaultH, defaultShape = 'rect', mode = 'new', initial, mallContext }: Props) {
  const { language } = useI18n()
  const L = (text: string) => localizePropertyLabel(text, language)
  const drag = useDialogDrag()
  const [specMode, setSpecModeState] = useState<SpecMode>(readSpecMode)
  const [recentFormats, setRecentFormats] = useState<RecentLabelFormat[]>(readRecentFormats)
  const [pickedLabelName, setPickedLabelName] = useState('')
  const [purchasedLabels, setPurchasedLabels] = useState<PurchasedLabelSpec[]>([])
  const [purchasedLoading, setPurchasedLoading] = useState(false)
  const [purchasedError, setPurchasedError] = useState('')
  const [customName, setCustomName] = useState('')
  const [customMsg, setCustomMsg] = useState('')
  const [specMsg, setSpecMsg] = useState('')
  const [customTemplates, setCustomTemplates] = useState<Array<{ name: string; path: string }>>([])
  const [customTemplatesLoading, setCustomTemplatesLoading] = useState(false)
  const [pickedCustomPath, setPickedCustomPath] = useState('')
  const [saveDialogOpen, setSaveDialogOpen] = useState(false)
  /** 只有「用户自定义标签」允许手工编辑标签/行列/间距/形状。 */
  const paramsEditable = specMode === 'custom'
  const setSpecMode = (next: SpecMode) => {
    setSpecModeState(next)
    try { localStorage.setItem(SPEC_MODE_STORAGE_KEY, next) } catch { /* 偏好存不了不影响使用 */ }
  }
  const savedPrinter = readDefaultPrinter()
  const [printerConfig] = useState<PrinterConfig>(() => savedPrinter)
  const [builtInPrinters, setBuiltInPrinters] = useState(() => installedBuiltInPrinters())
  const configuredPrinterLabel = printerConfig.model || printerConfig.profile
    ? `${printerConfig.model ?? printerConfig.profile} · ${printerConfig.driver.toUpperCase()} · ${printerConfig.dpi}dpi`
    : ''
  /** 启动时预取的打印机列表：命中时对话框一打开就是完整列表，不再空白等待。 */
  const cachedPrinters = peekPrinterList()
  // 编辑现有标签时以**当前文档**绑定的打印机为准（和右侧打印面板是同一份设置）；
  // 新建标签仍沿用上次保存的打印机偏好。
  const preferredPrinterName = (mode === 'edit' ? initial?.printerName : undefined) ?? savedPrinter.printerName ?? ''
  const initialPrinterValue = pickInitialPrinterValue(
    installedBuiltInPrinters(),
    (cachedPrinters?.printers ?? []).map((item) => item.name),
    preferredPrinterName
  )
  const [printer, setPrinter] = useState(initialPrinterValue)
  // 新建标签：介质由目标打印机类别决定（LabelShop 没有独立介质项；Windows 驱动安装的
  // 标签机按打印机名称命中识别）。标签尺寸/页面设置仍沿用"上次确定过的格式"，
  // 但介质变了时不把另一种介质的页面尺寸（如 A4 / 卷筒纸宽）带过去。
  // 编辑现有标签时保留文档原来的介质。
  const lastFormat = mode === 'new' ? readLastLabelFormat() : undefined
  const initialMediaType: 0 | 1 | 2 = initial?.mediaType ?? mediaTypeOfSelection(printerConfig, initialPrinterValue)
  const lastFormatForDraft = lastFormat && (lastFormat.mediaType ?? 0) !== initialMediaType
    ? { ...lastFormat, pageWidthMm: undefined, pageHeightMm: undefined }
    : lastFormat
  const initialForMedia = initialMediaType === 2
    ? BANNER_FORMATS[0]
    : initialMediaType === 0
      ? (formatsByMedia(0).find((format) => format.code === ROLL_DEFAULT_CODE) ?? nextFormatForMedia(0))
      : nextFormatForMedia(initialMediaType)
  const [printers, setPrinters] = useState<Array<{ name: string; displayName: string }>>(
    () => (cachedPrinters?.printers ?? []).map((item) => ({ name: item.name, displayName: item.displayName || item.name }))
  )
  /** 系统打印机枚举要跑 PowerShell，可能持续几秒；加载期间至少给个提示，别让下拉看起来是空的。 */
  const [printersLoading, setPrintersLoading] = useState(!cachedPrinters)
  /** USB 打印机端口（内置驱动打印机默认用它，同真机「端口(O) 默认 USB001」）。 */
  const [usbPorts, setUsbPorts] = useState<string[]>([])
  const [categoryId, setCategoryId] = useState(initialForMedia.categoryId)
  const [formatCode, setFormatCode] = useState(initialForMedia.code)
  const initialBaseDraft = initial
    ? draftFromInitial(initial, initialMediaType, defaultShape)
    : lastFormatForDraft
      ? draftFromInitial(lastFormatForDraft, initialMediaType, defaultShape)
      : draftForSelection(initialForMedia, initialMediaType, defaultShape)
  const configuredW = Number(defaultW)
  const configuredH = Number(defaultH)
  /** 设置里的默认尺寸与目录默认不同才算「套用默认尺寸」；相同则保留 preset 语义。 */
  const configuredSizeDiffers = mode !== 'edit' && configuredW > 0 && configuredH > 0 &&
    (Math.abs(configuredW - initialBaseDraft.widthMm) > 1e-6 || Math.abs(configuredH - initialBaseDraft.heightMm) > 1e-6)
  /** 新建标签是否套用「系统设置 → 默认标签尺寸」；用户换介质或从清单挑规格后失效。 */
  const [defaultSizeApplied, setDefaultSizeApplied] = useState(configuredSizeDiffers)
  const withDefaultSize = (base: LabelFormatDraft, media: 0 | 1 | 2): LabelFormatDraft => {
    if (!(configuredW > 0) || !(configuredH > 0)) return base
    const next = { ...base, widthMm: configuredW, heightMm: configuredH }
    if (media !== 1) {
      const size = effectiveDraftSize(next, media)
      next.pageWidthMm = size.widthMm + 2 * next.pageLeftMm
      next.pageHeightMm = size.heightMm
    }
    return next
  }
  /** 可编辑的规格参数（宽/高/列/行/间距/页盒）；选类型或从清单挑一条时带出默认值 */
  const [draft, setDraft] = useState(() => configuredSizeDiffers ? withDefaultSize(initialBaseDraft, initialMediaType) : initialBaseDraft)
  /** edit：初值来自当前标签，用户没挑新规格前不要被目录默认值冲掉。 */
  const [draftLocked, setDraftLocked] = useState((mode === 'edit' && Boolean(initial)) || (mode === 'new' && Boolean(lastFormat)))
  /** 用户是否从「查询常见品牌规格」里挑过一条（决定确认后是 preset 还是保留原 formatKind）。 */
  const [formatPicked, setFormatPicked] = useState(false)
  const [pickerOpen, setPickerOpen] = useState(false)
  /** 高级设置（孔洞 / 页面设置）默认收起，点标题才展开 */
  const [advancedExpanded, setAdvancedExpanded] = useState(false)
  /** 用户显式选过纸张预设（含“自定义”）时优先；切换格式/介质后重新按尺寸推断。 */
  const [paperPresetOverride, setPaperPresetOverride] = useState<PaperPreset | null>(null)
  /** 确认过程中可能要等 USB 端口枚举；期间禁用「选择」防止重复提交。 */
  const [confirming, setConfirming] = useState(false)
  const confirmBusyRef = useRef(false)
  // 当前打印机能打哪些介质：打不了的那一项置灰（020 现场）
  const mediaSupport = mediaSupportOfSelection(printerConfig, printer)
  /** 介质：0 卷筒 / 1 平张 / 2 条幅·飘带（第三种介质，类型只有默认一种，联数单独设） */
  const [mediaType, setMediaType] = useState<0 | 1 | 2>(initialMediaType)
  /** 用户手动改过介质后，异步回填打印机列表不再改写它。 */
  const mediaTouchedRef = useRef(false)
  const lastSyncedPrinterRef = useRef(initialPrinterValue)
  /** 介质变化（用户点单选 / 换打印机 / 打印机列表异步回填）→ 解锁草稿，按新目录带默认值。 */
  const prevMediaRef = useRef(mediaType)
  useEffect(() => {
    if (prevMediaRef.current === mediaType) return
    prevMediaRef.current = mediaType
    setDraftLocked(false)
    setDefaultSizeApplied(false)
  }, [mediaType])
  /** 新建标签：打印机变化时按类别重选介质；编辑现有标签保留文档介质。 */
  useEffect(() => {
    if (mode === 'edit' || printer === lastSyncedPrinterRef.current) return
    lastSyncedPrinterRef.current = printer
    if (mediaTouchedRef.current) return
    setMediaType(mediaTypeOfSelection(printerConfig, printer))
  }, [printer, mode, printerConfig])

  /** 「已购买标签」：读取商城订单里解析出的标签纸规格。 */
  useEffect(() => {
    if (specMode !== 'purchased' || !mallContext) return
    let alive = true
    setPurchasedLoading(true)
    setPurchasedError('')
    window.maxlabel.mall.purchasedLabels(mallContext)
      .then((result) => {
        if (!alive) return
        if (result.ok) setPurchasedLabels(result.items ?? [])
        else setPurchasedError(result.error || '无法读取商城订单')
      })
      .catch((error) => {
        if (alive) setPurchasedError(error instanceof Error ? error.message : String(error))
      })
      .finally(() => {
        if (alive) setPurchasedLoading(false)
      })
    return () => { alive = false }
  }, [specMode, mallContext?.baseUrl, mallContext?.tenantId])

  /** 「用户自定义标签」：列出本机模板库里保存过的自定义格式模板。 */
  useEffect(() => {
    if (specMode !== 'custom') return
    let alive = true
    setCustomTemplatesLoading(true)
    window.maxlabel.listTemplates()
      .then((result) => {
        if (!alive || !result.ok) return
        setCustomTemplates((result.items ?? [])
          .filter((item) => item.customFormat === true || item.formatKind === 'custom' || item.objectCount === 0)
          .map((item) => ({ name: item.name, path: item.path })))
      })
      .catch(() => { /* 模板库读不到就不显示历史自定义格式 */ })
      .finally(() => { if (alive) setCustomTemplatesLoading(false) })
    return () => { alive = false }
  }, [specMode])

  /** 把一份打印机快照套到下拉：当前选中项还在就保留，否则回退到内置/系统第一台。 */
  const applyPrinterSnapshot = (snapshot: PrinterListSnapshot) => {
    const items = snapshot.printers.map((p) => ({ name: p.name, displayName: p.displayName || p.name }))
    setPrinters(items)
    const installed = installedBuiltInPrinters()
    setBuiltInPrinters(installed)
    setPrinter((current) => {
      const isBuiltIn = installed.some((entry) => builtInPrinterValue(entry.id) === current)
      if (current && (isBuiltIn || items.some((item) => item.name === current))) return current
      // 真机顺序：已安装的 内置驱动打印机排在最前，其后是系统打印机；
      // 有明确偏好时仍按偏好（真机保留上次选中的打印机）。
      // 偏好只在本机仍然装有这台打印机时才算数——卸载后留着的旧名字不该再出现
      // （015 现场反馈：卸掉的打印机仍以「已保存打印机」占着一行）。
      return pickInitialPrinterValue(installed, items.map((item) => item.name), preferredPrinterName)
    })
  }

  useEffect(() => {
    let alive = true
    setPrintersLoading(!peekPrinterList())
    loadPrinterList()
      .then((snapshot) => { if (alive) applyPrinterSnapshot(snapshot) })
      .finally(() => { if (alive) setPrintersLoading(false) })
    window.maxlabel
      .listPorts()
      .then((result) => setUsbPorts(result.usbPrinterPorts ?? []))
      .catch(() => setUsbPorts([]))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /** 用户手动刷新打印机列表：绕过缓存重新枚举。 */
  const refreshPrinters = () => {
    setPrintersLoading(true)
    loadPrinterList(true)
      .then((snapshot) => applyPrinterSnapshot(snapshot))
      .finally(() => setPrintersLoading(false))
  }
  const [printerSettingsMsg, setPrinterSettingsMsg] = useState('')
  /**
   * 「打印机设置」：软件安装的打印机（MaxLabel 内置目录）打开应用内的配置页；
   * 系统打印队列直接打开驱动的打印首选项（纸张、质量等），不再在应用里重复一套驱动设置。
   */
  const openSelectedPrinterSettings = async () => {
    const catalogId = parseBuiltInPrinterValue(printer)
    const entry = catalogId ? builtInPrinterById(catalogId) : undefined
    if (entry) {
      setPrinterSettingsMsg('')
      // 同一台软件打印机已经保存过配置时，以它为基底，避免打开设置又把速度/浓度等冲回默认值。
      const saved = readDefaultPrinter()
      const base = parseBuiltInPrinterValue(saved.printerName ?? '') === catalogId ? saved : undefined
      const usbPort = usbPorts[0] ?? (base?.port.type === 'usb' ? base.port.usbPort : undefined)
      onPrinterSettings?.(configFromCatalogEntry(entry, base, usbPort))
      return
    }
    const systemName = printer && printer !== CONFIGURED_PRINTER_VALUE ? printer : ''
    if (!systemName) {
      onPrinterSettings?.(readDefaultPrinter())
      return
    }
    setPrinterSettingsMsg('')
    if (typeof window.maxlabel.openPrinterDriverSettings !== 'function') {
      setPrinterSettingsMsg(L('当前客户端不支持打开系统打印机设置，请重启应用'))
      return
    }
    try {
      const result = await window.maxlabel.openPrinterDriverSettings({ printerName: systemName, mode: 'preferences' })
      if (!result.ok) setPrinterSettingsMsg(result.message || L('无法打开系统打印机设置'))
    } catch (error) {
      setPrinterSettingsMsg(error instanceof Error ? error.message : String(error))
    }
  }

  // 平张打印机用平张目录（6080xx：2 品牌 / 每品牌各自的类型 / 京成宸发 42 项），卷筒打印机用卷筒目录
  // （6020xx：1 品牌 / 7 类型 / 每类型 8~55 项）—— 与真机 probe-09 实测的数量一致。
  // 注意必须按 type 过滤：真机选中平张打印机时，宸发标签的「标签类型」只有 1 项
  // （宸发优质打印纸标签），若混入卷筒目录会多出 7 项。
  // 品牌下拉与「标签类型」下拉都已去掉：默认格式取当前介质目录的第一条（具体格式在清单里挑）。
  const availableFormats = useMemo(
    () => (mediaType === 2 ? BANNER_FORMATS : formatsByMedia(mediaType)),
    [mediaType]
  )
  const categoryFormats = useMemo(
    () => availableFormats.filter((format) => format.categoryId === categoryId),
    [availableFormats, categoryId]
  )
  const selected = categoryFormats.find((format) => format.code === formatCode)
    ?? categoryFormats[0]
    ?? availableFormats[0]
    ?? (mediaType === 2 ? BANNER_FORMATS[0] : nextFormatForMedia(mediaType))
  useEffect(() => { setPaperPresetOverride(null) }, [selected.code, mediaType])
  /**
   * 打印机下拉的候选：**内置驱动打印机 + 系统打印机合成一个列表，按名称升序**。
   * 真机取证 `parity/reference/labelshop/probe-21-two-printers.txt`（装了两台 内置驱动打印机后）：
   * Gprinter GPL-N (203 dpi) / HP7E6C81 (HP LaserJet Pro M329) / Microsoft Print to PDF /
   * OneNote (Desktop) / TSC TSPL-N (203 dpi) —— 即按名称排序，而不是「已安装的排前面」。
   */
  const mergedPrinterOptions = useMemo(() => {
    const merged = [
      ...builtInPrinters.map((entry) => ({ value: builtInPrinterValue(entry.id), label: entry.name })),
      ...printers.map((item) => ({ value: item.name, label: item.displayName || item.name }))
    ]
    return merged.sort((a, b) => a.label.toLowerCase().localeCompare(b.label.toLowerCase(), 'en'))
  }, [builtInPrinters, printers])
  // 由条码打印机切换到页式打印机（或反过来）时，必须重置旧的品牌/类型/格式，
  // 否则旧筛选值会落到新目录之外，表现为“只能看到卷筒纸”。
  useEffect(() => {
    const next = mediaType === 2
      ? BANNER_FORMATS[0]
      : mediaType === 0
        ? (formatsByMedia(0).find((format) => format.code === ROLL_DEFAULT_CODE) ?? nextFormatForMedia(0))
        : nextFormatForMedia(1)
    setCategoryId(next.categoryId)
    setFormatCode(next.code)
  }, [mediaType])

  // 选中项变了（换类型 / 换介质 / 从清单挑了一条）→ 参数区带出该规格的默认值。
  // 编辑现有标签时先锁住：初值来自当前文档，不能一打开就被目录默认值覆盖。
  useEffect(() => {
    if (draftLocked) return
    const base = draftForSelection(selected, mediaType, defaultShape)
    setDraft(defaultSizeApplied ? withDefaultSize(base, mediaType) : base)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected.code, mediaType, draftLocked, defaultSizeApplied])

  const patchDraft = (patch: Partial<LabelFormatDraft>) => setDraft((prev) => {
    const next = { ...prev, ...patch }
    // 卷筒/条幅：改标签尺寸或行列间距时纸面跟着网格算；平张沿用格式里的纸张尺寸（A4 等）。
    // 只改形状/孔洞/颜色/左空时不重算，避免把用户刚改过的页面尺寸又冲掉。
    const gridChanged = ['widthMm', 'heightMm', 'cols', 'rows', 'colGapMm', 'rowGapMm', 'bannerJoint', 'pageLeftMm'].some((key) => key in patch)
    if (mediaType !== 1 && gridChanged) {
      const size = effectiveDraftSize(next, mediaType)
      next.pageWidthMm = size.widthMm + 2 * next.pageLeftMm
      next.pageHeightMm = size.heightMm
    }
    return next
  })

  // 预览按**可编辑参数**画，而不是目录里的原始规格
  const bannerDouble = mediaType === 2 && draft.bannerJoint === 'double'
  const draftSize = effectiveDraftSize(draft, mediaType)
  const paperPreset = paperPresetOverride ?? detectPaperPreset(draft.pageWidthMm, draft.pageHeightMm)
  const setPaperPreset = (preset: PaperPreset) => {
    setPaperPresetOverride(preset)
    if (preset === 'custom') return
    const size = PAPER_PRESET_SIZES[preset]
    patchDraft({ pageWidthMm: size.widthMm, pageHeightMm: size.heightMm })
  }
  const previewRecord = {
    ...selected,
    labelWidthMm: bannerDouble ? draftSize.widthMm : draft.widthMm,
    labelHeightMm: bannerDouble ? draftSize.heightMm : draft.heightMm,
    cols: mediaType === 2 ? 1 : draft.cols,
    rows: mediaType === 2 ? 1 : draft.rows,
    colGapMm: draft.colGapMm,
    rowGapMm: draft.rowGapMm,
    pageWidthMm: draft.pageWidthMm,
    pageHeightMm: draft.pageHeightMm,
    pageLeftMm: draft.pageLeftMm,
    pageTopMm: draft.pageTopMm
  }
  // 留白要跟着标注字号走（长条标签的字号换算回 viewBox 后可能超过默认留白），
  // 所以先算页面尺寸 → 再按字号定留白 → 最后用该留白重算视图。
  const previewMedia = mediaType === 1 ? 1 : 0
  const baseGeometry = computePreviewGeometry(previewRecord, previewMedia, undefined, mediaType === 0)
  const annotationLayout = previewAnnotationLayout(baseGeometry.pageW, baseGeometry.pageH, PREVIEW_BOX_W, PREVIEW_BOX_H, baseGeometry.previewH)
  const previewGeometry = computePreviewGeometry(previewRecord, previewMedia, annotationLayout.margin, mediaType === 0)
  const {
    previewW, previewH, cols, rows, colGap, rowGap, isRoll,
    pageW, pageH, originX, originY, margin, viewW, viewH, totalGridH, rollSliceH
  } = previewGeometry
  // 整版要画的标签格子：卷筒与平张共用（卷筒双列以前只画一格）
  const labelCells = labelCellPositions(previewGeometry)
  // 序号与尺寸标注的字号：**按渲染像素算再换算回 viewBox 单位**（见 previewAnnotation.ts）。
  const previewScaleFactor = annotationLayout.scale
  const previewBoxW = viewW * previewScaleFactor
  const previewBoxH = viewH * previewScaleFactor
  const annotationFont = annotationLayout.font
  // 标注画在页面四周的留白里：尺寸线贴着页面边，文字在线的外侧。
  const dimLineY = margin - annotationFont * 0.3
  const dimTextY = margin - annotationFont * 0.62
  /** 由「形状 / 孔洞 / 纸张颜色」参数生成的纸面几何（确认时原样交给上层）。 */
  const previewPaper: PaperGeometry = {
    shape: draft.shape,
    labelColor: draft.labelColor,
    ...(draft.hole === 'none' ? {} : withHoleSelection({}, draft.hole, draft.holeSizeMm, draft.widthMm, draft.heightMm)),
    ...(mediaType === 2
      ? bannerDouble
        ? {
            jointMode: 'double' as const,
            jointWidthMm: draftSize.jointWidthMm,
            jointOrientation: draftSize.jointOrientation ?? bannerJointOrientation(draft.widthMm, draft.heightMm)
          }
        : { jointMode: 'single' as const, jointWidthMm: 0 }
      : {})
  }
  /** 「用户自定义标签」：把当前格式保存成一个空模板到本机模板库。 */
  const saveCustomFormat = async (): Promise<boolean> => {
    const name = customName.trim() || `${fixedMm(draft.widthMm)}×${fixedMm(draft.heightMm)}mm 自定义标签`
    const bannerSize = mediaType === 2 ? effectiveDraftSize(draft, mediaType) : null
    const doc = blankTemplate() as LabelDoc & { customFormat?: boolean }
    doc.customFormat = true
    doc.formatKind = 'custom'
    doc.name = name
    doc.widthMm = bannerSize ? bannerSize.widthMm : draft.widthMm
    doc.heightMm = bannerSize ? bannerSize.heightMm : draft.heightMm
    doc.layout = {
      rows: mediaType === 2 ? 1 : draft.rows,
      cols: mediaType === 2 ? 1 : draft.cols,
      rowGapMm: draft.rowGapMm,
      colGapMm: draft.colGapMm,
      ...previewPaper,
      shape: draft.shape,
      mediaType,
      pageWidthMm: draft.pageWidthMm,
      pageHeightMm: draft.pageHeightMm,
      pageLeftMm: draft.pageLeftMm,
      pageTopMm: draft.pageTopMm,
      offsetXMm: draft.offsetXMm,
      offsetYMm: draft.offsetYMm,
      ...(mediaType === 1 && draft.pagesPerBox ? { pagesPerBox: draft.pagesPerBox } : {})
    }
    setCustomMsg('')
    try {
      const result = await window.maxlabel.saveTemplateToLib(name, JSON.stringify(doc, null, 2))
      if (!result.ok) {
        setCustomMsg(result.message || '保存失败')
        return false
      }
      setCustomMsg(`已保存到本机模板库：${name}`)
      const savedPath = result.path ?? ''
      setPickedLabelName(name)
      // 先把刚保存的模板放进下拉，保证立即可选；随后再用磁盘列表校准。
      if (savedPath) {
        setCustomTemplates((prev) => prev.some((item) => item.path.toLowerCase() === savedPath.toLowerCase())
          ? prev
          : [...prev, { name, path: savedPath }])
        setPickedCustomPath(savedPath)
      } else {
        setPickedCustomPath('')
      }
      try {
        const list = await window.maxlabel.listTemplates()
        if (list.ok) {
          const next = (list.items ?? [])
            .filter((item) => item.customFormat === true || item.formatKind === 'custom' || item.objectCount === 0)
            .map((item) => ({ name: item.name, path: item.path }))
          setCustomTemplates(next)
          if (savedPath) {
            const matched = next.find((item) => item.path.toLowerCase() === savedPath.toLowerCase())
            if (matched) setPickedCustomPath(matched.path)
          }
        }
      } catch { /* 保存成功但列表刷新失败不影响结果 */ }
      return true
    } catch (error) {
      setCustomMsg(error instanceof Error ? error.message : String(error))
      return false
    }
  }

  /** 选中已保存的自定义格式模板：恢复到当前参数。 */
  const pickCustomTemplate = async (path: string) => {
    setPickedCustomPath(path)
    setCustomMsg('')
    if (!path) return
    const result = await window.maxlabel.openTemplatePath(path)
    if (!result.ok || !result.content) {
      setCustomMsg(result.message || '无法读取自定义模板')
      return
    }
    try {
      const doc = JSON.parse(result.content) as LabelDoc
      const layout = doc.layout
      if (layout?.mediaType !== undefined && layout.mediaType !== mediaType) {
        setCustomMsg('该自定义模板属于其他介质，请先切换介质类型')
        return
      }
      const paperValue: PaperGeometry = {
        shape: layout?.shape ?? 'rect',
        ...(layout?.innerShape ? { innerShape: layout.innerShape } : {}),
        ...(layout?.innerDiameterMm !== undefined ? { innerDiameterMm: layout.innerDiameterMm } : {}),
        ...(layout?.labelColor ? { labelColor: layout.labelColor } : {})
      }
      setPickedLabelName(doc.name ?? customTemplates.find((item) => item.path === path)?.name ?? '')
      patchDraft({
        widthMm: doc.widthMm,
        heightMm: doc.heightMm,
        cols: layout?.cols ?? 1,
        rows: layout?.rows ?? 1,
        colGapMm: layout?.colGapMm ?? 0,
        rowGapMm: layout?.rowGapMm ?? 0,
        ...(layout?.pageWidthMm !== undefined ? { pageWidthMm: layout.pageWidthMm } : {}),
        ...(layout?.pageHeightMm !== undefined ? { pageHeightMm: layout.pageHeightMm } : {}),
        pageLeftMm: layout?.pageLeftMm ?? 0,
        pageTopMm: layout?.pageTopMm ?? 0,
        offsetXMm: layout?.offsetXMm ?? 0,
        offsetYMm: layout?.offsetYMm ?? 0,
        shape: paperValue.shape ?? 'rect',
        hole: holeSelectionOf(paperValue, doc.widthMm, doc.heightMm),
        holeSizeMm: layout?.innerDiameterMm ?? 0,
        labelColor: layout?.labelColor ?? '#ffffff',
        ...(layout?.jointMode === 'double' ? { bannerJoint: 'double' as const } : {})
      })
    } catch (error) {
      setCustomMsg(error instanceof Error ? error.message : String(error))
    }
  }

  const confirmSaveCustom = async () => {
    if (await saveCustomFormat()) setSaveDialogOpen(false)
  }

  /** 预览里的中缝用灰色带表示「这里不打印」；宽度为 0 时不画。 */
  const previewJointRect = (x: number, y: number) => {
    if (!bannerDouble || draftSize.jointWidthMm <= 0) return null
    const vertical = draftSize.jointOrientation === 'vertical'
    return (
      <rect
        data-testid="new-label-preview-joint"
        x={x + (vertical ? draftSize.widthMm / 2 - draftSize.jointWidthMm / 2 : 0)}
        y={y + (vertical ? 0 : draftSize.heightMm / 2 - draftSize.jointWidthMm / 2)}
        width={vertical ? draftSize.jointWidthMm : draftSize.widthMm}
        height={vertical ? draftSize.heightMm : draftSize.jointWidthMm}
        fill="#D9D9D9"
      />
    )
  }

  /** 真机第二行文字：平张 = 「纸张： W 毫米 X  H 毫米」（高度右对齐 4 位），卷筒 = 「纸宽： W 毫米」。
   *  ⚠️ 用**参数草稿**算出来的纸面（pageW/pageH），不是目录记录的原始值 —— 参数可改。 */
  const sheetInfoText = mediaType !== 1
      ? L('纸宽：') + '  ' + Math.round(pageW) + ' ' + L('毫米')
      : L('纸张：') + '  ' + Math.round(pageW) + ' ' + L('毫米') + ' X  ' + String(Math.round(pageH)).padStart(4) + ' ' + L('毫米')

  /** 清单里挑中一条：介质、类型、具体规格一起切过去，参数随后由 effect 带出 */
  const chooseFormat = (next: LabelFormatRecord) => {
    // 条幅目录里的记录 type 也是 0（连续走纸），按分类判定它属于「条幅/飘带」介质
    const targetMedia: 0 | 1 | 2 = next.categoryId === BANNER_FORMATS[0].categoryId
      ? 2
      : (next.type as 0 | 1)
    if (targetMedia !== mediaType) setMediaType(targetMedia)
    setCategoryId(next.categoryId)
    setFormatCode(next.code)
    setDraftLocked(false)
    setFormatPicked(true)
    setDefaultSizeApplied(false)
    setDraft(draftForSelection(next, targetMedia, defaultShape))
    setPickerOpen(false)
    setPickedLabelName('')
    setSpecMsg('')
  }

  /** 「去购买」：按品牌/类型/尺寸搜索商城商品并打开详情（无匹配时商城会回退到搜索页）。 */
  const buySelected = async () => {
    if (!mallContext) {
      setSpecMsg('未配置商城地址')
      return
    }
    setSpecMsg('')
    const keyword = `${selected.brandName} ${selected.categoryName} ${fixedMm(draft.widthMm)}×${fixedMm(draft.heightMm)}mm`
    const result = await window.maxlabel.mall.openProduct(mallContext, keyword)
    if (!result.ok) setSpecMsg(result.error || '无法打开商城商品')
  }

  /** 选中「已购买标签」：按解析出的宽高改当前规格（平张保持所选纸张）。 */
  const pickPurchasedLabel = (value: string) => {
    const item = purchasedLabels.find((label) => `${label.widthMm}x${label.heightMm}` === value)
    if (!item) return
    setPickedLabelName(item.name)
    setSpecMsg('')
    patchDraft({
      widthMm: item.widthMm,
      heightMm: item.heightMm,
      cols: 1,
      rows: 1,
      ...(mediaType === 1 ? {} : {
        pageWidthMm: item.widthMm + 2 * draft.pageLeftMm,
        pageHeightMm: item.heightMm
      })
    })
  }

  /** 选中「最近使用」：按上次确认时的完整尺寸/页面参数恢复。 */
  const pickRecentFormat = (value: string) => {
    const item = recentFormats[Number(value)]
    if (!item) return
    setPickedLabelName(item.name)
    setSpecMsg('')
    if (item.mediaType !== mediaType) {
      setSpecMsg('该最近规格属于其他介质，请先切换介质类型')
      return
    }
    patchDraft({
      widthMm: item.widthMm,
      heightMm: item.heightMm,
      cols: item.cols,
      rows: item.rows,
      colGapMm: item.colGapMm,
      rowGapMm: item.rowGapMm,
      pageLeftMm: item.pageLeftMm,
      pageTopMm: item.pageTopMm,
      ...(item.pageWidthMm !== undefined ? { pageWidthMm: item.pageWidthMm } : {}),
      ...(item.pageHeightMm !== undefined ? { pageHeightMm: item.pageHeightMm } : {}),
      offsetXMm: item.offsetXMm,
      offsetYMm: item.offsetYMm,
      shape: item.shape,
      hole: item.hole,
      holeSizeMm: item.holeSizeMm,
      labelColor: item.labelColor
    })
  }

  /** USB 端口枚举比打开对话框慢时，确认前补一次，避免把「USB + 空端口」写进偏好。 */
  const resolveUsbPort = async (entry?: { model: string; name: string; brand: string }): Promise<string | undefined> => {
    let ports = usbPorts
    if (!ports.length) {
      try {
        const result = await window.maxlabel.listPorts()
        ports = result.usbPrinterPorts ?? []
        if (ports.length) setUsbPorts(ports)
      } catch {
        return undefined
      }
    }
    // 内置打印机按型号匹配真实队列（BYUSBC_* 等），匹配不到就留空让用户手选。
    return entry ? usbPortForCatalogEntry(entry, ports) : ports[0]
  }

  const confirm = async () => {
    if (confirmBusyRef.current) return
    confirmBusyRef.current = true
    setConfirming(true)
    try {
      // 条幅双联的宽/高输入是单条尺寸；交给文档的是双联成品尺寸。
      const bannerSize = mediaType === 2 ? effectiveDraftSize(draft, mediaType) : null
      const w = bannerSize ? bannerSize.widthMm : draft.widthMm
      const h = bannerSize ? bannerSize.heightMm : draft.heightMm
      const format: LabelFormatSelection = {
        // 条幅本身就是一张成品画布，不再走拼版行/列。
        rows: mediaType === 2 ? 1 : draft.rows,
        cols: mediaType === 2 ? 1 : draft.cols,
        // 编辑现有标签且没挑新规格时保留原格式类型；
        // 新建或从清单挑了规格 → preset。
        formatKind: mode === 'edit' && !formatPicked ? (initial?.formatKind ?? 'custom') : defaultSizeApplied ? 'custom' : 'preset',
        formatCode: selected.code,
        rowGapMm: draft.rowGapMm,
        colGapMm: draft.colGapMm,
        pageWidthMm: draft.pageWidthMm,
        pageHeightMm: draft.pageHeightMm,
        pageLeftMm: draft.pageLeftMm,
        pageTopMm: draft.pageTopMm,
        offsetXMm: draft.offsetXMm,
        offsetYMm: draft.offsetYMm,
        mediaType,
        ...(mediaType === 1 && draft.pagesPerBox ? { pagesPerBox: draft.pagesPerBox } : {})
      }
      // 记住这次确认的格式：下次「新建标签」直接带出介质类型与页面设置。
      writeLastLabelFormat({
        widthMm: draft.widthMm,
        heightMm: draft.heightMm,
        rows: draft.rows,
        cols: draft.cols,
        rowGapMm: draft.rowGapMm,
        colGapMm: draft.colGapMm,
        ...(draft.pagesPerBox !== undefined ? { pagesPerBox: draft.pagesPerBox } : {}),
        pageWidthMm: draft.pageWidthMm,
        pageHeightMm: draft.pageHeightMm,
        pageLeftMm: draft.pageLeftMm,
        pageTopMm: draft.pageTopMm,
        offsetXMm: draft.offsetXMm,
        offsetYMm: draft.offsetYMm,
        shape: draft.shape,
        labelColor: draft.labelColor,
        mediaType
      })
      // 记录最近使用：常见品牌保留目录 code，其它来源按尺寸恢复。
      const recentEntry: RecentLabelFormat = {
        ...(specMode === 'brand' ? { code: selected.code } : {}),
        name: pickedLabelName || selected.name,
        mediaType,
        widthMm: draft.widthMm,
        heightMm: draft.heightMm,
        cols: draft.cols,
        rows: draft.rows,
        colGapMm: draft.colGapMm,
        rowGapMm: draft.rowGapMm,
        pageWidthMm: draft.pageWidthMm,
        pageHeightMm: draft.pageHeightMm,
        pageLeftMm: draft.pageLeftMm,
        pageTopMm: draft.pageTopMm,
        offsetXMm: draft.offsetXMm,
        offsetYMm: draft.offsetYMm,
        shape: draft.shape,
        hole: draft.hole,
        holeSizeMm: draft.holeSizeMm,
        labelColor: draft.labelColor,
        savedAt: Date.now()
      }
      const nextRecent = [
        recentEntry,
        ...recentFormats.filter((item) => !(item.name === recentEntry.name && item.mediaType === recentEntry.mediaType && item.code === recentEntry.code))
      ].slice(0, 8)
      setRecentFormats(nextRecent)
      try { localStorage.setItem(RECENT_FORMATS_STORAGE_KEY, JSON.stringify(nextRecent)) } catch { /* 偏好存不了不影响使用 */ }
      // 选中的是内置驱动打印机时，把它的指令集/分辨率/型号写进偏好，模板随它保存（真机语义）。
      // USB 端口可能还在枚举中（打开对话框时才发起），必须等结果再写，否则会存成「USB + 空端口」，
      // 新建后直接打印就会报「请选择 USB 打印机端口」。
      const catalogId = parseBuiltInPrinterValue(printer)
      const entry = catalogId ? builtInPrinterById(catalogId) : undefined
      if (entry) {
        // 同一台软件打印机已经配置过（速度/浓度/端口等）时保留那些设置，只更新随打印机走的字段。
        const saved = readDefaultPrinter()
        const base = parseBuiltInPrinterValue(saved.printerName ?? '') === catalogId ? saved : undefined
        writeDefaultPrinter(configFromCatalogEntry(entry, base, await resolveUsbPort(entry)))
      }
      const printerNameArg = entry ? entry.name : (printer && printer !== CONFIGURED_PRINTER_VALUE ? printer : undefined)
      // 系统打印队列：同样写回共享的打印机偏好，让右侧打印面板和下次新建标签都跟着走。
      if (!entry && printerNameArg) {
        writeDefaultPrinter(applyPrinterSelection(readDefaultPrinter(), printerNameArg, installedBuiltInPrinters()))
      }
      onSelect(w, h, previewPaper, printerNameArg, format)
    } finally {
      confirmBusyRef.current = false
      setConfirming(false)
    }
  }

  const field = { padding: '5px 7px', border: '1px solid #BDBDBD', borderRadius: 2, fontSize: 12, background: '#fff', color: '#1A1B1C', width: '100%', boxSizing: 'border-box' as const }
  const button = { padding: '6px 14px', border: '1px solid #BDBDBD', borderRadius: 2, background: '#fff', color: '#1A1B1C', cursor: 'pointer', fontSize: 12, fontFamily: 'inherit' }
  /** 主按钮（选择）：实心主色 + 加长，视觉上最突出 */
  const primaryButton = { ...button, minWidth: 200, padding: '8px 32px', borderColor: '#2E6E93', background: '#2E6E93', color: '#fff', fontWeight: 600 }
  /** 次强调按钮（查询常见品牌规格） */
  const highlightedButton = { ...button, borderColor: '#2E6E93', background: '#EAF2F7', color: '#2E6E93', fontWeight: 600 }
  /** 参数分组样式：与「标签格式设置」的 标签 / 间距 / 行列 三栏一致 */
  const paramGroup = { margin: 0, padding: '8px 10px 7px', border: '1px solid #D5D5D5' } as const
  const paramLegend = { padding: '0 5px', fontSize: 12 } as const
  /** 一行参数：标签（含快捷键字母）+ 输入框 + 单位「毫米」 */
  const paramRow = (
    testId: string,
    label: string,
    value: number,
    onChange: (raw: string) => void,
    opts: { min?: number; max?: number; step?: number; unit?: boolean } = {}
  ) => (
    <label style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 12, whiteSpace: 'nowrap', opacity: paramsEditable ? 1 : 0.6 }}>
      <span style={{ minWidth: 52 }}>{label}</span>
      <input
        data-testid={testId}
        type="number"
        min={opts.min ?? 1}
        max={opts.max}
        step={opts.step ?? 1}
        value={value}
        disabled={!paramsEditable}
        onChange={(event) => onChange(event.target.value)}
        style={{ ...field, width: 78, background: paramsEditable ? '#fff' : '#F2F1EC' }}
      />
      {opts.unit && <span>{L('毫米')}</span>}
    </label>
  )

  const purchasedMatch = purchasedLabels.find((label) => label.name === pickedLabelName)
  const purchasedValue = purchasedMatch ? `${purchasedMatch.widthMm}x${purchasedMatch.heightMm}` : ''
  const recentIndex = recentFormats.findIndex((item) => item.name === pickedLabelName)
  const recentValue = recentIndex >= 0 ? String(recentIndex) : ''

  return (
    <div data-testid="new-label-dialog-overlay" style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.35)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 300 }}>
      <div ref={drag.panelRef} data-testid="new-label-dialog" role="dialog" aria-modal="true" aria-label={mode === 'edit' ? L('标签格式设置') : L('选择标签格式')} style={{ background: '#F5F5F5', width: 740, maxWidth: '96vw', maxHeight: '88vh', overflow: 'auto', boxShadow: '0 12px 48px rgba(0,0,0,0.35)', color: '#111', ...drag.panelStyle }}>
        <div
          data-testid="new-label-dialog-titlebar"
          {...drag.titleBarProps}
          style={{ height: 34, display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 14px', borderBottom: '1px solid #D7D7D7', background: '#F4F4F4', fontSize: 15, ...drag.titleBarStyle }}
        >
          <span>{mode === 'edit' ? L('标签格式设置') : L('选择标签格式')}</span>
          <button type="button" aria-label="关闭" onClick={onClose} style={{ border: 0, background: 'transparent', fontSize: 22, lineHeight: 1, cursor: 'pointer', color: '#333' }}>×</button>
        </div>

        <div style={{ padding: '8px 14px 4px' }}>
          {/* 预览底白：真机 verifier-r43-choose-label.png 的预览区是白底（复刻版原是 #EFEFEF 灰）。 */}
          <div data-testid="new-label-preview-area" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 14 }}>
          <div data-testid="new-label-preview" style={{ position: 'relative', flex: '0 0 auto', width: previewBoxW, height: previewBoxH, background: '#fff' }}>
            <svg width="100%" height="100%" viewBox={`0 0 ${viewW} ${viewH}`} preserveAspectRatio="xMidYMid meet" aria-label={L('标签预览')}>
              {isRoll ? (
                /* 卷筒式：纸面上下各露一截相邻标签，示意连续走纸（真机 probe-11）。 */
                <g data-testid="new-label-roll-strip">
                  <rect data-testid="new-label-preview-paper" data-paper-width-mm={pageW} data-paper-height-mm={pageH} x={margin} y={margin} width={pageW} height={pageH} fill={draft.labelColor} stroke="#111" strokeWidth={0.45} />
                  {rollSliceH > 0 && labelCells.slice(0, cols).map((cell, col) => (
                    <g key={`slice-${col}`}>
                      <path
                        data-testid="new-label-roll-slice"
                        d={paperPath(previewW, rollSliceH, previewPaper)}
                        transform={`translate(${margin + cell.x} ${margin + cell.y - rowGap - rollSliceH})`}
                        fill={draft.labelColor}
                        stroke="#111"
                        strokeWidth={0.45}
                      />
                      <path
                        data-testid="new-label-roll-slice"
                        d={paperPath(previewW, rollSliceH, previewPaper)}
                        transform={`translate(${margin + cell.x} ${margin + originY + totalGridH + rowGap})`}
                        fill={draft.labelColor}
                        stroke="#111"
                        strokeWidth={0.45}
                      />
                    </g>
                  ))}
                  {labelCells.map((cell, index) => (
                    <g key={`label-${index}`}>
                      <path
                        data-testid="new-label-roll-label"
                        d={paperPath(previewW, previewH, previewPaper)}
                        transform={`translate(${margin + cell.x} ${margin + cell.y})`}
                        fill={draft.labelColor}
                        fillRule="evenodd"
                        stroke="#111"
                        strokeWidth={0.45}
                      />
                      {previewJointRect(margin + cell.x, margin + cell.y)}
                    </g>
                  ))}
                </g>
              ) : (
                <>
                  <rect data-testid="new-label-preview-paper" data-paper-width-mm={pageW} data-paper-height-mm={pageH} x={margin} y={margin} width={pageW} height={pageH} fill={draft.labelColor} stroke="#111" strokeWidth={0.45} />
                  {labelCells.map((cell, index) => (
                    <g key={index}>
                      <path data-testid="new-label-preview-label" d={paperPath(previewW, previewH, previewPaper)} transform={`translate(${margin + cell.x} ${margin + cell.y})`} fill={draft.labelColor} fillRule="evenodd" stroke="#111" strokeWidth={0.45} />
                      {previewJointRect(margin + cell.x, margin + cell.y)}
                    </g>
                  ))}
                </>
              )}
              {/* 尺寸标注画在页面四周的留白里：横线在页面上方、竖线在页面右侧；
                  留白由 previewAnnotationLayout 按标称字号算出，长条标签也不会被 viewBox 裁掉。 */}
              <line x1={margin + originX} y1={dimLineY} x2={margin + originX + previewW} y2={dimLineY} stroke="#F00" strokeWidth={0.35} />
              <path d={`M ${margin + originX} ${dimLineY} l 2 -1.1 M ${margin + originX} ${dimLineY} l 2 1.1 M ${margin + originX + previewW} ${dimLineY} l -2 -1.1 M ${margin + originX + previewW} ${dimLineY} l -2 1.1`} stroke="#F00" strokeWidth={0.35} fill="none" />
              <text x={margin + originX + previewW / 2} y={dimTextY} textAnchor="middle" fontSize={annotationFont} fill="#E00">{`${Math.round(previewW)}mm`}</text>
              {(() => {
                // 竖排标注放在页面右侧：线离纸边 0.35 字高，文字再往右 0.95 字高。
                const vx = margin + pageW + annotationFont * 0.35
                const vy = margin + originY + previewH / 2
                return (
                  <>
                    <line x1={vx} y1={margin + originY} x2={vx} y2={margin + originY + previewH} stroke="#F00" strokeWidth={0.35} />
                    <path d={`M ${vx} ${margin + originY} l -1.1 2 M ${vx} ${margin + originY} l 1.1 2 M ${vx} ${margin + originY + previewH} l -1.1 -2 M ${vx} ${margin + originY + previewH} l 1.1 -2`} stroke="#F00" strokeWidth={0.35} fill="none" />
                    <text x={vx + annotationFont * 0.95} y={vy} textAnchor="middle" fontSize={annotationFont} fill="#E00" transform={`rotate(90 ${vx + annotationFont * 0.95} ${vy})`}>{`${Math.round(previewH)}mm`}</text>
                  </>
                )
              })()}
              {Array.from({ length: cols * rows }, (_, index) => {
                const x = margin + originX + (index % cols) * (previewW + colGap) + previewW / 2
                const y = margin + originY + Math.floor(index / cols) * (previewH + rowGap) + previewH / 2 + annotationFont * 0.36
                return <text key={`n-${index}`} data-testid="new-label-preview-number" x={x} y={y} textAnchor="middle" fontSize={annotationFont} fill="#111">{index + 1}</text>
              })}
            </svg>
          </div>
          {/* 纸宽 / 标签尺寸放在示意图右侧，而不是图下方居中 */}
          <div style={{ flex: '0 0 auto', minWidth: 140, fontSize: 12.5, lineHeight: 1.7, whiteSpace: 'nowrap' }}>
            <div data-testid="new-label-sheet-info">{sheetInfoText}</div>
            <div data-testid="new-label-label-info">
              {L('标签：')}{'  '}{fixedMm(previewW)}{' '}{L('毫米')}{' X '}{fixedMm(previewH)}{' '}{L('毫米')}
            </div>
          </div>
          </div>
        </div>

        <div data-testid="new-label-choose-group" style={{ margin: '2px 14px 8px' }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '6px 10px' }}>
            <label style={{ fontSize: 12 }}><LText text="打印机(P):"/>
              <div style={{ display: 'flex', gap: 6, marginTop: 3 }}>
                <select
                  data-testid="new-label-printer"
                  value={printer}
                  onChange={(event) => {
                    const nextPrinter = event.target.value
                    // 换打印机 = 介质重新跟随打印机类别（由上面的 effect 统一切换，
                    // 之后用户再手动改介质才由 mediaTouchedRef 保护）。
                    mediaTouchedRef.current = false
                    setPrinter(nextPrinter)
                    // 编辑现有标签：打开时保留文档介质；但用户主动换打印机时同样按新打印机类别切换，
                    // 避免平张打印机切到卷筒打印机后还停在平张格式。
                    if (mode === 'edit') setMediaType(mediaTypeOfSelection(printerConfig, nextPrinter))
                  }}
                  disabled={printersLoading && mergedPrinterOptions.length === 0}
                  style={{ ...field, flex: 1 }}
                >
                  {printersLoading && mergedPrinterOptions.length === 0 && <option value="">{L('正在检测打印机…')}</option>}
                  {!printersLoading && builtInPrinters.length === 0 && printers.length === 0 && !configuredPrinterLabel && <option value="">{L('（未检测到打印机）')}</option>}
                  {/* 真机 probe-21（装两台后）：内置驱动打印机与系统打印机**合成一个列表按名称升序**排列，
                      不是「已安装的排在前面」。 */}
                  {mergedPrinterOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select>
                <button
                  type="button"
                  data-testid="new-label-printer-refresh"
                  onClick={() => void refreshPrinters()}
                  disabled={printersLoading}
                  title={L('刷新打印机列表')}
                  style={{ ...button, padding: '6px 10px', cursor: printersLoading ? 'wait' : 'pointer' }}
                >
                  ⟳
                </button>
                <button type="button" data-testid="new-label-install" onClick={() => onInstallPrinter?.(printer || undefined)} style={{ ...button, whiteSpace: 'nowrap' }}><LText text="安装"/></button>
                <button type="button" data-testid="new-label-printer-settings" onClick={() => void openSelectedPrinterSettings()} style={{ ...button, whiteSpace: 'nowrap' }}><LText text="打印机设置"/></button>
              </div>
              {printerSettingsMsg && <div style={{ fontSize: 12, color: '#B91C1C', marginTop: 4 }}>{printerSettingsMsg}</div>}
            </label>
            <label style={{ fontSize: 12 }}><LText text="介质类型"/>
              <div style={{ display: 'flex', gap: 18, marginTop: 5, alignItems: 'center' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 5, opacity: mediaSupport.roll ? 1 : 0.45 }}>
                  <input
                    type="radio"
                    data-testid="new-label-media-roll"
                    disabled={!mediaSupport.roll}
                    title={mediaSupport.roll ? undefined : L('当前打印机不支持卷筒标签')}
                    checked={mediaType === 0}
                    onChange={() => { if (mediaSupport.roll) { mediaTouchedRef.current = true; setMediaType(0) } }}
                  />
                  <LText text="卷筒标签"/>
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 5, opacity: mediaSupport.sheet ? 1 : 0.45 }}>
                  <input
                    type="radio"
                    data-testid="new-label-media-sheet"
                    disabled={!mediaSupport.sheet}
                    title={mediaSupport.sheet ? undefined : L('当前打印机不支持平张标签')}
                    checked={mediaType === 1}
                    onChange={() => { if (mediaSupport.sheet) { mediaTouchedRef.current = true; setMediaType(1) } }}
                  />
                  <LText text="平张标签"/>
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 5, opacity: mediaSupport.roll ? 1 : 0.45 }}>
                  <input
                    type="radio"
                    data-testid="new-label-media-banner"
                    disabled={!mediaSupport.roll}
                    title={mediaSupport.roll ? undefined : L('当前打印机不支持卷筒标签')}
                    checked={mediaType === 2}
                    onChange={() => { if (mediaSupport.roll) { mediaTouchedRef.current = true; setMediaType(2) } }}
                  />
                  <LText text="条幅/飘带"/>
                </label>
              </div>
            </label>
            {/* 选择规格：四种来源；来源内容与下拉同一行 */}
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', gap: 10, marginTop: 4 }}>
              <label style={{ fontSize: 12, flex: '0 0 auto' }}><LText text="选择规格"/>
                <select
                  data-testid="new-label-spec-mode"
                  value={specMode}
                  onChange={(event) => {
                    const next = event.target.value as SpecMode
                    setSpecMode(next)
                    setSpecMsg('')
                    setPickedLabelName('')
                    setPickedCustomPath('')
                    // 主动选「常见品牌标签」时直接弹出规格选择框；默认打开则保持安静。
                    if (next === 'brand') setPickerOpen(true)
                  }}
                  style={{ ...field, marginTop: 3, width: 200 }}
                >
                  <option value="brand">{L('常见品牌标签')}</option>
                  <option value="purchased">{L('已购买标签')}</option>
                  <option value="custom">{L('用户自定义标签')}</option>
                  <option value="recent">{L('最近使用')}</option>
                </select>
              </label>
              <div style={{ flex: '1 1 360px', minWidth: 0, display: 'flex', alignItems: 'center', gap: 8, fontSize: 12 }}>
                {specMode === 'brand' && (
                  <>
                    <button type="button" data-testid="new-label-format-picker" onClick={() => setPickerOpen(true)} style={highlightedButton}><LText text="选择品牌规格..."/></button>
                    <span
                      data-testid="new-label-spec-name"
                      title={pickedLabelName || `${selected.brandName} · ${selected.name}`}
                      style={{ flex: '0 1 auto', minWidth: 0, maxWidth: 280, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: '#2E6E93' }}
                    >
                      {pickedLabelName || `${selected.brandName} · ${selected.name}`}
                    </span>
                    <button type="button" data-testid="new-label-buy" onClick={() => void buySelected()} style={button}><LText text="去购买"/></button>
                    {specMsg && <span style={{ color: '#B91C1C' }}>{specMsg}</span>}
                  </>
                )}
                {specMode === 'purchased' && (
                  <div data-testid="new-label-purchased" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, fontSize: 12 }}>
                    {!mallContext
                      ? <span style={{ color: '#6B7280' }}>{L('未配置商城地址')}</span>
                      : purchasedLoading
                        ? <span style={{ color: '#6B7280' }}>{L('正在读取商城订单…')}</span>
                        : purchasedError
                          ? <span style={{ color: '#B91C1C' }}>{purchasedError}</span>
                          : purchasedLabels.length === 0
                            ? <span style={{ color: '#6B7280' }}>{L('暂无已购买标签')}</span>
                            : (
                              <select
                                data-testid="new-label-purchased-select"
                                value={purchasedValue}
                                onChange={(event) => pickPurchasedLabel(event.target.value)}
                                style={{ ...field, maxWidth: 320 }}
                              >
                                <option value="">{L('选择已购买的标签纸…')}</option>
                                {purchasedLabels.map((label) => (
                                  <option key={`${label.widthMm}x${label.heightMm}`} value={`${label.widthMm}x${label.heightMm}`}>{label.name}</option>
                                ))}
                              </select>
                            )}
                    {pickedLabelName && <span style={{ color: '#2E6E93' }}>{pickedLabelName}</span>}
                  </div>
                )}
                {specMode === 'recent' && (
                  <div data-testid="new-label-recent" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, fontSize: 12 }}>
                    {recentFormats.length === 0
                      ? <span style={{ color: '#6B7280' }}>{L('暂无最近使用记录')}</span>
                      : (
                        <select
                          data-testid="new-label-recent-select"
                          value={recentValue}
                          onChange={(event) => pickRecentFormat(event.target.value)}
                          style={{ ...field, maxWidth: 320 }}
                        >
                          <option value="">{L('选择最近使用…')}</option>
                          {recentFormats.map((item, index) => (
                            <option key={`${item.name}-${index}`} value={String(index)}>{item.name}</option>
                          ))}
                        </select>
                      )}
                    {pickedLabelName && <span style={{ color: '#2E6E93' }}>{pickedLabelName}</span>}
                    {specMsg && <span style={{ color: '#B91C1C' }}>{specMsg}</span>}
                  </div>
                )}
                {specMode === 'custom' && (
                  <div data-testid="new-label-custom" style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, flexWrap: 'nowrap' }}>
                    <select
                      data-testid="new-label-custom-select"
                      value={pickedCustomPath}
                      disabled={customTemplatesLoading || customTemplates.length === 0}
                      onChange={(event) => void pickCustomTemplate(event.target.value)}
                      style={{ ...field, width: 200, background: customTemplates.length === 0 ? '#F2F1EC' : '#fff' }}
                    >
                      <option value="">
                        {customTemplatesLoading
                          ? L('正在读取自定义模板…')
                          : customTemplates.length > 0 ? L('选择已有自定义标签…') : L('暂无自定义标签')}
                      </option>
                      {customTemplates.map((item) => (
                        <option key={item.path} value={item.path}>{item.name}</option>
                      ))}
                    </select>
                    <button
                      type="button"
                      data-testid="new-label-save-custom"
                      onClick={() => { setCustomName(pickedLabelName || ''); setSaveDialogOpen(true) }}
                      style={{ ...button, whiteSpace: 'nowrap' }}
                    >
                      <LText text="保存自定义标签设置"/>
                    </button>
                  </div>
                )}
              </div>
            </div>
            {!paramsEditable && (
              <div style={{ fontSize: 11, color: '#6B7280', marginTop: 2 }}>
                {L('标签/行列/间距/形状由所选规格决定；选「用户自定义标签」后可手动编辑。')}
              </div>
            )}
            {/* 参数：按「标签 / 行列 / 间距」三栏分组（与标签格式设置一致），选中类型时带出默认值，可直接改；
                卷筒/条幅会按宽高×行列自动算纸面 */}
            <div data-testid="new-label-params" style={{ display: 'grid', gridTemplateColumns: mediaType === 2 ? '1.1fr 0.9fr 1.1fr' : '1.1fr 0.9fr 1.1fr 0.9fr', gap: 12, marginTop: 6, opacity: paramsEditable ? 1 : 0.65 }}>
              <fieldset style={paramGroup}>
                <legend style={paramLegend}><LText text="标签"/></legend>
                <div style={{ display: 'grid', gap: 10 }}>
                  {paramRow('new-label-param-width', L('宽度(W):'), draft.widthMm, (raw) => patchDraft({ widthMm: Math.max(1, Number(raw) || 1) }), { step: 0.1, unit: true })}
                  {paramRow('new-label-param-height', L('高度(H):'), draft.heightMm, (raw) => patchDraft({ heightMm: Math.max(1, Number(raw) || 1) }), { step: 0.1, unit: true })}
                  {mediaType === 1 && paramRow('new-label-param-pages', L('每盒页数'), draft.pagesPerBox ?? 0, (raw) => patchDraft({ pagesPerBox: Math.max(0, Math.floor(Number(raw) || 0)) }), { min: 0 })}
                </div>
              </fieldset>
              <fieldset style={paramGroup}>
                <legend style={paramLegend}><LText text="行列"/></legend>
                <div style={{ display: 'grid', gap: 10 }}>
                  {mediaType === 2 ? (
                    // 条幅不再选排列方向：按单条宽高自动判断；条数改为单联/双联。
                    <label style={{ display: 'block', fontSize: 12 }}>
                      <LText text="条数"/>
                      <select
                        data-testid="new-label-banner-joint"
                        value={draft.bannerJoint}
                        disabled={!paramsEditable}
                        onChange={(event) => patchDraft({ bannerJoint: event.target.value as 'single' | 'double' })}
                        style={{ ...field, marginTop: 3, background: paramsEditable ? '#fff' : '#F2F1EC' }}
                      >
                        <option value="single">{L('单联')}</option>
                        <option value="double">{L('双联')}</option>
                      </select>
                    </label>
                  ) : (
                    <>
                      {paramRow('new-label-param-cols', L('列数(C):'), draft.cols, (raw) => patchDraft({ cols: Math.max(1, Math.min(100, Math.floor(Number(raw) || 1))) }), { max: 100 })}
                      {paramRow('new-label-param-rows', L('行数(R):'), draft.rows, (raw) => patchDraft({ rows: Math.max(1, Math.min(100, Math.floor(Number(raw) || 1))) }), { max: 100 })}
                    </>
                  )}
                </div>
              </fieldset>
              <fieldset style={paramGroup}>
                <legend style={paramLegend}><LText text="间距"/></legend>
                <div style={{ display: 'grid', gap: 10 }}>
                  {paramRow('new-label-param-col-gap', L('列距(P):'), draft.colGapMm, (raw) => patchDraft({ colGapMm: Math.max(0, Number(raw) || 0) }), { min: 0, step: 0.1, unit: true })}
                  {paramRow('new-label-param-row-gap', L('行距(L):'), draft.rowGapMm, (raw) => patchDraft({ rowGapMm: Math.max(0, Number(raw) || 0) }), { min: 0, step: 0.1, unit: true })}
                </div>
              </fieldset>
              {mediaType !== 2 && (
                <fieldset style={paramGroup}>
                  <legend style={paramLegend}><LText text="形状"/></legend>
                  <select data-testid="new-label-shape" aria-label={L('形状')} value={draft.shape} disabled={!paramsEditable} onChange={(event) => patchDraft({ shape: event.target.value as PaperShape })} style={{ ...field, width: '100%', background: paramsEditable ? '#fff' : '#F2F1EC' }}>
                    {PAPER_SHAPE_OPTIONS.map((option) => <option key={option.value} value={option.value}>{L(option.label)}</option>)}
                  </select>
                </fieldset>
              )}
            </div>

            {/* 高级设置：孔洞 + 页面设置（默认收起）；条幅没有纸张孔洞/页面设置，隐藏 */}
            {mediaType !== 2 && (
            <div data-testid="new-label-advanced-group" style={{ marginTop: 8, border: '1px solid #D5D5D5', borderRadius: 2, overflow: 'hidden', background: '#F5F5F5' }}>
              <button
                type="button"
                data-testid="new-label-advanced-toggle"
                aria-expanded={advancedExpanded}
                onClick={() => setAdvancedExpanded((open) => !open)}
                style={{
                  display: 'flex', alignItems: 'center', gap: 6, width: '100%', boxSizing: 'border-box',
                  padding: '6px 10px', border: 0, background: advancedExpanded ? '#ECECEC' : '#F0F0F0',
                  cursor: 'pointer', fontFamily: 'inherit', fontSize: 12, color: '#111', textAlign: 'left'
                }}
              >
                <span aria-hidden="true" style={{ display: 'inline-block', width: 10, fontSize: 9, color: '#555', transition: 'transform 120ms', transform: advancedExpanded ? 'rotate(90deg)' : 'none' }}>▶</span>
                <LText text="高级设置"/>
              </button>
              {advancedExpanded && (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, padding: '8px 10px 8px', borderTop: '1px solid #D5D5D5', alignItems: 'start' }}>
                  <fieldset style={{ ...paramGroup, gridColumn: '1 / 2', gridRow: '1' }}>
                    <legend style={paramLegend}><LText text="孔洞"/></legend>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12 }}>
                      <select data-testid="new-label-hole" aria-label={L('孔洞')} value={draft.hole} onChange={(event) => patchDraft({ hole: event.target.value as PaperHoleSelection })} style={{ ...field, width: 150 }}>
                        {PAPER_HOLE_OPTIONS.map((option) => <option key={option.value} value={option.value}>{L(option.label)}</option>)}
                      </select>
                      <input
                        data-testid="new-label-hole-size"
                        type="number"
                        min={0}
                        step={0.1}
                        max={maxHoleSizeMm(draft.widthMm, draft.heightMm)}
                        disabled={draft.hole === 'none'}
                        value={draft.holeSizeMm}
                        onChange={(event) => patchDraft({ holeSizeMm: Math.max(0, Number(event.target.value) || 0) })}
                        style={{ ...field, width: 86 }}
                      />
                      <span style={{ color: draft.hole === 'none' ? '#999' : '#111' }}>{L('毫米')}</span>
                    </div>
                  </fieldset>
                  <fieldset style={{ ...paramGroup, gridColumn: '1 / -1', gridRow: '2' }}>
                    <legend style={paramLegend}><LText text="页面设置"/></legend>
                    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10, fontSize: 12 }}>
                  {mediaType === 1 ? (
                    <>
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' }}>
                        <span style={{ minWidth: 36 }}>{L('纸张')}</span>
                        <select
                          data-testid="new-label-page-preset"
                          value={paperPreset}
                          onChange={(event) => setPaperPreset(event.target.value as PaperPreset)}
                          style={{ ...field, width: 190 }}
                        >
                          <option value="a4">{L('A4（210 × 297 毫米）')}</option>
                          <option value="a5">{L('A5（148 × 210 毫米）')}</option>
                          <option value="letter">{L('Letter（215.9 × 279.4 毫米）')}</option>
                          <option value="custom">{L('用户自定义')}</option>
                        </select>
                      </label>
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' }}>
                        <span style={{ minWidth: 36 }}>{L('尺寸')}</span>
                        <input data-testid="new-label-page-width" type="number" min={1} step={0.1} readOnly={paperPreset !== 'custom'} value={draft.pageWidthMm} onChange={(event) => patchDraft({ pageWidthMm: Math.max(1, Number(event.target.value) || 1) })} style={{ ...field, width: 96 }} />
                        <span>{L('毫米')}</span>
                        <span>×</span>
                        <input data-testid="new-label-page-height" type="number" min={1} step={0.1} readOnly={paperPreset !== 'custom'} value={draft.pageHeightMm} onChange={(event) => patchDraft({ pageHeightMm: Math.max(1, Number(event.target.value) || 1) })} style={{ ...field, width: 96 }} />
                        <span>{L('毫米')}</span>
                      </label>
                    </>
                  ) : (
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' }}>
                      <span style={{ minWidth: 74 }}>{L('纸张尺寸（自动）')}</span>
                      <span data-testid="new-label-page-auto-size">{Math.round(draft.pageWidthMm)} × {Math.round(draft.pageHeightMm)} {L('毫米')}</span>
                    </label>
                  )}
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' }}>
                    <span>{L('左空')}</span>
                    <input data-testid="new-label-page-left" type="number" step={0.1} value={draft.pageLeftMm} onChange={(event) => patchDraft({ pageLeftMm: Number(event.target.value) || 0 })} style={{ ...field, width: 86 }} />
                    <span>{L('毫米')}</span>
                  </label>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' }}>
                    <span>{L('上空')}</span>
                    <input data-testid="new-label-page-top" type="number" step={0.1} value={draft.pageTopMm} onChange={(event) => patchDraft({ pageTopMm: Number(event.target.value) || 0 })} style={{ ...field, width: 86 }} />
                    <span>{L('毫米')}</span>
                  </label>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' }}>
                    <span>{L('纸张颜色')}</span>
                    <input
                      data-testid="new-label-page-color"
                      aria-label={L('纸张颜色')}
                      type="color"
                      value={draft.labelColor}
                      onChange={(event) => patchDraft({ labelColor: event.target.value })}
                      style={{ width: 42, height: 26, padding: 0, border: '1px solid #BDBDBD', background: '#fff' }}
                    />
                  </label>
                    </div>
                  </fieldset>
                  <fieldset style={{ ...paramGroup, gridColumn: '2 / 3', gridRow: '1' }}>
                    <legend style={paramLegend}><LText text="打印位置微调"/></legend>
                    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12, fontSize: 12 }}>
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <span>{L('左侧')}</span>
                        <input data-testid="new-label-offset-x" type="number" step={0.1} value={draft.offsetXMm} onChange={(event) => patchDraft({ offsetXMm: Number(event.target.value) || 0 })} style={{ ...field, width: 86 }} />
                        <span>{L('毫米')}</span>
                      </label>
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <span>{L('顶部')}</span>
                        <input data-testid="new-label-offset-y" type="number" step={0.1} value={draft.offsetYMm} onChange={(event) => patchDraft({ offsetYMm: Number(event.target.value) || 0 })} style={{ ...field, width: 86 }} />
                        <span>{L('毫米')}</span>
                      </label>
                    </div>
                  </fieldset>
                </div>
              )}
            </div>
            )}
          </div>
          {customMsg && (
            <div data-testid="new-label-custom-msg" style={{ marginTop: 6, textAlign: 'center', fontSize: 12, color: customMsg.startsWith('已保存') ? '#2F7D4F' : '#B91C1C' }}>
              {customMsg}
            </div>
          )}
        </div>

        <div style={{ display: 'flex', justifyContent: 'center', gap: 18, padding: '2px 18px 18px' }}>
          <button type="button" data-testid="new-label-select" accessKey="o" data-access-suffix="(O)" className="legacy-access-key" autoFocus onClick={confirm} disabled={confirming} style={{ ...primaryButton, opacity: confirming ? 0.7 : 1, cursor: confirming ? 'wait' : 'pointer' }}><LText text="选择"/></button>
        </div>
      </div>
      {pickerOpen && (
        <FormatPickerDialog
          formats={availableFormats}
          onPick={chooseFormat}
          onClose={() => setPickerOpen(false)}
        />
      )}
      {saveDialogOpen && (
        <div
          data-testid="new-label-save-dialog"
          style={{ position: 'fixed', inset: 0, zIndex: 330, background: 'rgba(0,0,0,0.35)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
          onClick={() => setSaveDialogOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={L('保存自定义标签设置')}
            style={{ width: 380, maxWidth: '92vw', background: '#fff', borderRadius: 8, padding: 18, boxShadow: '0 12px 40px rgba(0,0,0,0.3)', color: '#1A1B1C' }}
            onClick={(event) => event.stopPropagation()}
          >
            <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 10 }}><LText text="保存自定义标签设置"/></div>
            <input
              data-testid="new-label-custom-name"
              autoFocus
              value={customName}
              onChange={(event) => setCustomName(event.target.value)}
              placeholder={L('自定义标签名称')}
              style={{ ...field, width: '100%' }}
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14 }}>
              <button type="button" onClick={() => setSaveDialogOpen(false)} style={button}><LText text="取消"/></button>
              <button type="button" data-testid="new-label-save-confirm" onClick={() => void confirmSaveCustom()} style={{ ...button, borderColor: '#2E6E93', background: '#2E6E93', color: '#fff' }}><LText text="保存"/></button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

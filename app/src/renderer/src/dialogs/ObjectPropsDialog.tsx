import { useEffect, useRef, useState } from 'react'
import type { ColorChangeConfig } from '../types'
import { COLOR_CHANGE_MODES, COLOR_GRANULARITY_LABELS, DEFAULT_COLOR_INDEX_TABLE, colorGranularityOptions, round2 } from '../types'
import type { LabelObject, TextObj, BarcodeObj, RfidObj, RectObj, EllipseObj, LineObj, TableObj, ImageObj, BarcodeOptions } from '../types'
import Modal, { FormField, selStyle } from './Modal'
import { displayMfcCaption } from '../../../shared/mfcCaption'
import { PT_TO_MM } from '../editor/FormatBar'
import { useSystemFonts } from '../features/fonts/useSystemFonts'
import { prepareQrIcon, qrIconSizePct } from '../editor/qrIcon'
import { dmReductionDots, dmReductionLadder } from '../../../shared/print/barcodeXSize'
import { measureBarcodeFrameMm, measureLinearBarcodeFrameWidthMmSync } from '../editor/barcode'
import { normalizeBarcodeValue, validateBarcodeContent } from '../../../shared/domain/barcodeCharset'
import { HanxinOptions } from './HanxinKeys'
import { DEFAULT_ARC_EXTENT_DEG, LINE_DASH_PRESETS, TWO_DIMENSIONAL_SYMBOLOGIES, barcodeHumanTextBlockMm, isSingleLineText, lineDashPatternMm, isEanUpcStandardHumanText, itf14BearerModeOf, resolveImageDataSourcePath, scaleBarcodeHri } from '../../../shared/domain/objects'
import { resolveSourceText } from '../../../shared/domain/datasource'
import { sourcePreview } from './DataSourceEditor'
import { SHAPE_CATEGORIES, SHAPE_LABELS, type RectShape } from '../../../shared/domain/shapes'
import { displayedTextDock, textAlignForDock, textDockForAlign, type TextAlignValue, type TextDockValue } from '../features/object-properties/textAlignment'

/** 真机「文字属性 → 字体」页「大小(&P)」下拉的 31 项（round-57 用 Probe-ProbeCombos
 *  逐项读回）：前 16 项是磅值，后面是中文号数；选项 value 仍用磅值，避免影响既有断言。 */
/** Localized caption rendered through displayMfcCaption (strips the MFC access-key marker). */
function MCaption({ text }: { text: string }) {
  const { language } = useI18n()
  return <>{displayMfcCaption(localizePropertyLabel(text, language))}</>
}

/**
 * 固定向下展开的下拉框：原生 select 选项多且靠近窗口底部时会被系统弹成「上拉」，
 * 这里改用自定义列表始终向下滚动展开；同时保留一个透明的原生 select 同步 value，
 * 兼容自动化 selectOption / toHaveValue。
 */
function DownwardSelect({
  testId, value, options, onChange, style, ariaLabel
}: {
  testId: string
  value: string
  options: string[]
  onChange: (next: string) => void
  style?: React.CSSProperties
  ariaLabel?: string
}) {
  const { language } = useI18n()
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    if (!open) return
    const onDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])
  const localized = (label: string) => localizePropertyLabel(label, language)
  return (
    <div
      ref={rootRef}
      data-testid={`${testId}-dropdown`}
      style={{ position: 'relative', width: style?.width ?? '100%', maxWidth: style?.maxWidth ?? '100%' }}
    >
      <button
        type="button"
        data-testid={`${testId}-trigger`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={() => setOpen((next) => !next)}
        style={{
          ...style,
          width: '100%',
          display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8,
          cursor: 'pointer', textAlign: 'left', background: '#fff', color: '#1A1B1C',
          borderColor: open ? '#2E6E93' : undefined
        }}
      >
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{localized(value)}</span>
        <span aria-hidden="true" style={{ color: '#6B7280', fontSize: 11, flex: '0 0 auto' }}>▾</span>
      </button>
      <select
        data-testid={testId}
        value={value}
        tabIndex={-1}
        onChange={(event) => onChange(event.target.value)}
        style={{ position: 'absolute', left: 0, top: 0, width: '100%', height: '100%', opacity: 0, pointerEvents: 'none', margin: 0 }}
      >
        {options.map((label) => <option key={label} value={label}>{localized(label)}</option>)}
      </select>
      {open && (
        <div
          data-testid={`${testId}-list`}
          role="listbox"
          style={{
            position: 'absolute', left: 0, right: 0, top: 'calc(100% + 2px)', zIndex: 80,
            background: '#fff', border: '1px solid #C8C6BF', borderRadius: 5,
            boxShadow: '0 6px 20px rgba(0,0,0,0.18)', padding: 2, maxHeight: 220, overflowY: 'auto'
          }}
        >
          {options.map((label) => {
            const selected = label === value
            return (
              <button
                key={label}
                type="button"
                role="option"
                data-testid={`${testId}-option-${label}`}
                aria-selected={selected}
                onClick={() => { onChange(label); setOpen(false) }}
                style={{
                  width: '100%', padding: '5px 8px', border: 'none', borderRadius: 4,
                  background: selected ? '#E8F1F6' : 'transparent',
                  color: selected ? '#2E6E93' : '#1A1B1C',
                  fontSize: 13, fontFamily: 'inherit', textAlign: 'left', cursor: 'pointer'
                }}
              >
                {localized(label)}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

/** 二维码 / 微型二维码的中心图标：上传后自动二值化成单色黑、白底透明，并内嵌到模板。 */
function QrIconFields({ bo, patchBo, prefix }: { bo: BarcodeOptions; patchBo: (patch: Partial<BarcodeOptions>) => void; prefix: string }) {
  const fileRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const pick = async (file: File | undefined) => {
    if (!file) return
    setBusy(true)
    setError('')
    try {
      patchBo({ qrIconImage: await prepareQrIcon(file) })
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
      <input
        ref={fileRef}
        type="file"
        accept="image/png,image/jpeg,image/gif,image/webp,image/bmp"
        style={{ display: 'none' }}
        data-testid={`${prefix}-icon-file`}
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ''
          void pick(file)
        }}
      />
      <button
        type="button"
        data-testid={`${prefix}-icon-upload`}
        disabled={busy}
        onClick={() => fileRef.current?.click()}
        style={{ ...selStyle, cursor: busy ? 'default' : 'pointer' }}
      >
        {busy ? <LText text="处理中…"/> : bo.qrIconImage ? <LText text="更换图标"/> : <LText text="上传图标"/>}
      </button>
      {bo.qrIconImage && (
        <>
          <img src={bo.qrIconImage} alt="" data-testid={`${prefix}-icon-preview`} style={{ width: 28, height: 28, objectFit: 'contain', border: '1px solid #E4E3DD', background: '#fff' }} />
          <button type="button" data-testid={`${prefix}-icon-remove`} onClick={() => patchBo({ qrIconImage: undefined })} style={{ ...selStyle, cursor: 'pointer' }}>
            <LText text="移除"/>
          </button>
        </>
      )}
      <label style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 12.5 }}>
        <LText text="图标大小"/>
        <input
          type="number"
          min={5}
          max={40}
          data-testid={`${prefix}-icon-size`}
          value={qrIconSizePct(bo.qrIconSizePct)}
          onChange={(event) => patchBo({ qrIconSizePct: qrIconSizePct(parseInt(event.target.value || '20', 10)) })}
          style={{ ...numStyle, width: 60 }}
        />
        %
      </label>
      {error && <span style={{ color: '#C0392B', fontSize: 11 }}>{error}</span>}
    </div>
  )
}

const FONT_SIZE_OPTIONS: Array<{ label: string; value: string }> = [
  ...[8, 9, 10, 11, 12, 14, 16, 18, 20, 22, 24, 26, 28, 36, 48, 72].map((size) => ({ label: String(size), value: String(size) })),
  ...([
    ['初号', 42], ['小初', 36], ['一号', 26], ['小一', 24], ['二号', 22], ['小二', 18], ['三号', 16], ['小三', 15],
    ['四号', 14], ['小四', 12], ['五号', 10.5], ['小五', 9], ['六号', 8], ['小六', 7], ['七号', 5]
  ] as Array<[string, number]>).map(([name, size]) => ({ label: `${name}(${size})`, value: String(size) }))
]

/** 档位只作候选：字号现在可输入任意磅值（导入的 lsdx 是 13 / 7.88 这类不在档位里的值）。
 *  中文号数只本地化名字，括号里的磅值原样保留（同原来的 FontSizeText）。 */
function fontSizePresets(language: Language): FontSizePreset[] {
  return FONT_SIZE_OPTIONS.map((option) => {
    const match = /^(.*?)(\(.*\))$/.exec(option.label)
    return { value: Number(option.value), label: match ? localizePropertyLabel(match[1], language) + match[2] : option.label }
  })
}

/** EAN/UPC 族：真机上这些码制的「供人识读字符 · 位置」只有 3 项（默认/无/条码下方）。 */
const EAN_UPC_SYMBOLOGIES = ['ean13', 'ean8', 'upca', 'upce']
import { BARCODE_TYPES, DM_VERSION_OPTIONS, W2N_SYMBOLOGIES, isCommonBarcode, isSquareMatrixCode, isTwoDimensional } from '../editor/barcodeTypes'
import { useEntitlements } from '../features/entitlement/useEntitlements'
import { openMembershipPurchase } from '../features/entitlement/entitlementActions'
import { usesTwentyFiveOptions } from '../../../shared/domain/barcodeCharset'
import {
  BARCODE_AUTO_LABEL,
  PDF417_COLUMN_OPTIONS,
  PDF417_ROW_OPTIONS,
  X_SIZE_FIXED_LABEL,
  barcodeReductionLadder,
  snapXSizeMil,
  xSizeMilFromOptionLabel,
  xSizeMilOptionLabel,
  xSizeMilOptionLabels
} from './barcodeSizeFields'
import { barcodeTypeReset } from '../features/object-properties/barcodeTypeReset'
import { propertyTabsFor, type PropertyTabKey } from '../features/object-properties/propertyTabs'
import { initialFontCategory, printerFontDisplayFamily, printerFontLabel, printerFontNotice, printerFontOptions, supportsPrinterFont, type FontCategory } from '../features/object-properties/fontCategories'
import { printerFontPreviewStyle, printerFontSpec } from '../features/object-properties/printerFontPreview'
import type { CommandSet, PortType } from '../../../shared/domain/printer'
import { useI18n } from '../features/i18n/useI18n'
import { DEFAULT_LAYER_ID, type Layer } from '../../../shared/domain/layers'
import LText from '../features/i18n/LText'
import FontSizeInput, { type FontSizePreset } from '../editor/FontSizeInput'
import type { Language } from '../../../shared/i18n/types'
import { localizePropertyLabel } from '../../../shared/i18n/property.en-US'
import { useObjectGeometryDraft } from '../features/object-properties/useObjectGeometryDraft'
import { dmFrameModuleDots, qrCodeSideMm, qrCodeSideMmSync, qrXSizeForFrame, qrXSizeForFrameSync } from '../features/object-properties/qrFrame'
import TextFontSample from '../features/object-properties/TextFontSample'
import BarcodeSourcePage from '../features/object-properties/BarcodeSourcePage'
import { inspectImage, prepareEmbeddedImage } from '../print/imageValidation'
import { IMAGE_FILE_FILTERS } from '../types'

interface Props {
  obj: LabelObject
  datasets: Record<string, import('../types').Dataset>
  connections?: Record<string, import('../types').DbConnectionConfig>
  allowMultipleDatabaseConnections?: boolean
  onPatch: (patch: Partial<LabelObject>) => void
  onClose: () => void
  /** 初始页签（数据工具点击对象时定位到"数据源"） */
  initialTab?: string
  /** 模板公共颜色索引表（变色设置-共享索引表） */
  colorIndexTable?: string[]
  /** 更新模板公共属性（如公共颜色索引表） */
  onPatchDoc?: (patch: Partial<import('../types').LabelDoc>) => void
  /** 标签宽/高（毫米），用于常规页“位置对齐”下拉 */
  labelWidthMm?: number
  labelHeightMm?: number
  /** 当前打印机是否支持可变颜色打印（帮助 getstart_color.html 的自动判定结果） */
  printerSupportsColor?: boolean
  /** 当前文档绑定的打印机驱动：决定「打印机自建」字体的可选项（TSPL: Font0-8 / ZPL: A-Z 与 0 / CPCL: Font0-7） */
  printerDriver?: CommandSet
  /** 当前打印机品牌：字体页按品牌列出该机型的固件字库（对标 LabelShop） */
  printerBrand?: string
  /** 当前打印机 DPI：二维码框按实际打印点取整（默认 203）。 */
  printerDpi?: number
  /** 当前打印机端口：驱动端口不读打印机内建字体，需要提示并自动回退为屏幕字体。 */
  printerPortType?: PortType
  /** 介质：0 卷筒 / 1 平张 / 2 条幅。 */
  mediaType?: 0 | 1 | 2
  /** 当前数据库记录指针：数据源页示例显示当前字段值。 */
  recordIndex?: number
  /** 文档里已用过的共享变量名（真机「变量共享名称」是可编辑组合框，可从已有名里选） */
  docSharedNames?: string[]
  /** 文档里已有的键盘输入项名称（新建键盘输入时给唯一默认名，避免多个元素合并成一个输入框） */
  docKeyboardLabels?: string[]
  /** 文档图层（019）；用于「图层」下拉 */
  layers?: Layer[]
  /** 底排「帮助」按钮（真机底排 = 确定 / 取消 / 应用(&A)[隐藏] / 帮助，probe-44-two-objects-tree.txt）。 */
  onHelp?: () => void
  /** 企业模板编辑者可将当前顶层元素开放给其他可访问成员修改。 */
  canConfigureOpenElement?: boolean
  elementOpen?: boolean
  onToggleOpenElement?: (open: boolean) => void
  /** 元素级受限编辑模式下禁止换层。 */
  layersDisabled?: boolean
}

const numStyle: React.CSSProperties = {
  padding: '6px 8px',
  border: '1px solid #D5D4CD',
  borderRadius: 6,
  fontSize: 13,
  width: 72,
  fontFamily: 'inherit'
}
const fullStyle: React.CSSProperties = { ...numStyle, width: '100%', boxSizing: 'border-box' }

/**
 * 「条码」页的三个分组框样式与真机 `probe-60-barcode-props-tree.txt` 的 group box 行一一对应
 * （`尺寸`(928,521) / `条码特殊选项`(928,665) / `供人识读字符`(928,821)，三者同为 704 宽、无边框标题）。
 */
const BARCODE_GROUP_STYLE: React.CSSProperties = {
  border: '1px solid #D5D4CD',
  borderRadius: 6,
  padding: '10px 12px 12px',
  margin: 0,
  display: 'flex',
  flexDirection: 'column',
  gap: 12
}
const BARCODE_LEGEND_STYLE: React.CSSProperties = { fontSize: 12.5, color: '#1A1B1C', padding: '0 4px' }

/** 「常规」页带单位的数值行（真机 dump 里 `毫米` 是 Edit 右侧的独立 Static，如 probe-44 的 (1195,491)）。 */
const UNIT_ROW_STYLE: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 6 }
const UNIT_TEXT_STYLE: React.CSSProperties = { fontSize: 12, color: '#4B5563' }
/** 「常规·其它」组里的复选框行（真机是 Button 型复选框，如 `位置锁定(&L)` / `不打印输出(&N)`）。 */
const CHECK_ROW_STYLE: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, color: '#1A1B1C' }

function BarcodeFontFields({ obj, onPatch, printerDriver, printerBrand }: { obj: BarcodeObj; onPatch: (patch: Partial<BarcodeObj>) => void; printerDriver?: CommandSet; printerBrand?: string }) {
  const fonts = useSystemFonts()
  const { language } = useI18n()
  // 二维条码整码走位图，打印机内建字体不参与输出，类别只保留系统 / TrueType。
  const matrixCode = !supportsPrinterFont(obj.symbology)
  const [fontCategory, setFontCategory] = useState<FontCategory>(() => initialFontCategory(matrixCode ? undefined : obj.printerFont))
  const printerFonts = printerFontOptions(printerDriver, printerBrand)
  const fontNameOptions = fontCategory === 'printer'
    ? (obj.printerFont && !printerFonts.includes(obj.printerFont) ? [obj.printerFont, ...printerFonts] : printerFonts)
    : fonts
  const changeFontCategory = (next: FontCategory) => {
    if (matrixCode && next === 'printer') return
    setFontCategory(next)
    // 切回系统 / TrueType 必须解绑，否则指令打印仍会继续用内建字库
    if (next !== 'printer' && obj.printerFont) onPatch({ printerFont: undefined })
  }
  const fontFamily = obj.fontFamily ?? 'Arial'
  const fontSize = obj.fontSize ?? 8 * PT_TO_MM
  const fontWidthScale = obj.fontWidthScale ?? 1
  const charSpacing = obj.charSpacing ?? 0
  const sample = obj.source.kind === 'constant' ? String(obj.source.value ?? '').slice(0, 40) : '12345678'
  const style = obj.bold && obj.italic ? 'boldItalic' : obj.bold ? 'bold' : obj.italic ? 'italic' : 'normal'
  /** 示例区字号与打印机内建字体的近似预览（同文字属性页） */
  const barcodePreviewFontPx = Math.max(10, Math.min(34, (fontSize / PT_TO_MM) * 1.333))
  const barcodePrinterPreview = fontCategory === 'printer' && obj.printerFont
    ? printerFontPreviewStyle(obj.printerFont, printerDriver, barcodePreviewFontPx, printerBrand)
    : null

  return (
    <>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 12 }}>
        <FormField label="字体类别(&L):">
          <select data-testid="barcode-font-category" accessKey="l" data-access-suffix="(L)" value={fontCategory} onChange={(e) => changeFontCategory(e.target.value as FontCategory)} style={{ ...selStyle, width: '100%', minWidth: 0 }}>
            <option value="system"><LText text="系统字体"/></option>
            <option value="truetype"><LText text="TrueType 字体"/></option>
            <option value="printer" disabled={matrixCode}><LText text="打印机自建"/></option>
          </select>
        </FormField>
        <FormField label="字体名称(&T):">
          <select
            data-testid="barcode-font-family"
            accessKey="t"
            data-access-suffix="(T)"
            value={fontCategory === 'printer' ? (obj.printerFont ?? '') : fontFamily}
            onChange={(e) => {
              if (fontCategory !== 'printer') {
                onPatch({ fontFamily: e.target.value, printerFont: undefined })
                return
              }
              const value = e.target.value
              const display = printerFontDisplayFamily(value, printerDriver, printerBrand)
              // 打印机字库在电脑上没有真实字形：同步切换成目录里的模拟显示字体。
              onPatch({ printerFont: value || undefined, ...(display ? { fontFamily: display } : {}) } as never)
            }}
            disabled={fontCategory === 'printer' && fontNameOptions.length === 0}
            style={{ ...selStyle, width: '100%', minWidth: 0 }}
          >
            {fontCategory === 'printer' && <option value=""><LText text="自动"/></option>}
            {fontNameOptions.map((font) => {
              const spec = printerFontSpec(font, printerDriver)
              const label = printerFontLabel(font, printerDriver, printerBrand)
                ?? (font === 'Font0' && printerDriver === 'tspl' ? 'Font0（8×12 点阵）' : spec ? `${font} (${spec})` : font)
              return (
                <option key={font} value={font}>
                  {label}
                </option>
              )
            })}
          </select>
        </FormField>
        <FormField label="字体样式(&Y):">
          <select
            data-testid="barcode-font-style"
            accessKey="y"
            data-access-suffix="(Y)"
            value={style}
            onChange={(e) => onPatch({ bold: e.target.value === 'bold' || e.target.value === 'boldItalic', italic: e.target.value === 'italic' || e.target.value === 'boldItalic' })}
            style={{ ...selStyle, width: '100%', minWidth: 0 }}
          >
            <option value="normal"><LText text="正常体"/></option>
            <option value="bold"><LText text="粗体"/></option>
            <option value="italic"><LText text="斜体"/></option>
            <option value="boldItalic"><LText text="粗斜体"/></option>
          </select>
        </FormField>
        <FormField label="大小(&P):">
          <FontSizeInput
            pt={fontSize / PT_TO_MM}
            presets={fontSizePresets(language)}
            onCommit={(pt) => onPatch({ fontSize: pt * PT_TO_MM })}
            testId="barcode-font-size"
            accessKey="p"
            accessSuffix="(P)"
            style={{ ...selStyle, width: '100%', minWidth: 0 }}
          />
        </FormField>
      </div>
      <fieldset data-testid="barcode-font-group-effects" style={BARCODE_GROUP_STYLE}>
        <legend style={BARCODE_LEGEND_STYLE}><MCaption text="特殊效果"/></legend>
        <div style={{ display: 'grid', gridTemplateColumns: '190px 1fr', gap: 14 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <label style={CHECK_ROW_STYLE}>
              <input type="checkbox" data-testid="barcode-font-strikeout" accessKey="s" data-access-suffix="(S)" checked={obj.strikeout === true} onChange={(e) => onPatch({ strikeout: e.target.checked })} />
              <MCaption text="删除线(&S)"/>
            </label>
            <label style={CHECK_ROW_STYLE}>
              <input type="checkbox" data-testid="barcode-font-underline" accessKey="u" data-access-suffix="(U)" checked={obj.underline === true} onChange={(e) => onPatch({ underline: e.target.checked })} />
              <MCaption text="下划线(&U)"/>
            </label>
            <label style={CHECK_ROW_STYLE}>
              <input type="checkbox" data-testid="barcode-font-reverse" accessKey="w" data-access-suffix="(W)" checked={obj.reverse === true} onChange={(e) => onPatch({ reverse: e.target.checked })} />
              <MCaption text="黑底白字(&W)"/>
            </label>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <FormField label="字体宽度方向缩放倍数(&H):">
              <input data-testid="barcode-font-width-scale" accessKey="h" data-access-suffix="(H)" type="number" min={0.1} max={10} step={0.01} value={fontWidthScale} onChange={(e) => onPatch({ fontWidthScale: Math.max(0.1, Math.min(10, parseFloat(e.target.value) || 1)) })} style={numStyle} />
            </FormField>
            <button type="button" data-testid="barcode-font-color" accessKey="c" data-access-suffix="(C)" disabled style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 14px', borderRadius: 6, border: '1px solid #D5D4CD', background: '#fff', color: '#6B7280', cursor: 'default', fontFamily: 'inherit', fontSize: 13 }}>
              <MCaption text="颜色(&C)..."/>
              <span data-testid="barcode-font-color-swatch" style={{ width: 20, height: 20, border: '1px solid #8A8880', background: obj.color ?? '#000000' }} />
            </button>
            <FormField label="字间距(&J):">
              <div style={UNIT_ROW_STYLE}>
                <input data-testid="barcode-font-char-spacing" accessKey="j" data-access-suffix="(J)" type="number" min={0} max={100} step={0.1} value={charSpacing} onChange={(e) => onPatch({ charSpacing: Math.max(0, Math.min(100, parseFloat(e.target.value) || 0)) })} style={numStyle} />
                <span style={UNIT_TEXT_STYLE}><LText text="毫米"/></span>
              </div>
            </FormField>
          </div>
        </div>
      </fieldset>
      <fieldset data-testid="barcode-font-group-sample" style={BARCODE_GROUP_STYLE}>
        <legend style={BARCODE_LEGEND_STYLE}><MCaption text="示例"/></legend>
        <div data-testid="barcode-font-preview" style={{ border: '1px solid #D8D6CF', borderRadius: 6, padding: '10px 12px', background: '#FCFCFA', maxWidth: '100%', boxSizing: 'border-box', overflow: 'hidden' }}>
          <div data-testid="barcode-font-sample-label" style={{ fontSize: 12, color: '#6B7280', marginBottom: 6 }}><MCaption text="显示示例"/></div>
          <div data-testid="barcode-font-sample" data-printer-font-preview={barcodePrinterPreview ? 'true' : undefined} style={{ fontFamily: barcodePrinterPreview?.fontFamily ?? fontFamily, fontSize: barcodePrinterPreview?.fontSizePx ?? barcodePreviewFontPx, fontWeight: obj.bold ? 700 : 400, fontStyle: obj.italic ? 'italic' : 'normal', textDecoration: [obj.underline ? 'underline' : '', obj.strikeout ? 'line-through' : ''].filter(Boolean).join(' ') || 'none', letterSpacing: `${charSpacing * 96 / 25.4}px`, maxWidth: '100%', boxSizing: 'border-box', color: obj.reverse ? '#ffffff' : (obj.color ?? '#000000'), background: obj.reverse ? '#000000' : 'transparent', overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }}>
            <span style={{ display: 'inline-block', transform: `scaleX(${fontWidthScale * (barcodePrinterPreview?.scaleX ?? 1)})`, transformOrigin: 'left center' }}>
              {sample || '12345678'}
            </span>
          </div>
        </div>
      </fieldset>
    </>
  )
}

/**
 * 真机「文字属性 → 文本」页 `类型` 组里的三个单选按钮
 * （`parity/reference/labelshop/probe-r201-textprops-text-tree.txt`：`Button 单行(&S)` / `多行(&M)` / `圆形(&C)`，
 * 三个都是 121×30 的 Button，x 依次为 1025 / 1223 / 1421 —— 同一行、等距，即一组**单选**）。
 * 标题原文带 MFC 加速键标记，渲染一律经 `displayMfcCaption`（DIFF-83）。
 */
const TEXT_KIND_OPTIONS = [
  { value: 'single' as const, caption: '单行(&S)', accel: 's' as const },
  { value: 'multi' as const, caption: '多行(&M)', accel: 'm' as const },
  { value: 'circle' as const, caption: '圆形(&C)', accel: 'c' as const }
]

/** 字体样式列表（原版三个简单组合框之一：正常体/粗体/斜体/粗斜体）。 */
const TEXT_STYLE_OPTIONS = [
  { value: 'normal', label: '正常体' },
  { value: 'bold', label: '粗体' },
  { value: 'italic', label: '斜体' },
  { value: 'boldItalic', label: '粗斜体' }
] as const

function randomHex8(): string {
  const bytes = new Uint8Array(4)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (value) => value.toString(16).padStart(2, '0')).join('').toUpperCase()
}

// 页签：只保留底部指示条。必须显式 `border: none`——只写 borderBottom 的话，
// 浏览器给 button 的默认边框会留在上、左、右三边，看着就是一圈脏描边。
const TAB = (active: boolean) => ({
  padding: '7px 18px',
  marginBottom: -1,
  fontSize: 13,
  fontWeight: active ? 600 : 400,
  color: active ? '#2E6E93' : '#4B5563',
  border: 'none',
  borderBottom: active ? '2px solid #2E6E93' : '2px solid transparent',
  borderRadius: '6px 6px 0 0',
  background: 'none',
  cursor: 'pointer',
  fontFamily: 'inherit',
  transition: 'color 120ms ease, background 120ms ease'
})

const OBJ_LABEL: Record<string, string> = {
  text: '文字',
  barcode: '条码',
  rfid: 'RFID',
  rect: '矩形',
  line: '直线',
  ellipse: '圆形',
  table: '表格',
  image: '图片',
  group: '组合'
}

function resizedTableAxis(values: number[] | undefined, oldCount: number, nextCount: number, keepSize: boolean): number[] | undefined {
  if (!values || values.length !== oldCount) return undefined
  if (!keepSize) return undefined
  const average = values.reduce((sum, value) => sum + Math.max(0.01, value), 0) / Math.max(1, oldCount)
  return Array.from({ length: nextCount }, (_, index) => Math.max(0.01, values[index] ?? average))
}

const NAMED_COLORS: Record<string, string> = {
  black: '#000000', white: '#FFFFFF', red: '#FF0000', green: '#008000', blue: '#0000FF',
  yellow: '#FFFF00', cyan: '#00FFFF', magenta: '#FF00FF', gray: '#808080', grey: '#808080',
  orange: '#FFA500', purple: '#800080', brown: '#A52A2A', lime: '#00FF00', navy: '#000080'
}

function colorDetails(value: string): { rgb: string; hex: string | null } {
  const raw = value.trim()
  const named = NAMED_COLORS[raw.toLowerCase()]
  const hex = named ?? (/^#[0-9a-f]{6}$/i.test(raw) ? raw.toUpperCase() : null)
  if (!hex) return { rgb: '—', hex: null }
  const digits = hex.slice(1)
  const channels = [0, 2, 4].map((offset) => parseInt(digits.slice(offset, offset + 2), 16))
  return { rgb: `rgb(${channels.join(', ')})`, hex }
}

function ColorIndexTableEditor({ values, onChange, testIdPrefix }: { values: string[]; onChange: (values: string[]) => void; testIdPrefix: string }) {
  const { language } = useI18n()
  const setAt = (index: number, value: string) => onChange(values.map((current, item) => item === index ? value : current))
  return (
    <div data-testid="color-index-table" style={{ border: '1px solid #D8D6CF', borderRadius: 6, overflow: 'hidden' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
        <thead>
          <tr style={{ background: '#F4F5F6', color: '#4B5563' }}>
            {['颜色索引', '颜色', 'RGB颜色值', '十六进制'].map((label) => <th key={label} style={{ padding: '7px 6px', borderBottom: '1px solid #D8D6CF', textAlign: 'left', fontWeight: 600 }}><LText text={label}/></th>)}
            <th style={{ padding: '7px 6px', borderBottom: '1px solid #D8D6CF', width: 48 }} />
          </tr>
        </thead>
        <tbody>
          {values.length === 0 && <tr><td colSpan={5} style={{ padding: 10, color: '#9AA0A6', textAlign: 'center' }}><LText text="暂无颜色索引，请添加颜色"/></td></tr>}
          {values.map((value, index) => {
            const details = colorDetails(value)
            return (
              <tr key={`${testIdPrefix}-${index}`} data-testid={`${testIdPrefix}-row-${index}`}>
                <td style={{ padding: '5px 6px', borderBottom: '1px solid #ECEBE6', color: '#6B7280' }}>{index + 1}</td>
                <td style={{ padding: '5px 6px', borderBottom: '1px solid #ECEBE6' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                    <span aria-hidden="true" style={{ width: 18, height: 18, border: '1px solid #9AA0A6', borderRadius: 3, background: details.hex ?? value }} />
                    <input data-testid={`${testIdPrefix}-value-${index}`} value={value} onChange={(event) => setAt(index, event.target.value)} placeholder={localizePropertyLabel('#RRGGBB 或 red', language)} style={{ ...numStyle, width: 125, padding: '4px 6px', fontSize: 12 }} />
                    <input aria-label={`颜色索引${index + 1}取色`} type="color" value={details.hex ?? '#000000'} onChange={(event) => setAt(index, event.target.value.toUpperCase())} style={{ width: 28, height: 24, padding: 0, border: 'none' }} />
                  </div>
                </td>
                <td style={{ padding: '5px 6px', borderBottom: '1px solid #ECEBE6', color: '#4B5563' }}>{details.rgb}</td>
                <td style={{ padding: '5px 6px', borderBottom: '1px solid #ECEBE6', color: '#4B5563', fontFamily: 'Consolas, monospace' }}>{details.hex ?? '—'}</td>
                <td style={{ padding: '5px 6px', borderBottom: '1px solid #ECEBE6' }}><button type="button" data-testid={`${testIdPrefix}-remove-${index}`} onClick={() => onChange(values.filter((_, item) => item !== index))} style={{ border: 'none', background: 'none', color: '#B42318', cursor: 'pointer', fontSize: 12 }}><LText text="删除"/></button></td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <div style={{ padding: '7px 8px', borderTop: '1px solid #ECEBE6', background: '#FAFAF8' }}>
        <button type="button" data-testid={`${testIdPrefix}-add`} onClick={() => onChange([...values, '#000000'])} style={{ padding: '4px 10px', border: '1px solid #C8C6BF', borderRadius: 5, background: '#fff', cursor: 'pointer', fontSize: 12 }}><LText text="添加颜色"/></button>
      </div>
      {/* 帮助 color_main.html：颜色索引表包括十个预先定义的颜色，分别对应索引 0 到 9 */}
      <div data-testid={`${testIdPrefix}-predefined`} style={{ padding: '7px 8px', borderTop: '1px solid #ECEBE6' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 12px' }}>
          {DEFAULT_COLOR_INDEX_TABLE.map((color, index) => (
            <span key={color} data-testid={`${testIdPrefix}-predefined-row-${index}`} style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 11.5, color: '#4B5563' }}>
              <span aria-hidden="true" style={{ width: 14, height: 14, border: '1px solid #9AA0A6', borderRadius: 3, background: color }} />
              {index} {color}
            </span>
          ))}
        </div>
      </div>
    </div>
  )
}

function resizeTableRows(table: TableObj, rows: number): Partial<TableObj> {
  return {
    rows,
    rowHeights: resizedTableAxis(table.rowHeights, table.rows, rows, table.keepSize === true),
    merges: (table.merges ?? []).filter((merge) => merge.r < rows && merge.r2 < rows)
  }
}

function resizeTableCols(table: TableObj, cols: number): Partial<TableObj> {
  return {
    cols,
    colWidths: resizedTableAxis(table.colWidths, table.cols, cols, table.keepSize === true),
    merges: (table.merges ?? []).filter((merge) => merge.c < cols && merge.c2 < cols)
  }
}

/** 对象属性对话框（双击对象 / 右键"属性" / Alt+Enter）：按对象类型细分页签 */
export default function ObjectPropsDialog({ obj: initialObj, datasets, connections, allowMultipleDatabaseConnections, onPatch: applyPatch, onClose, initialTab, colorIndexTable, onPatchDoc: applyDocPatch, labelWidthMm, labelHeightMm, printerSupportsColor = true, printerDriver, printerBrand, printerDpi = 203, printerPortType, recordIndex = 0, docSharedNames = [], docKeyboardLabels = [], layers = [], onHelp, canConfigureOpenElement = false, elementOpen = false, onToggleOpenElement, layersDisabled = false }: Props) {
  const { t, language } = useI18n()
  const fontNames = useSystemFonts()
  const { state: entitlement } = useEntitlements()
  const L = (text: string) => localizePropertyLabel(text, language)
  const objectType = initialObj.type
  const rfidLocked = objectType === 'rfid' && !entitlement.features.rfidObjects
  const propsLocked = !entitlement.editable || rfidLocked
  // Property editing is transactional. The old dialog wrote most fields to
  // the document on every keystroke, so “取消” only rolled back geometry.
  // Keep a local draft and commit it once, preserving the original dialog
  // workflow while making cancel reliable for every tab.
  const draftRef = useRef<LabelObject>(initialObj)
  const [obj, setObj] = useState<LabelObject>(initialObj)
  const [colorIndexDraft, setColorIndexDraft] = useState<string[]>(colorIndexTable ?? [])
  const onPatch = (patch: Partial<LabelObject>) => {
    // 只读或该对象所属功能被当前版本锁定时，属性页只允许查看。
    if (propsLocked) return
    const next = { ...draftRef.current, ...patch } as LabelObject
    draftRef.current = next
    setObj(next)
  }
  const type = obj.type
  const imageDataSourceTab = type === 'image' && (obj as ImageObj).imgType === 'datasource'
  const tabs = propertyTabsFor(type, imageDataSourceTab)

  const legacyTab = initialTab === 'appearance'
    ? (type === 'text' ? 'font' : type === 'barcode' ? 'barcode' : type === 'image' ? 'image' : type === 'table' ? 'table' : 'shape')
    : (type === 'barcode' && initialTab === 'text' ? 'font' : initialTab)
  const startKey = (legacyTab && tabs.some((t) => t.key === legacyTab) ? legacyTab : tabs[0].key) as PropertyTabKey
  const [tab, setTab] = useState<PropertyTabKey>(startKey)
  const { x, setX, y, setY, w, setW, h, setH, rotation: rot, setRotation: setRot, commit: commitGeom } = useObjectGeometryDraft(obj, onPatch)
  /**
   * 方形矩阵码：切换码制 / 改 X 尺寸时把对象框收成「模组数 × X」。
   * bwip 已加载时同步算完（编辑器渲染过条码就是这种情况）；首次未加载则异步补一次。
   * 只处理常量文本：动态数据要等实际记录才能知道模组数。
   */
  const linearFrameSyncSeq = useRef(0)
  /** 一维码改 X 尺寸时把对象框宽度同步成实际码区宽度（按打印机整数点口径）。 */
  const syncLinearFrameToX = (symbology: string, text: string, barcodeOptions: BarcodeOptions | undefined) => {
    if (isTwoDimensional(symbology) || isSquareMatrixCode(symbology, barcodeOptions) || !text.trim()) return
    const apply = (widthMm: number | null) => {
      if (!widthMm || !(widthMm > 0)) return
      const nextW = round2(widthMm)
      setW(String(nextW))
      onPatch({ w: nextW } as never)
    }
    const probe: BarcodeObj = { ...(draftRef.current as BarcodeObj), barcodeStretch: false, barcodeOptions }
    const immediate = measureLinearBarcodeFrameWidthMmSync(probe, text, printerDpi)
    if (immediate) {
      apply(immediate)
      return
    }
    const seq = ++linearFrameSyncSeq.current
    void measureBarcodeFrameMm(probe, text, printerDpi).then((size) => {
      if (seq === linearFrameSyncSeq.current) apply(size?.widthMm ?? null)
    })
  }
  const qrFrameSyncSeq = useRef(0)
  const syncQrFrameToX = (symbology: string, text: string, barcodeOptions: BarcodeOptions | undefined) => {
    if (!isSquareMatrixCode(symbology, barcodeOptions) || !text.trim()) return
    const apply = (side: number | null) => {
      if (!side) return
      setW(String(side))
      setH(String(side))
      onPatch({ w: side, h: side } as never)
    }
    const immediate = qrCodeSideMmSync(symbology, text, barcodeOptions, printerDpi)
    if (immediate) {
      apply(immediate)
      return
    }
    const seq = ++qrFrameSyncSeq.current
    void qrCodeSideMm(symbology, text, barcodeOptions, printerDpi).then((side) => {
      if (seq === qrFrameSyncSeq.current) apply(side)
    })
  }
  /**
   * 方形矩阵码：改对象宽/高时反向更新 X 尺寸，让码区跟着框走（与拖动手柄同一语义）。
   * 只处理常量文本；固定宽度由框决定，不需要反算。
   */
  const qrXSyncSeq = useRef(0)
  const syncQrXToFrame = (frameMm: number) => {
    if (!(frameMm > 0)) return
    const current = draftRef.current as BarcodeObj
    if (!isSquareMatrixCode(current.symbology, current.barcodeOptions) || !barcodeConstantText.trim()) return
    const apply = (x: { xSizeMm: number; xSizeMil: number } | null) => {
      if (!x) return
      const latest = draftRef.current as BarcodeObj
      const nextOptions = { ...(latest.barcodeOptions ?? {}), xSizeFixed: false, xSizeMm: x.xSizeMm, xSizeMil: x.xSizeMil }
      onPatch({ barcodeOptions: nextOptions } as never)
      const side = qrCodeSideMmSync(latest.symbology, barcodeConstantText, nextOptions, printerDpi)
      if (side) {
        setW(String(side))
        setH(String(side))
        onPatch({ w: side, h: side } as never)
      }
    }
    const immediate = qrXSizeForFrameSync(current.symbology, barcodeConstantText, current.barcodeOptions, frameMm, printerDpi)
    if (immediate) {
      apply(immediate)
      return
    }
    const seq = ++qrXSyncSeq.current
    void qrXSizeForFrame(current.symbology, barcodeConstantText, current.barcodeOptions, frameMm, printerDpi).then((x) => {
      if (seq === qrXSyncSeq.current) apply(x)
    })
  }
  const [mergeR, setMergeR] = useState(0)
  const [mergeC, setMergeC] = useState(0)
  const [mergeR2, setMergeR2] = useState(0)
  const [mergeC2, setMergeC2] = useState(0)
  const [mergeMsg, setMergeMsg] = useState('')
  const [imageMsg, setImageMsg] = useState('')
  /** 「字体」页的 `颜色(&C)...` 按钮（真机是 Button，点开系统取色器）——隐藏的 color 输入由它触发。 */
  const fontColorRef = useRef<HTMLInputElement | null>(null)
  /** 浏览图片对话框的「预览图片」勾选（帮助 label_object_create_drag.html），默认勾选 */
  const [imagePreview, setImagePreview] = useState(true)
  // 帮助 color_main.html：图片只有单色的黑白图片支持可变颜色——对嵌入/链接图片做真实像素判定。
  // 同一次解码顺带取原图尺寸（毫米），供「保持长宽比」把属性页的毫米换算成绘制百分比。
  const [imageMono, setImageMono] = useState<'mono' | 'color' | 'unknown' | null>(null)
  const [imageNaturalMm, setImageNaturalMm] = useState<{ width: number; height: number } | null>(null)
  useEffect(() => {
    if (obj.type !== 'image') { setImageMono(null); setImageNaturalMm(null); return }
    const img = obj as ImageObj
    const kind = img.imgType ?? 'embed'
    // 数据源图片的内容在打印时才确定，按 原版 的单色位图语义放行（见 imageColorAllowed）。
    if (kind === 'directory' || kind === 'datasource') { setImageMono(null); setImageNaturalMm(null); return }
    let cancelled = false
    const run = async () => {
      let src = img.src ?? ''
      if (kind === 'link' && img.linkPath) {
        try {
          const r = await window.maxlabel.readImage(img.linkPath)
          if (r.ok && r.dataUrl) src = r.dataUrl
        } catch { /* 读不到就按 unknown 处理 */ }
      }
      const info = await inspectImage(src)
      if (!cancelled) { setImageMono(info.mono); setImageNaturalMm(info.naturalMm) }
    }
    void run()
    return () => { cancelled = true }
  }, [obj])
  // 「原始尺寸」锁定原图大小：解码拿原图尺寸后（或在属性里切到原始尺寸时）把对象宽高还原成原图尺寸。
  useEffect(() => {
    if (obj.type !== 'image' || !imageNaturalMm) return
    const img = obj as ImageObj
    if ((img.imageFit ?? 'fit') !== 'original') return
    const naturalW = round2(imageNaturalMm.width)
    const naturalH = round2(imageNaturalMm.height)
    if (img.w === naturalW && img.h === naturalH) return
    setW(String(naturalW))
    setH(String(naturalH))
    onPatch({ w: naturalW, h: naturalH } as never)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [imageNaturalMm, obj])
  /** 「字体」页首行「字体类别」：系统 / TrueType 共用系统字体清单，打印机自建按驱动列字库。
   *  类别本身不落文档 —— 已绑定 printerFont 就是「打印机自建」，否则按「系统」显示。 */
  const [fontCategory, setFontCategory] = useState<FontCategory>(() =>
    initialFontCategory(initialObj.type === 'text' ? (initialObj as TextObj).printerFont : undefined)
  )
  /** 表格逐行行高/逐列列宽（帮助 label_object_page_form.html），空数组表示均分 */
  const tableRowHeights = (obj.type === 'table' ? (obj as TableObj).rowHeights : undefined) ?? []
  const tableColWidths = (obj.type === 'table' ? (obj as TableObj).colWidths : undefined) ?? []

  const commit = () => {
    const committed = draftRef.current
    applyPatch(committed)
    if (applyDocPatch && JSON.stringify(colorIndexDraft) !== JSON.stringify(colorIndexTable ?? [])) {
      applyDocPatch({ colorIndexTable: colorIndexDraft })
    }
    onClose()
  }

  const textObj = type === 'text' ? (obj as TextObj) : null
  /** 「打印机自建」清单随驱动变化；已绑定但当前驱动不认的字体也保留在列表里，避免选中值显示空白。 */
  const printerFonts = printerFontOptions(printerDriver, printerBrand)
  const fontNotice = printerFontNotice(printerPortType, printerDriver)
  const fontNameOptions = fontCategory === 'printer'
    ? (textObj?.printerFont && !printerFonts.includes(textObj.printerFont) ? [textObj.printerFont, ...printerFonts] : printerFonts)
    : fontNames
  const changeFontCategory = (next: FontCategory) => {
    setFontCategory(next)
    // 切回系统 / TrueType 必须解绑，否则指令打印仍会继续用内建字库
    if (next !== 'printer' && textObj?.printerFont) onPatch({ printerFont: undefined } as never)
  }
  const [previewPt, setPreviewPt] = useState<number | null>(null)
  const [widthScaleDraft, setWidthScaleDraft] = useState<string | null>(null)
  /** 真机「文本」页 `类型` 组当前选中的单选（默认单行 —— 与真机 dump 的现场态一致） */
  const textKind = (textObj as { textType?: 'single' | 'multi' | 'circle' } | null)?.textType ?? 'single'
  const textAlignValue = (((textObj as { align?: string } | null)?.align ?? 'left') as TextAlignValue)
  const textDockValue = displayedTextDock(textAlignValue, (textObj as { textDock?: TextDockValue } | null)?.textDock)
  const textVertical = (textObj as { vertical?: boolean } | null)?.vertical === true
  /** 单行「撑满」的边框就是对象框宽度，行宽度可调（帮助 label_object_page_text.html）；
   *  其它单行状态按真机 dump 保持禁用；多行行宽度是折行宽度。 */
  const lineWidthEditable = textKind !== 'single' || (textObj?.align === 'justify' && !textVertical)
  const textStyle = textObj
    ? (textObj.bold && textObj.italic ? 'boldItalic' : textObj.bold ? 'bold' : textObj.italic ? 'italic' : 'normal')
    : 'normal'
  const textStyleLabel = TEXT_STYLE_OPTIONS.find((option) => option.value === textStyle)?.label ?? '正常体'
  /** 行距模式：自定义毫米优先；否则按 1.5 / 2 倍判断，默认单倍。 */
  const lineSpacingMode: 'single' | 'oneHalf' | 'double' | 'custom' = textObj
    ? textObj.lineSpacingMm !== undefined ? 'custom'
      : textObj.lineSpacing === 2 ? 'double'
        : textObj.lineSpacing === 1.5 ? 'oneHalf'
          : 'single'
    : 'single'
  const barcodeObj = type === 'barcode' ? (obj as BarcodeObj) : null
  const barcodeReductionMm = barcodeObj?.reductionMm ?? 0
  // 缩减量上限：最细条 = 当前 X 尺寸（吸附到当前打印机支持的点阵档）；至少留 5mil。
  const barcodeNarrowBarMil = snapXSizeMil(
    barcodeObj?.barcodeOptions?.xSizeMil
      ?? (barcodeObj?.barcodeOptions?.xSizeMm ? barcodeObj.barcodeOptions.xSizeMm / 0.0254 : undefined),
    printerDpi
  )
  const barcodeConstantText = barcodeObj?.source.kind === 'constant' ? String(barcodeObj.source.value ?? '') : ''
  const dm = barcodeObj?.symbology === 'datamatrix' ? barcodeObj : null
  const dmOptions = dm?.barcodeOptions
  const dmRectangular = !!dm && !isSquareMatrixCode('datamatrix', dmOptions)
  const dmFrameDriven = dmRectangular || dmOptions?.xSizeFixed || !(dmOptions?.xSizeMm || dmOptions?.xSizeMil)
  const [frameDots, setFrameDots] = useState<number | null>(null)
  useEffect(() => {
    setFrameDots(null)
    if (!dm || !dmFrameDriven || !barcodeConstantText.trim()) return
    let active = true
    void dmFrameModuleDots(dm, barcodeConstantText, printerDpi).then(dots => {
      if (active) setFrameDots(dots)
    }).catch(() => { /* Incomplete input uses the nominal X size until valid. */ })
    return () => { active = false }
  }, [dm, dmFrameDriven, barcodeConstantText, printerDpi])
  const dmDots = (dmFrameDriven && frameDots) ||
    Math.max(1, Math.round((dmOptions?.xSizeMm ?? barcodeNarrowBarMil * 0.0254) * printerDpi / 25.4))
  const barcodeReductionLadderValues = dm
    ? dmReductionLadder(dmDots, printerDpi)
    : barcodeReductionLadder(barcodeNarrowBarMil, printerDpi)
  const barcodeMaxReductionMil = barcodeReductionLadderValues[barcodeReductionLadderValues.length - 1] ?? 0
  const barcodeReductionMil = barcodeReductionMm > 0 ? barcodeReductionMm / 0.0254 : 0
  const barcodeReductionOption = String(
    barcodeReductionLadderValues.reduce(
      (best, value) => Math.abs(value - barcodeReductionMil) < Math.abs(best - barcodeReductionMil) ? value : best,
      0
    )
  )
  const patchBarcodeReduction = (value: string) => {
    const mil = Math.max(0, Math.min(barcodeMaxReductionMil, parseFloat(value) || 0))
    onPatch({ reductionMm: mil > 0 ? round2(mil * 0.0254) : 0 } as never)
  }
  const barcodeHasConstantText = barcodeObj?.source.kind === 'constant'
  // 定长数字码制会先按标准位数补 0 / 截前部；校验和画布都看规范化后的内容。
  const barcodeContentCheck = barcodeObj
    ? validateBarcodeContent(barcodeObj.symbology, normalizeBarcodeValue(barcodeObj.symbology, barcodeConstantText, barcodeObj.barcodeOptions))
    : null
  const rfidObj = type === 'rfid' ? (obj as RfidObj) : null
  const rectObj = type === 'rect' ? (obj as RectObj) : null
  const ellipseObj = type === 'ellipse' ? (obj as EllipseObj) : null
  const lineObj = type === 'line' ? (obj as LineObj) : null
  const tableObj = type === 'table' ? (obj as TableObj) : null
  const shapeObj = rectObj ?? ellipseObj
  const shapeValue = rectObj?.shape ?? (ellipseObj ? 'ellipse' : 'rect')
  const rfidAccess = rfidObj?.accessControl ?? { epc: 'none', user: 'none', tid: 'none', accessPassword: 'none', killPassword: 'none' }
  const patchRfidAccess = (key: keyof typeof rfidAccess, value: 'none' | 'lock' | 'unlock') => {
    if (!rfidObj) return
    const accessControl = { ...rfidAccess, [key]: value }
    onPatch({ accessControl, lock: accessControl.epc !== 'none', lockOp: accessControl.epc === 'none' ? undefined : accessControl.epc } as never)
  }
  const source = (obj as { source?: import('../types').DataSource }).source ??
    (imageDataSourceTab ? { kind: 'constant', value: '' } as import('../types').DataSource : undefined)
  const cc = (obj as { colorChange?: ColorChangeConfig }).colorChange
  const patchCc = (p: Partial<ColorChangeConfig>) => {
    onPatch({ colorChange: { mode: 'fixed', tableSource: 'private', privateTable: [], changeMode: 'solid', blockRows: 1, blockCols: 1, variableName: '', inputValue: '', ...cc, ...p } } as never)
  }
  const imageObj = type === 'image' ? (obj as ImageObj) : null
  const imageOriginalSize = imageObj !== null && (imageObj.imageFit ?? 'fit') === 'original'
  /** 进入宽/高输入框时的长宽比。联动不能用实时值：连续输入「24」时，第一位刚把
   *  高度改成 1.33，第二位若按 24/1.33 再算就会把高度锁死。 */
  const imageSizeRatioRef = useRef<number | null>(null)
  const beginImageSizeEdit = () => {
    const width = parseFloat(w)
    const height = parseFloat(h)
    imageSizeRatioRef.current = width > 0 && height > 0 ? width / height : null
  }
  /** 保持长宽比时改一维、另一维按比例跟随；「比例缩放」的绘制尺寸只认百分比，
   *  还要把毫米换算回原图百分比，否则确定后画布上的图片大小不会变。 */
  const patchImageSize = (axis: 'w' | 'h', raw: string) => {
    if (imageObj && (imageObj.imageFit ?? 'fit') === 'original') return
    const next = parseFloat(raw)
    const ratio = imageSizeRatioRef.current
    // 保持边框尺寸时边框可单独拉伸一边；内部图片保持比例与否由渲染按 keepAspect 处理。
    const linkAspect = imageObj !== null && imageObj.keepAspect !== false && (imageObj.imageFit ?? 'fit') !== 'fitBox'
    if (!imageObj || !linkAspect || !(next > 0) || !ratio) {
      if (axis === 'w') setW(raw)
      else setH(raw)
      return
    }
    const width = axis === 'w' ? next : next * ratio
    const height = axis === 'w' ? next / ratio : next
    setW(String(round2(width)))
    setH(String(round2(height)))
    if ((imageObj.imageFit ?? 'fit') !== 'scale' || !imageNaturalMm) return
    const clampPercent = (value: number) => Math.max(1, Math.min(1000, round2(value)))
    onPatch({
      widthPercent: clampPercent(width / imageNaturalMm.width * 100),
      heightPercent: clampPercent(height / imageNaturalMm.height * 100)
    } as never)
  }
  /** 反过来：改百分比时把毫米草稿同步成实际绘制尺寸，提交后模型宽高与画布一致。 */
  const patchImagePercent = (axis: 'w' | 'h', value: number) => {
    if (!imageObj) return
    if ((imageObj.imageFit ?? 'fit') === 'original') return
    if (imageObj.keepAspect === false) {
      onPatch(axis === 'w' ? { widthPercent: value } as never : { heightPercent: value } as never)
      return
    }
    onPatch({ widthPercent: value, heightPercent: value } as never)
    if ((imageObj.imageFit ?? 'fit') !== 'scale' || !imageNaturalMm) return
    setW(String(round2(imageNaturalMm.width * value / 100)))
    setH(String(round2(imageNaturalMm.height * value / 100)))
  }
  /** 切换图片来源：数据源图片出现数据源页，文件地址改由数据源决定。
   *  从链接图片切过来时把原路径迁到常量数据源里，避免刚切过去就找不到图。 */
  const changeImageType = (next: NonNullable<ImageObj['imgType']>) => {
    if (!imageObj) return
    setImageMsg('')
    const patch: Partial<ImageObj> = { imgType: next }
    if (next === 'directory') {
      patch.linkPath = imageObj.imgType === 'datasource' ? imageObj.linkPath : undefined
      patch.source = undefined
      patch.subSources = undefined
      patch.cloudImage = undefined
      patch.src = ''
    } else if (imageObj.imgType === 'directory' && next !== 'datasource') {
      patch.linkPath = undefined
    }
    if (next === 'datasource') {
      if (!imageObj.source) {
        const linkPath = (imageObj.linkPath ?? '').trim()
        if (linkPath && /\.(png|jpe?g|gif|bmp|webp|tiff?)$/i.test(linkPath)) {
          patch.source = { kind: 'constant', value: linkPath }
          patch.linkPath = undefined
        } else {
          patch.source = { kind: 'constant', value: '' }
        }
      }
      onPatch(patch as never)
      setTab('datasource')
      return
    }
    if (next === 'link' && !imageObj.linkPath && imageObj.source?.kind === 'constant' && imageObj.source.value) {
      patch.linkPath = imageObj.source.value
    }
    onPatch(patch as never)
    if (tab === 'datasource') setTab('image')
  }
  const imageDataSourceText = imageObj?.imgType === 'datasource' && imageObj.source
    ? (() => {
        const value = imageObj.source.kind === 'script' ? '' : resolveSourceText(imageObj.source)
        const shown = value || sourcePreview(imageObj.source)
        return resolveImageDataSourcePath(imageObj.linkPath, shown)
      })()
    : ''
  /** 图片来源组的「浏览…」：按当前类型选择文件（嵌入/链接）或目录（数据源图片）。 */
  const browseImage = async () => {
    const kind = imageObj?.imgType ?? 'embed'
    try {
      if (kind === 'directory' || kind === 'datasource') {
        const r = await window.maxlabel.pickDir()
        if (!r.ok) { if (r.message) setImageMsg(r.message); return }
        if (kind === 'directory' && r.path) {
          const result = await window.maxlabel.listDirectoryImages(r.path)
          if (!result.ok || !result.paths.length) {
            setImageMsg(result.message || '目录中没有支持的图片，请重新选择')
            return
          }
          setImageMsg('')
        }
        if (r.ok && r.path) onPatch({ linkPath: r.path } as never)
        return
      }
      if (kind === 'link') {
        const r = await window.maxlabel.pickFile()
        if (r.ok && r.path) onPatch({ linkPath: r.path } as never)
        return
      }
      const r = await window.maxlabel.pickFile({ filters: IMAGE_FILE_FILTERS })
      if (!r.ok || !r.path) return
      const read = await window.maxlabel.readImage(r.path)
      if (!read.ok || !read.dataUrl) {
        setImageMsg(read.message ?? '图片内容无法解码')
        return
      }
      const src = await prepareEmbeddedImage(read.dataUrl)
      setImageMsg('')
      onPatch({ src } as never)
    } catch (error) {
      setImageMsg(error instanceof Error ? error.message : String(error))
    }
  }
  // 帮助 color_main.html：直线/矩形/图片仅整体变色；文字整体或逐字符；条码整体/区块/渐变
  const colorGranularities = colorGranularityOptions(type)
  // 帮助 getstart_color.html：内置驱动 会根据打印机自动判断是否支持可变颜色打印，
  // 普通条码标签打印机（指令集直接驱动）无法选择彩色打印，此时不提供「变色设置」。
  const colorChangeEnabled = colorGranularities.length > 0 && printerSupportsColor
  // 帮助 label_object_page_general.html：位置锁定后「使用常规属性页时位置选项被禁止无法更改其数值」。
  const positionLocked = obj.locked === true
  /** 真机 round-57：条码属性「水平(W)/垂直(T)」有 3 项（左齐/居中/右齐、顶部/居中/底部），
   *  文字属性则是空且禁用；矩形等几何对象未取证，先按「跟着真机已确认的两类走」处理。 */
  const alignOptionsAvailable = obj.type !== 'text' && obj.type !== 'line'
  // 帮助 color_main.html：图片只有单色的黑白图片支持可变颜色。
  // 数据源图片运行期才确定内容（原版 中按单色位图处理）→ 沿用放行策略；
  // 嵌入/链接图片按 detectMonochrome 的真实像素判定结果决定是否允许。
  const imageColorAllowed = type !== 'image' || imageObj?.imgType === 'datasource' || imageMono === 'mono'
  const ccMode: ColorChangeConfig['mode'] = cc?.mode ?? 'fixed'
  // 需要索引表的模式（随机 / 内容索引 / 索引变量 / 颜色索引）
  const ccNeedsTable = ccMode === 'random' || ccMode === 'indexByContent' || ccMode === 'indexVar' || ccMode === 'index'
  const ccNeedsInput = ccMode === 'index' || ccMode === 'rgb'
  const ccNeedsVariable = ccMode === 'indexVar' || ccMode === 'valueVar'

  return (
    <Modal
      title={type === 'barcode'
        ? t('property.dialog.barcodeTitle')
        : t('property.dialog.title', { type: t(OBJ_LABEL[type] ? `property.object.${type}` : 'property.object.text') })}
      onClose={onClose}
      width={560}
      stableContentHeight={660}
      testId="object-props-dialog"
      footer={
        <>
          {/* 底排按真机点位顺序（左→右）`确定` / `取消` / `应用(&A)`(隐藏且 DISABLED) / `帮助`
              —— 见 parity/reference/labelshop/probe-44-two-objects-tree.txt 的四条按钮行。
              「应用」真机是**不可见**控件（行首 `[ ]`），所以这里也不渲染可见按钮（照 DIFF-71 口径）。 */}
          <button
            type="button"
            data-testid="object-props-ok"
            accessKey="o"
            data-access-suffix="(O)"
            onClick={() => {
              commitGeom()
              commit()
            }}
            style={{ padding: '7px 20px', borderRadius: 6, border: 'none', background: '#2E6E93', color: '#fff', cursor: 'pointer', fontSize: 13, fontFamily: 'inherit' }}
          >
            {t('common.ok')}
          </button>
          <button type="button" data-testid="object-props-cancel" accessKey="c" data-access-suffix="(C)" onClick={onClose} style={{ padding: '7px 18px', borderRadius: 6, border: '1px solid #D5D4CD', background: '#fff', cursor: 'pointer', fontSize: 13, fontFamily: 'inherit' }}>
            {t('common.cancel')}
          </button>
          <button type="button" data-testid="object-props-help" accessKey="h" data-access-suffix="(H)" onClick={onHelp} disabled={!onHelp} style={{ padding: '7px 18px', borderRadius: 6, border: '1px solid #D5D4CD', background: '#fff', cursor: onHelp ? 'pointer' : 'default', color: onHelp ? '#1A1B1C' : '#B0AFA9', fontSize: 13, fontFamily: 'inherit' }}>
            {t('options.help')}
          </button>
        </>
      }
    >
      {propsLocked && (
        <div data-testid="object-props-locked" style={{ marginBottom: 10, padding: '7px 10px', border: '1px solid #F0D6A8', borderRadius: 6, background: '#FFF8E6', color: '#7A5200', fontSize: 12.5, display: 'flex', justifyContent: 'space-between', gap: 8 }}>
          <span>{t(entitlement.editable ? 'entitlement.featureLocked' : 'entitlement.readOnly')}</span>
          <button type="button" onClick={() => void openMembershipPurchase()} style={{ border: 0, background: 'none', color: '#2E6E93', cursor: 'pointer', fontSize: 12.5, fontFamily: 'inherit' }}>
            {t('entitlement.upgrade')}
          </button>
        </div>
      )}
      <div style={{ display: 'flex', gap: 4, borderBottom: '1px solid #ECEBE6', marginBottom: 14, flexWrap: 'wrap' }}>
        {tabs.map((tabItem) => (
          <button key={tabItem.key} type="button" className="props-tab" data-active={tab === tabItem.key} data-testid={`object-props-tab-${tabItem.key}`} data-tab-key={tabItem.key} style={TAB(tab === tabItem.key)} onClick={() => setTab(tabItem.key)}>
            {t('property.tab.' + tabItem.key)}
          </button>
        ))}
      </div>

      {/* 数据源页：按原版布局——左子串列表 / 右子串选项 / 底部示例。 */}
      {tab === 'datasource' && (
        <div>
          {source ? (
            <BarcodeSourcePage
              source={source}
              subSources={(obj as { subSources?: import("../types").DataSource[] }).subSources}
              datasets={datasets}
              connections={connections}
              allowMultipleDatabaseConnections={allowMultipleDatabaseConnections}
              sharedNames={docSharedNames}
              keyboardLabels={docKeyboardLabels}
              lengthLimit={(obj as { lengthLimit?: import("../../../shared/domain/datasource").LengthLimit }).lengthLimit}
              substr={(obj as { substr?: import("../../../shared/domain/datasource").Substr }).substr}
              recordIndex={recordIndex}
              singleLine={type === 'text' && isSingleLineText(obj as TextObj)}
              onConfirm={() => {
                commitGeom()
                commit()
              }}
              onPatch={onPatch}
            />
          ) : (
            <div style={{ fontSize: 12.5, color: '#6B7280', padding: '8px 0' }}><LText text="该对象类型没有文本数据源。"/></div>
          )}
        </div>
      )}

      {(tab === 'font' || tab === 'text' || tab === 'shape' || tab === 'barcode' || tab === 'image') && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {tab === 'font' && barcodeObj && <BarcodeFontFields obj={barcodeObj} onPatch={(patch) => onPatch(patch as Partial<LabelObject>)} printerDriver={printerDriver} printerBrand={printerBrand} />}
          {textObj && (
            <>
              {tab === 'font' && <>
              {/* 真机「文字属性 → 字体」页：字体名称/样式/大小三列，每列是「ComboBox + 常驻列表」
                  （CBS_SIMPLE，列表直接铺在下方）；字体名称列的首行兼作字体类别（系统/TrueType/打印机字体）。
                  下方两个组框：`特殊效果`（左列复选框；右列字宽缩放、字间距＋颜色）与 `示例`。
                  文案一律经 `displayMfcCaption` 渲染（DIFF-83：屏幕不显示 `&`）。 */}
              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.4fr) minmax(0, 1fr) minmax(0, 0.78fr)', gap: 12 }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
                  <label style={{ fontSize: 12, color: '#4B5563' }}><MCaption text="字体名称(&T):"/></label>
                  <select data-testid="text-font-category" accessKey="t" data-access-suffix="(T)" value={fontCategory} onChange={(e) => changeFontCategory(e.target.value as FontCategory)} style={{ ...selStyle, width: '100%', minWidth: 0, boxSizing: 'border-box' }}>
                    <option value="system"><LText text="系统字体"/></option>
                    <option value="truetype"><LText text="TrueType 字体"/></option>
                    <option value="printer"><LText text="打印机字体"/></option>
                  </select>
                  <select
                    data-testid="object-props-font-family"
                    size={7}
                    value={fontCategory === 'printer' ? (textObj.printerFont ?? '') : textObj.fontFamily}
                    onChange={(e) => {
                      if (fontCategory !== 'printer') {
                        onPatch({ fontFamily: e.target.value, printerFont: undefined })
                        return
                      }
                      const value = e.target.value
                      const display = printerFontDisplayFamily(value, printerDriver, printerBrand)
                      // 打印机字库在电脑上没有真实字形：同步切换成目录里的模拟显示字体。
                      onPatch({ printerFont: value || undefined, ...(display ? { fontFamily: display } : {}) } as never)
                    }}
                    disabled={fontCategory === 'printer' && printerFonts.length === 0}
                    style={{ ...selStyle, width: '100%', minWidth: 0, maxWidth: '100%', height: 168, padding: '2px 4px', boxSizing: 'border-box' }}
                  >
                    {fontCategory === 'printer' && (
                      <>
                        <option value=""><LText text="自动"/></option>
                        {fontNameOptions.map((f: string) => {
                          const spec = printerFontSpec(f, printerDriver)
                          const label = printerFontLabel(f, printerDriver, printerBrand)
                            ?? (f === 'Font0' ? 'Font0（8×12 点阵）' : spec ? `${f} (${spec})` : f)
                          return (
                            <option key={f} value={f}>
                              {label}
                            </option>
                          )
                        })}
                      </>
                    )}
                    {fontCategory !== 'printer' && !fontNames.includes(textObj.fontFamily) && (
                      <option value={textObj.fontFamily}>{textObj.fontFamily}</option>
                    )}
                    {fontCategory !== 'printer' && fontNames.map((f: string) => (
                      <option key={f} value={f}>
                        {f}
                      </option>
                    ))}
                  </select>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
                  <label style={{ fontSize: 12, color: '#4B5563' }}><MCaption text="字体样式(&Y):"/></label>
                  <div style={{ ...selStyle, width: '100%', minWidth: 0, boxSizing: 'border-box', minHeight: 31, display: 'flex', alignItems: 'center', overflow: 'hidden', background: '#FAFAF8' }}>
                    <LText text={textStyleLabel}/>
                  </div>
                  <select
                    data-testid="text-font-style"
                    accessKey="y"
                    data-access-suffix="(Y)"
                    size={7}
                    value={textStyle}
                    onChange={(e) => onPatch({ bold: e.target.value === 'bold' || e.target.value === 'boldItalic', italic: e.target.value === 'italic' || e.target.value === 'boldItalic' })}
                    style={{ ...selStyle, width: '100%', minWidth: 0, maxWidth: '100%', height: 168, padding: '2px 4px', boxSizing: 'border-box' }}
                  >
                    {TEXT_STYLE_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}><LText text={option.label}/></option>
                    ))}
                  </select>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
                  <label style={{ fontSize: 12, color: '#4B5563' }}><MCaption text="大小(&P):"/></label>
                  <FontSizeInput
                    pt={textObj.fontSize / PT_TO_MM}
                    onPreview={setPreviewPt}
                    presets={fontSizePresets(language)}
                    onCommit={(pt) => onPatch({ fontSize: pt * PT_TO_MM })}
                    testId="object-props-font-size"
                    accessKey="p"
                    accessSuffix="(P)"
                    style={{ ...selStyle, width: '100%', minWidth: 0 }}
                  />
                  <select
                    data-testid="object-props-font-size-list"
                    size={7}
                    value={String(Number((textObj.fontSize / PT_TO_MM).toFixed(2)))}
                    onChange={(e) => {
                      const pt = Number(e.target.value)
                      if (Number.isFinite(pt) && pt > 0) onPatch({ fontSize: pt * PT_TO_MM })
                    }}
                    style={{ ...selStyle, width: '100%', minWidth: 0, maxWidth: '100%', height: 168, padding: '2px 4px', boxSizing: 'border-box' }}
                  >
                    {fontSizePresets(language).map((preset) => (
                      <option key={preset.label} value={preset.value}><LText text={preset.label}/></option>
                    ))}
                  </select>
                </div>
              </div>
              <fieldset data-testid="font-group-effects" style={BARCODE_GROUP_STYLE}>
                <legend style={BARCODE_LEGEND_STYLE}><MCaption text="特殊效果"/></legend>
                <div style={{ display: 'grid', gridTemplateColumns: '190px 1fr', gap: 14 }}>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <label style={CHECK_ROW_STYLE}>
                      <input type="checkbox" data-testid="text-font-strikeout" accessKey="s" data-access-suffix="(S)" checked={textObj.strikeout === true} onChange={(e) => onPatch({ strikeout: e.target.checked })} />
                      <MCaption text="删除线(&S)"/>
                    </label>
                    <label style={CHECK_ROW_STYLE}>
                      <input type="checkbox" data-testid="text-font-underline" accessKey="u" data-access-suffix="(U)" checked={textObj.underline === true} onChange={(e) => onPatch({ underline: e.target.checked })} />
                      <MCaption text="下划线(&U)"/>
                    </label>
                    <label style={CHECK_ROW_STYLE}>
                      <input type="checkbox" data-testid="text-font-reverse" accessKey="w" data-access-suffix="(W)" checked={textObj.reverse === true} onChange={(e) => onPatch({ reverse: e.target.checked })} />
                      <MCaption text="黑底白字(&W)"/>
                    </label>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 118px', gap: '8px 12px', alignItems: 'start' }}>
                    <FormField label="字体宽度方向缩放倍数(&H):">
                      <input
                        data-testid="text-font-width-scale" accessKey="h" data-access-suffix="(H)"
                        type="number" min={0.1} max={10} step={0.01}
                        value={widthScaleDraft ?? textObj.fontWidthScale ?? 1}
                        onChange={(e) => {
                          // Keep partial input such as 0. while the user types 0.85.
                          setWidthScaleDraft(e.target.value)
                          const n = e.target.valueAsNumber
                          if (Number.isFinite(n)) onPatch({ fontWidthScale: Math.max(0.1, Math.min(10, n)) })
                        }}
                        onBlur={() => setWidthScaleDraft(null)}
                        style={{ ...numStyle, width: '100%' }}
                      />
                    </FormField>
                    <FormField label="字体颜色(&C):">
                      <button
                        type="button"
                        data-testid="text-font-color"
                        disabled={!!textObj.reverse}
                        accessKey="c"
                        data-access-suffix="(C)"
                        title="字体颜色(&C)"
                        onClick={() => fontColorRef.current?.click()}
                        style={{ width: '100%', height: 31, padding: '0 6px', borderRadius: 6, border: '1px solid #D5D4CD', background: '#fff', opacity: textObj.reverse ? 0.5 : 1, cursor: textObj.reverse ? 'not-allowed' : 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontFamily: 'inherit' }}
                      >
                        <span data-testid="text-font-color-swatch" style={{ width: 20, height: 20, border: '1px solid #8A8880', background: textObj.color }} />
                        <span aria-hidden="true" style={{ fontSize: 9, color: '#4B5563' }}>▼</span>
                      </button>
                      <input ref={fontColorRef} data-testid="text-font-color-input" disabled={!!textObj.reverse} type="color" value={textObj.color} onChange={(e) => onPatch({ color: e.target.value })} style={{ width: 0, height: 0, padding: 0, border: 'none', opacity: 0, position: 'absolute' }} />
                    </FormField>
                    <FormField label="字间距(&J):">
                      <div style={UNIT_ROW_STYLE}>
                        <input data-testid="text-font-char-spacing" accessKey="j" data-access-suffix="(J)" type="number" min={0} max={100} step={0.1} value={textObj.charSpacing ?? 0} onChange={(e) => onPatch({ charSpacing: Math.max(0, Math.min(100, parseFloat(e.target.value) || 0)) })} style={{ ...numStyle, flex: 1, minWidth: 0 }} />
                        <span style={UNIT_TEXT_STYLE}><LText text="毫米"/></span>
                      </div>
                    </FormField>
                    <FormField label="背景颜色">
                      <input data-testid="text-font-background" disabled={!!textObj.reverse} type="color" value={(textObj as { backgroundColor?: string }).backgroundColor ?? '#ffffff'} onChange={(e) => onPatch({ backgroundColor: e.target.value, backgroundTransparent: false } as never)} style={{ width: '100%', height: 31, border: '1px solid #D5D4CD', borderRadius: 6, padding: 0, background: 'none', boxSizing: 'border-box' }} />
                    </FormField>
                  </div>
                </div>
              </fieldset>
              <fieldset data-testid="font-group-sample" style={{ ...BARCODE_GROUP_STYLE, minWidth: 0, boxSizing: 'border-box' }}>
                <legend style={BARCODE_LEGEND_STYLE}><MCaption text="示例"/></legend>
                <div data-testid="text-font-preview" style={{ position: 'relative', width: '100%', minWidth: 0, border: '1px solid #D8D6CF', borderRadius: 6, padding: '10px 12px', background: '#FCFCFA', maxWidth: '100%', boxSizing: 'border-box', overflow: 'hidden' }}>
                  <div data-testid="text-font-sample-label" style={{ fontSize: 12, color: '#6B7280', marginBottom: 6 }}><MCaption text="显示示例"/></div>
                  <TextFontSample
                    text={textObj} previewPt={previewPt}
                    frameMm={Number(w) > 0 ? Number(w) : textObj.w} heightMm={Number(h) > 0 ? Number(h) : textObj.h} datasets={datasets} recordIndex={recordIndex}
                    printerFont={fontCategory === 'printer' ? textObj.printerFont : undefined}
                    driver={printerDriver} brand={printerBrand}
                  />
                </div>
              </fieldset>
              {fontCategory === 'printer' && (
                fontNotice === 'driver-port' ? (
                  <div data-testid="text-font-printer-unavailable" style={{ fontSize: 12, color: '#1A1B1C', lineHeight: 1.6 }}>
                    <LText text="当前是 Windows 驱动端口，打印按屏幕所见输出，不会使用打印机内建字体；改用 TCP / COM 等指令直连端口才会生效。"/>
                  </div>
                ) : fontNotice === 'no-builtin-fonts' ? (
                  <div data-testid="text-font-printer-unavailable" style={{ fontSize: 12, color: '#1A1B1C', lineHeight: 1.6 }}>
                    <LText text="当前打印驱动（ESC-POS）没有内建字库；请改用系统 / TrueType 字体，或把打印机驱动改为 TSPL / ZPL / CPCL。"/>
                  </div>
                ) : (
                  <div data-testid="text-font-printer-note" style={{ fontSize: 12, color: '#1A1B1C', lineHeight: 1.5 }}>
                    <LText text="这是打印机字体，显示与打印略有不同，且不能输出汉字！"/>
                  </div>
                )
              )}
              </>}
              {tab === 'text' && <>
              {/* 真机「文字属性 → 文本」页（`parity/reference/labelshop/probe-r201-textprops-text-tree.txt`）
                  是**两个分组框**：`类型`（704×102，内含 `单行(&S)` / `多行(&M)` / `圆形(&C)` **三个单选按钮**）
                  与 `属性`（704×378，内含 `水平对齐(&A):` 下拉 + `行宽度(&W):` ＋ `毫米` + `字符模板(&T):` 复选＋输入框）。
                  dump 的单行态里：`行宽度(&W):` 的 Static/Edit/`毫米` 与 `字符模板` 的 Edit 都是 **DISABLED**；
                  `文字停靠(&P)` / `角度(&E)` / `行距(&L)` / `弧度(&R)` / `字符剪裁(&C)` 行首是 `[ ]`＝该状态下**不显示**
                  （**按模式出现**，不是删掉）。帮助 `label_object_page_text.html` 又明确单行「撑满」也有
                  文字停靠（两端/左/右/居中），所以单行+撑满时仍显示该下拉。 */}
              <fieldset data-testid="text-group-type" style={BARCODE_GROUP_STYLE}>
                <legend style={BARCODE_LEGEND_STYLE}><LText text="类型"/></legend>
                <div style={{ display: 'flex', alignItems: 'center', gap: 24 }}>
                  {TEXT_KIND_OPTIONS.map((o) => (
                    <label key={o.value} style={CHECK_ROW_STYLE}>
                      <input
                        type="radio"
                        name="text-kind"
                        data-testid={`text-type-${o.value}`}
                        accessKey={o.accel}
                        data-access-suffix={`(${o.accel.toUpperCase()})`}
                        checked={textKind === o.value}
                        // 单行没有折行宽度：切回单行时清掉多行遗留的 lineWidth，
                        // 否则渲染仍会按 Textbox 走，撑满的单行规则不生效。
                        onChange={() => onPatch({ textType: o.value, arc: o.value === 'circle', ...(o.value === 'circle' ? { arcExtent: (textObj as { arcExtent?: number }).arcExtent ?? DEFAULT_ARC_EXTENT_DEG } : {}), ...(o.value === 'single' ? { lineWidth: undefined } : {}) } as never)}
                      />
                      <MCaption text={o.caption}/>
                    </label>
                  ))}
                </div>
              </fieldset>
              <fieldset data-testid="text-group-props" style={BARCODE_GROUP_STYLE}>
                <legend style={BARCODE_LEGEND_STYLE}><LText text="属性"/></legend>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, alignItems: 'start' }}>
                  {/* 圆形文字沿圆周排布，没有水平对齐；属性页不提供该功能。 */}
                  {textKind !== 'circle' && (
                    <FormField label="水平对齐(&A):">
                      <select
                        data-testid="text-align"
                        accessKey="a"
                        data-access-suffix="(A)"
                        value={textAlignValue}
                        onChange={(e) => {
                          const nextAlign = e.target.value as TextAlignValue
                          // 单行「撑满」保留已有停靠（两端/左/中/右是撑满的子选项）；
                          // 多行与切换对齐时同步文本停靠。
                          const keepSingleJustifyDock = textKind === 'single' && nextAlign === 'justify'
                            && textAlignValue === 'justify' && textObj.textDock !== undefined && textObj.textDock !== 'both'
                          onPatch({ align: nextAlign, ...(keepSingleJustifyDock ? {} : { textDock: textDockForAlign(nextAlign) }) } as never)
                        }}
                        style={selStyle}
                      >
                        <option value="left"><LText text="左对齐"/></option>
                        <option value="center"><LText text="居中"/></option>
                        <option value="right"><LText text="右对齐"/></option>
                        <option value="justify"><LText text="撑满"/></option>
                      </select>
                    </FormField>
                  )}
                  <FormField label="行宽度(&W):">
                    <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <input
                        data-testid="text-line-width"
                        accessKey="w"
                        data-access-suffix="(W)"
                        type="number"
                        min={0.1}
                        step={0.1}
                        disabled={!lineWidthEditable}
                        // 「行宽度」与对象框宽度合并为同一个值（w）；旧模板的 lineWidth 仅在
                        // 不编辑宽度时作为内部折行宽度保留。
                        value={w}
                        onChange={(e) => {
                          // 编辑宽度即迁移到 w：清掉旧的 lineWidth，避免重绘仍按旧值折行。
                          // 输入中途的空值保留原样，别把正在清空的输入框立刻填回旧值。
                          setW(e.target.value)
                          if ((textObj as { lineWidth?: number }).lineWidth !== undefined) {
                            onPatch({ lineWidth: undefined } as never)
                          }
                        }}
                        style={lineWidthEditable ? numStyle : { ...numStyle, background: '#F0EFEA', color: '#B0AFA9' }}
                      />
                      <span style={{ fontSize: 12, color: lineWidthEditable ? '#4B5563' : '#B0AFA9' }}><LText text="毫米"/></span>
                    </span>
                  </FormField>

                  {/* 开关型选项整行铺开，避免和两列字段错位 */}
                  <div style={{ gridColumn: '1 / -1' }}>
                    <label style={{ ...CHECK_ROW_STYLE, opacity: textKind === 'circle' ? 0.5 : 1 }}>
                      <input
                        type="checkbox"
                        data-testid="text-vertical"
                        disabled={textKind === 'circle'}
                        checked={(textObj as { vertical?: boolean }).vertical === true}
                        onChange={(e) => onPatch({ vertical: e.target.checked || undefined } as never)}
                      />
                      <LText text="竖排（从上到下）"/>
                    </label>
                  </div>
                  <div style={{ gridColumn: '1 / -1', display: 'flex', alignItems: 'center', gap: 8 }}>
                    <label style={{ ...CHECK_ROW_STYLE, flexShrink: 0 }}>
                      <input
                        type="checkbox"
                        data-testid="text-char-template-enabled"
                        accessKey="t"
                        data-access-suffix="(T)"
                        checked={(textObj as { charTemplate?: string }).charTemplate !== undefined}
                        onChange={(e) => onPatch({ charTemplate: e.target.checked ? ((textObj as { charTemplate?: string }).charTemplate ?? '') : undefined } as never)}
                      />
                      <MCaption text="字符模板(&T):"/>
                    </label>
                    <input
                      data-testid="text-char-template"
                      disabled={(textObj as { charTemplate?: string }).charTemplate === undefined}
                      value={(textObj as { charTemplate?: string }).charTemplate ?? ''}
                      onChange={(e) => onPatch({ charTemplate: e.target.value } as never)}
                      placeholder="(01)??????????"
                      style={{ ...fullStyle, flex: 1, minWidth: 0 }}
                    />
                  </div>

                  {textKind === 'multi' && (
                    <FormField label="垂直对齐">
                      <select data-testid="text-vertical-align" value={(textObj as { verticalAlign?: string }).verticalAlign ?? 'top'} onChange={(e) => onPatch({ verticalAlign: e.target.value } as never)} style={selStyle}>
                        <option value="top"><LText text="顶部"/></option>
                        <option value="middle"><LText text="中间"/></option>
                        <option value="bottom"><LText text="底部"/></option>
                      </select>
                    </FormField>
                  )}
                  {/* 帮助 label_object_page_text.html：`文字停靠` 是「撑满」的细化选项，
                      单行撑满同样可以选两端/左侧/右侧/居中（短文本按停靠摆放，两端补字间距）。 */}
                  {(textKind === 'multi' || (textKind !== 'circle' && textObj.align === 'justify')) && (
                    <FormField label="文字停靠(&P)">
                      <select
                        data-testid="text-dock"
                        accessKey="p"
                        data-access-suffix="(P)"
                        value={textDockValue}
                        onChange={(e) => {
                          const dock = e.target.value as TextDockValue
                          // 单行撑满下停靠是其子选项，保留 align=justify；多行停靠与对齐方式双向同步。
                          onPatch(textKind === 'single'
                            ? { textDock: dock } as never
                            : { textDock: dock, align: textAlignForDock(dock) } as never)
                        }}
                        style={selStyle}
                      >
                        <option value="both"><LText text="两端"/></option>
                        <option value="left"><LText text="左侧"/></option>
                        <option value="center"><LText text="中间"/></option>
                        <option value="right"><LText text="右侧"/></option>
                      </select>
                    </FormField>
                  )}
                  {/* 竖排也是“一行一个字”，所以字符间距就是行距 —— 单行竖排同样要能调。
                      行距模式对齐真机：单倍/一倍半/两倍/自定义；只有「自定义」才出现毫米输入。 */}
                  {(textKind === 'multi' || textVertical) && (
                    <>
                      <FormField label="行距(&L):">
                        <select
                          data-testid="text-line-spacing-mode"
                          accessKey="l"
                          data-access-suffix="(L)"
                          value={lineSpacingMode}
                          onChange={(e) => {
                            const mode = e.target.value as typeof lineSpacingMode
                            const customMm = (textObj as { lineSpacingMm?: number }).lineSpacingMm
                              ?? (textVertical ? 0 : Math.round(textObj.fontSize * 0.2 * 100) / 100)
                            if (mode === 'single') onPatch({ lineSpacing: undefined, lineSpacingMm: undefined } as never)
                            else if (mode === 'oneHalf') onPatch({ lineSpacing: 1.5, lineSpacingMm: undefined } as never)
                            else if (mode === 'double') onPatch({ lineSpacing: 2, lineSpacingMm: undefined } as never)
                            else onPatch({ lineSpacingMm: customMm } as never)
                          }}
                          style={selStyle}
                        >
                          <option value="single"><LText text="单倍行距"/></option>
                          <option value="oneHalf"><LText text="一倍半行距"/></option>
                          <option value="double"><LText text="两倍行距"/></option>
                          <option value="custom"><LText text="自定义"/></option>
                        </select>
                      </FormField>
                      {lineSpacingMode === 'custom' && (
                        <FormField label="自定义行距">
                          <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            <input data-testid="text-line-spacing" type="number" min={0} step={0.1} value={(textObj as { lineSpacingMm?: number }).lineSpacingMm ?? 0} onChange={(e) => onPatch({ lineSpacingMm: Math.max(0, parseFloat(e.target.value) || 0) } as never)} style={numStyle} />
                            <span style={{ fontSize: 12, color: '#4B5563' }}><LText text="毫米"/></span>
                          </span>
                        </FormField>
                      )}
                    </>
                  )}
                  {textKind === 'circle' && (
                    <>
                      <FormField label="弧度(&R):">
                        <input data-testid="text-arc-extent" accessKey="r" data-access-suffix="(R)" type="number" min={0} max={360} value={(textObj as { arcExtent?: number }).arcExtent ?? DEFAULT_ARC_EXTENT_DEG} onChange={(e) => onPatch({ arcExtent: Math.max(0, Math.min(360, parseInt(e.target.value || '0', 10))) } as never)} style={numStyle} />
                      </FormField>
                      <FormField label="角度(&E):">
                        <input data-testid="text-arc-angle" accessKey="e" data-access-suffix="(E)" type="number" min={0} max={360} value={(textObj as { arcAngle?: number }).arcAngle ?? 0} onChange={(e) => onPatch({ arcAngle: Math.max(0, Math.min(360, parseInt(e.target.value || '0', 10))) } as never)} style={numStyle} />
                      </FormField>
                      <FormField label="半径（毫米）">
                        <input data-testid="text-arc-radius" type="number" min={0} value={(textObj as { arcRadius?: number }).arcRadius ?? 0} onChange={(e) => onPatch({ arcRadius: Math.max(0, parseFloat(e.target.value) || 0) } as never)} style={numStyle} />
                      </FormField>
                      <FormField label="回绕方向">
                        <select data-testid="text-arc-direction" value={(textObj as { arcDir?: string }).arcDir ?? 'cw'} onChange={(e) => onPatch({ arcDir: e.target.value } as never)} style={selStyle}>
                          <option value="cw"><LText text="顺时针"/></option>
                          <option value="ccw"><LText text="逆时针"/></option>
                        </select>
                      </FormField>
                      <FormField label="文字方向">
                        <select data-testid="text-arc-text-direction" value={(textObj as { arcTextDir?: string }).arcTextDir ?? 'out'} onChange={(e) => onPatch({ arcTextDir: e.target.value } as never)} style={selStyle}>
                          <option value="out"><LText text="向外"/></option>
                          <option value="in"><LText text="向内"/></option>
                        </select>
                      </FormField>
                    </>
                  )}
                </div>
              </fieldset>
              </>}
            </>
          )}
          {(rectObj || ellipseObj) && (
            <>
              <FormField label="形状">
                <select
                  data-testid="shape-kind"
                  value={shapeValue}
                  onChange={(e) => {
                    const next = e.target.value as RectShape
                    onPatch(rectObj ? { shape: next } as never : { type: 'rect', shape: next } as never)
                  }}
                  style={{ ...selStyle, width: '100%' }}
                >
                  {SHAPE_CATEGORIES.map((category) => (
                    <optgroup key={category.key} label={category.label}>
                      {category.shapes.map((shape) => (
                        <option key={shape} value={shape}>{SHAPE_LABELS[shape]}</option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </FormField>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <FormField label="填充色">
                  <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <select
                      data-testid="shape-fill-mode"
                      value={shapeObj?.fillEnabled === false ? 'none' : 'solid'}
                      onChange={(e) => onPatch({ fillEnabled: e.target.value === 'solid' } as never)}
                      style={{ ...selStyle, width: 60, flexShrink: 0 }}
                    >
                      <option value="solid"><LText text="纯色"/></option>
                      <option value="none"><LText text="无"/></option>
                    </select>
                    {shapeObj?.fillEnabled !== false && (
                      <input type="color" value={shapeObj?.fill ?? '#ffffff'} onChange={(e) => onPatch({ fill: e.target.value } as never)} style={{ width: '100%', height: 30, border: '1px solid #D5D4CD', borderRadius: 6, padding: 0, background: 'none' }} />
                    )}
                  </span>
                </FormField>
                <FormField label="线条色">
                  <input type="color" value={shapeObj?.stroke ?? '#000000'} onChange={(e) => onPatch({ stroke: e.target.value } as never)} style={{ width: '100%', height: 30, border: '1px solid #D5D4CD', borderRadius: 6, padding: 0, background: 'none' }} />
                </FormField>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: shapeValue === 'roundRect' ? '1fr 1fr' : '1fr', gap: 12 }}>
                <FormField label="线宽（mm）">
                  <input type="number" step={0.1} min={0} value={shapeObj?.strokeWidth ?? 0.3} onChange={(e) => onPatch({ strokeWidth: parseFloat(e.target.value) || 0 })} style={{ ...numStyle, width: '100%' }} />
                </FormField>
                {shapeValue === 'roundRect' && (
                  <FormField label="圆角半径（mm）">
                    <input data-testid="shape-corner-radius" type="number" min={0} max={Math.min(shapeObj?.w ?? 0, shapeObj?.h ?? 0) / 2} step={0.1} value={shapeObj?.cornerRadius ?? 0} onChange={(e) => onPatch({ cornerRadius: Math.max(0, parseFloat(e.target.value) || 0) } as never)} style={{ ...numStyle, width: '100%' }} />
                  </FormField>
                )}
              </div>
            </>
          )}
          {lineObj && (
            <>
              <FormField label="线条色">
                <input type="color" value={lineObj.stroke} onChange={(e) => onPatch({ stroke: e.target.value } as never)} style={{ width: 44, height: 30, border: 'none', padding: 0, background: 'none' }} />
              </FormField>
              <FormField label="线宽（mm）">
                <input type="number" step={0.1} min={0} value={lineObj.strokeWidth} onChange={(e) => onPatch({ strokeWidth: parseFloat(e.target.value) || 0 })} style={numStyle} />
              </FormField>
              <FormField label="长度（mm）">
                <input
                  data-testid="line-length"
                  type="number"
                  step={0.1}
                  min={0.1}
                  value={w}
                  onChange={(e) => {
                    setW(e.target.value)
                    onPatch({ w: Math.max(0.1, parseFloat(e.target.value) || lineObj.w) } as never)
                  }}
                  style={numStyle}
                />
              </FormField>
              <FormField label="线型">
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <select
                    data-testid="line-dash"
                    value={lineObj.dash ?? 'solid'}
                    onChange={(e) => {
                      const value = e.target.value as NonNullable<LineObj['dash']>
                      onPatch({ dash: value === 'solid' ? undefined : value } as never)
                    }}
                    style={{ ...selStyle, width: 'auto', flex: 1, minWidth: 0 }}
                  >
                    {LINE_DASH_PRESETS.map((option) => <option key={option.value} value={option.value}>{L(option.label)}</option>)}
                  </select>
                  <svg
                    data-testid="line-dash-preview"
                    width={120}
                    height={28}
                    viewBox="0 0 120 28"
                    aria-label={L('线型示意图')}
                    style={{ flex: '0 0 auto', border: '1px solid #D5D4CD', borderRadius: 4, background: '#fff' }}
                  >
                    <line
                      x1={6}
                      y1={14}
                      x2={114}
                      y2={14}
                      stroke={lineObj.stroke || '#000000'}
                      strokeWidth={Math.max(1.5, Math.min(4, lineObj.strokeWidth * 3))}
                      strokeDasharray={lineDashPatternMm(lineObj.dash)?.map((value) => value * 6).join(' ')}
                    />
                  </svg>
                </div>
              </FormField>
            </>
          )}
          {barcodeObj && tab === 'barcode' && (
            <>
              {/* 字段原文与加速键照抄真机「条码属性 → 条码」页（probe-45-barcode-props-p3.txt 第一段）：
                  `条码符号类型(码制)(&B):` / `X 尺寸(&X):` / `码  高(&H):`（「码」与「高」之间两个空格） */}
              {<FormField inline label="条码符号类型(码制)(&B):">
                <select
                  data-testid="barcode-symbology"
                  value={barcodeObj.symbology}
                  onChange={(e) => {
                    const next = e.target.value
                    // 切换码制 = 换一套码制专属设置：上一个码制的选项全部丢弃，恢复新码制的默认值。
                    // 只保留默认 X（10mil）和默认供人识读文字位置；GS1、字符集、校验字符、附加码、
                    // 纠错级别、符号版本、PDF417 行列/压缩、RSS 类型、ITF14 保护框等都不跨码制继承，
                    // 否则例如 PDF417 的条宽比 9X / Code128 的 GS1 会悄悄影响新码制。
                    const resetPatch = barcodeTypeReset(next)
                    const defaultBarcodeOptions = resetPatch.barcodeOptions
                    if (isSquareMatrixCode(next)) {
                      // 方形矩阵码：先把框收成正方形，再按默认 X × 新模组数收框。
                      const side = Math.min(parseFloat(w) || obj.w, parseFloat(h) || obj.h)
                      onPatch({ ...resetPatch, w: side, h: side } as never)
                      setW(String(side))
                      setH(String(side))
                      syncQrFrameToX(next, barcodeConstantText, defaultBarcodeOptions)
                    } else {
                      onPatch(resetPatch as never)
                    }
                  }}
                  style={{ ...selStyle, width: '100%', minWidth: 0 }}
                >
                  {BARCODE_TYPES.map((b) => (
                    <option
                      key={b.bcid}
                      value={b.bcid}
                      disabled={!entitlement.features.extendedBarcodeTypes && !isCommonBarcode(b.bcid)}
                    >
                      <LText text={b.label}/>
                    </option>
                  ))}
                </select>
              </FormField>}
              {barcodeHasConstantText && barcodeContentCheck && (!barcodeConstantText || !barcodeContentCheck.ok) && (
                <div data-testid="barcode-content-warning" role="status" style={{ padding: '8px 10px', border: '1px solid #F2C078', borderRadius: 5, color: '#8A4B08', background: '#FFF7E8', fontSize: 12, lineHeight: 1.5 }}>
                  {barcodeConstantText ? barcodeContentCheck.message : '条码数据不能为空。'} 请到“数据源”页调整条码内容；数据有效后画布会显示条码。
                </div>
              )}
              {tab === 'barcode' && (() => {
                const bo = (barcodeObj as { barcodeOptions?: BarcodeOptions }).barcodeOptions ?? {}
                const patchBo = (p: Partial<BarcodeOptions>) => onPatch({ barcodeOptions: { ...bo, ...p } } as never)
                return (
                  /* 真机「条码」页的三个分组框（`probe-60-barcode-props-tree.txt` 的 group box 行：
                     `尺寸` / `条码特殊选项` / `供人识读字符`），字段按真机归组。 */
                  <>
                  <fieldset data-testid="barcode-group-size" style={BARCODE_GROUP_STYLE}>
                    <legend style={BARCODE_LEGEND_STYLE}><LText text="尺寸"/></legend>
                    <div style={{
                      display: 'grid',
                      gridTemplateColumns: W2N_SYMBOLOGIES.has(barcodeObj.symbology) ? '1fr 1fr 1fr' : '1.15fr 1.1fr 1.15fr',
                      gap: 12,
                      alignItems: 'center'
                    }}>
                    {/* 真机该控件是**下拉**：61 项 = 60 个 mil 档（步长 1/600 英寸，`1.67 mil`…`100.00 mil`）
                        + 末尾 `固定宽度`，默认第 6 项 `10.00 mil`（`probe-sym-pdf417-values.txt` /
                        `probe-sym-pdf417-combos.txt` combo[2]）。复刻版原先是自由数字框 → 按真机改成下拉。 */}
                    <FormField inline label="X 尺寸(&X):">
                      <select
                        data-testid="barcode-x-size"
                        value={xSizeMilOptionLabel(bo.xSizeMil ?? (bo.xSizeMm ? bo.xSizeMm / 0.0254 : undefined), bo.xSizeFixed === true, printerDpi)}
                        onChange={(e) => {
                          const mil = xSizeMilFromOptionLabel(e.target.value)
                          const nextOptions: Partial<BarcodeOptions> = mil === undefined
                            // `固定宽度`：清掉 mil/mm，改为「不指定窄条宽度」（由对象宽度决定）
                            ? { xSizeFixed: true, xSizeMil: undefined, xSizeMm: undefined }
                            : { xSizeFixed: false, xSizeMil: mil, xSizeMm: mil * 0.0254 }
                          if (mil === undefined) {
                            patchBo(nextOptions)
                          } else {
                            // 选具体 X 尺寸时解除横向拉伸，否则显示宽度仍被对象框锁死，X 改了也看不出来。
                            // 一维码改 X 尺寸：人读文字字号跟着等比放大/缩小，字组始终撑满保护条脚之间的区间；
                            // 对象框高度补上文字块差值，码高（柱体高度）保持不变。
                            const currentXMm = bo.xSizeFixed === true
                              ? 0
                              : bo.xSizeMm && bo.xSizeMm > 0
                                ? bo.xSizeMm
                                : bo.xSizeMil && bo.xSizeMil > 0 ? bo.xSizeMil * 0.0254 : 0.254
                            const hri = currentXMm > 0 && isEanUpcStandardHumanText(barcodeObj.symbology, bo)
                              ? scaleBarcodeHri(barcodeObj, mil * 0.0254 / currentXMm, 1)
                              : null
                            if (hri) setH(String(hri.h))
                            onPatch({
                              barcodeStretch: false,
                              barcodeOptions: { ...bo, ...nextOptions },
                              ...(hri ? { fontSize: hri.fontSize, fontWidthScale: hri.fontWidthScale, h: hri.h } : {})
                            } as never)
                          }
                          // 缩减量上限随最细条（X 尺寸）变化：已开启缩减时同步到新上限。
                          if (mil !== undefined && barcodeReductionMm > 0 && !dmRectangular) {
                            const ladder = dm
                              ? dmReductionLadder(Math.round(mil * printerDpi / 1000), printerDpi)
                              : barcodeReductionLadder(mil, printerDpi)
                            const maxMil = ladder[ladder.length - 1] ?? 0
                            if (barcodeReductionMm / 0.0254 > maxMil) {
                              onPatch({ reductionMm: maxMil > 0 ? round2(maxMil * 0.0254) : 0 } as never)
                            }
                          }
                          // 方形矩阵码的框 = X 尺寸 × 模组数：改 X 时同步收框（固定宽度由框决定，不动框）。
                          if (isSquareMatrixCode(barcodeObj.symbology, bo) && mil !== undefined) {
                            syncQrFrameToX(barcodeObj.symbology, barcodeConstantText, { ...bo, ...nextOptions })
                          }
                          // 一维码改 X 尺寸时对象框宽同步收成实际码区宽，选框/标尺与条码一致。
                          if (mil !== undefined && !isTwoDimensional(barcodeObj.symbology)) {
                            syncLinearFrameToX(barcodeObj.symbology, barcodeConstantText, { ...bo, ...nextOptions })
                          }
                        }}
                        style={{ ...selStyle, width: '100%', minWidth: 0 }}
                      >
                        {xSizeMilOptionLabels(printerDpi).map((label) => <option key={label} value={label}><LText text={label}/></option>)}
                        <option value={X_SIZE_FIXED_LABEL}><LText text={X_SIZE_FIXED_LABEL}/></option>
                      </select>
                    </FormField>
                    {W2N_SYMBOLOGIES.has(barcodeObj.symbology) && (
                      <FormField inline label="条宽比(&W):">
                        <select
                          data-testid="barcode-w2n"
                          value={bo.w2n ?? (barcodeObj.symbology === 'pdf417' ? 3 : 2)}
                          onChange={(e) => {
                            const next = parseFloat(e.target.value)
                            if (barcodeObj.symbology === 'pdf417' && Number.isFinite(next) && next > 0) {
                              const prev = bo.w2n ?? 3
                              if (prev > 0 && Math.abs(next - prev) > 1e-9) {
                                // PDF417 条宽比同时放大横向条宽和纵向层高：对象框按比例跟随。
                                const factor = next / prev
                                const nextW = round2((parseFloat(w) || obj.w) * factor)
                                const nextH = round2((parseFloat(h) || obj.h) * factor)
                                setW(String(nextW))
                                setH(String(nextH))
                                onPatch({ w: nextW, h: nextH } as never)
                              }
                            }
                            patchBo({ w2n: next })
                          }}
                          style={{ ...selStyle, width: '100%', minWidth: 0 }}
                        >
                          {barcodeObj.symbology === 'pdf417'
                            // 真机 PDF 417 的「条宽比(&W)」是 9 档 1 X…9 X（默认 3 X）
                            ? [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => <option key={n} value={n}>{n} X</option>)
                            // 其余有该项的码制（Code 39/CodaBar/25 码族/China Post/Pharmacode/ITF 14）真机是 7 档 2.00…3.00（默认 3.00）
                            : [2, 2.17, 2.33, 2.5, 2.67, 2.83, 3].map((n) => <option key={n} value={n}>{n.toFixed(2)}</option>)}
                        </select>
                      </FormField>
                    )}
                    {barcodeObj.symbology === 'pdf417' && (
                      <FormField inline label="字符编码:">
                        <select
                          data-testid="pdf417-encoding"
                          value={bo.encoding ?? 'ansi'}
                          onChange={(e) => patchBo({ encoding: e.target.value as BarcodeOptions['encoding'] })}
                          style={{ ...selStyle, width: '100%', minWidth: 0 }}
                        >
                          <option value="utf8">UTF-8</option>
                          <option value="ansi">ANSI</option>
                        </select>
                      </FormField>
                    )}
                    {/* 真机该控件的标签原文是「码  高(&H):」（两个空格），单位「毫米」是框后的独立静态文字 */}
                    {barcodeObj.symbology !== 'pdf417' && (
                    <FormField inline label={'码  高(&H):'}>
                      <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        {/* 码高与「常规」页的「高度（毫米）」是**同一个值**（真机两页都能改条码高度），
                            故这里走同一个几何草稿（`useObjectGeometryDraft` 的 h/setH）：
                            否则本页直接 onPatch、而底排「确定」会用草稿里的旧高度覆盖它 —— 用户的改动会被吞掉。 */}
                        <input
                          data-testid="barcode-height"
                          type="number"
                          min={1}
                          step={0.1}
                          value={h}
                          onChange={(e) => {
                            setH(e.target.value)
                            if (isSquareMatrixCode(barcodeObj.symbology, barcodeObj.barcodeOptions)) {
                              setW(e.target.value)
                              syncQrXToFrame(parseFloat(e.target.value) || 0)
                            }
                          }}
                          style={{ ...numStyle, width: 56 }}
                        />
                        <span style={{ ...UNIT_TEXT_STYLE, fontSize: 11, whiteSpace: 'nowrap' }}><LText text="毫米"/></span>
                      </span>
                    </FormField>
                    )}
                    {/* 真机条码页的「缩减量」：下拉按最细条宽给 0/5/10… mil 档（.lsdx 的 reduction 属性）。
                        不按介质隐藏：卷筒与平张都保留该设置入口。
                        真机原文 `缩减量(&M):`（`probe-60-barcode-props-tree.txt` (1316,611) 是 ComboBox）。 */}
                    <FormField inline label="缩减量(&M):">
                        <select
                          data-testid="barcode-reduction"
                          value={barcodeReductionOption}
                          onChange={(e) => patchBarcodeReduction(e.target.value)}
                          style={{ ...selStyle, width: '100%', minWidth: 0 }}
                        >
                          {barcodeReductionLadderValues.map((mil) => (
                            <option key={mil} value={String(mil)}>
                              {mil.toFixed(2)} mil{dm && (!dmFrameDriven || frameDots) ? `（${dmReductionDots(mil, dmDots, printerDpi)} 点）` : ''}
                            </option>
                          ))}
                        </select>
                      </FormField>
                    </div>
                  </fieldset>
                  </>
                )
              })()}
              {/* —— 各码制特殊选项（对标原版条码对象的属性"特殊选项"页） —— */}
              {/* —— 各码制特殊选项：真机把它们放在「条码」页内的「条码特殊选项」分组里（无独立页签）—— */}
              {(() => {
                const bo = (barcodeObj as { barcodeOptions?: BarcodeOptions }).barcodeOptions ?? {}
                const patchBo = (p: Partial<BarcodeOptions>) => onPatch({ barcodeOptions: { ...bo, ...p } } as never)
                /**
                 * 版本 / 纠错级别 / 字符编码 / GS1 都会改变模组数。方形矩阵码
                 * （QR / 微型 QR / 汉信码 / Data Matrix 方形版本）必须同步把对象框
                 * 收成「新模组数 × X」，否则选了版本后码区变了、选择框还是旧大小。
                 */
                const patchMatrixOption = (p: Partial<BarcodeOptions>) => {
                  const nextOptions = { ...bo, ...p }
                  patchBo(p)
                  if (isSquareMatrixCode(barcodeObj.symbology, nextOptions)) {
                    syncQrFrameToX(barcodeObj.symbology, barcodeConstantText, nextOptions)
                  }
                }
                const rows: React.ReactNode[] = []
                if (barcodeObj.symbology === 'code128') {
                  // 真机 Code 128 页把 GS1 复选框和字符集下拉放在同一行（一左一右）。
                  rows.push(
                    <div key="gs1charset" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, alignItems: 'center' }}>
                      <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, color: '#1A1B1C' }}>
                        <input type="checkbox" checked={!!bo.gs1} onChange={(e) => patchBo({ gs1: e.target.checked })} style={{ width: 14, height: 14 }} />
                        {/* 真机原文 `GS1/EAN 128(&U)`（`probe-60-barcode-props-tree.txt` (961,704)，是复选框）；
                            屏幕显示按 MFC 语义去掉加速键标记 `&`（DIFF-83）。 */}
                        <MCaption text="GS1/EAN 128(&U)"/>
                      </label>
                      <FormField inline label="字符集(&C):">
                        <select value={bo.charset ?? 'auto'} onChange={(e) => patchBo({ charset: e.target.value as BarcodeOptions['charset'] })} style={{ ...selStyle, width: '100%', minWidth: 0 }}>
                          <option value="auto"><LText text="自动"/></option>
                          <option value="a"><LText text="字符集 A"/></option>
                          <option value="b"><LText text="字符集 B"/></option>
                          <option value="c"><LText text="字符集 C（双密度数字）"/></option>
                          <option value="manual"><LText text="手动（^A ^B ^C ^1 控制符）"/></option>
                        </select>
                      </FormField>
                    </div>
                  )
                } else if (barcodeObj.symbology === 'qrcode' || barcodeObj.symbology === 'datamatrix') {
                  rows.push(
                    <label key="gs1" style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, color: '#1A1B1C' }}>
                      <input
                        type="checkbox"
                        data-testid="barcode-gs1"
                        checked={!!bo.gs1}
                        onChange={(e) => patchMatrixOption({ gs1: e.target.checked })}
                        style={{ width: 14, height: 14 }}
                      />
                      <MCaption text="GS1 模式(&U)"/>
                    </label>
                  )
                }
                if (barcodeObj.symbology === 'qrcode') {
                  rows.push(
                    <div key="qr" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                      {/* 真机 QR Code 页原文 `纠错级别(&E):`，4 项纯字母 `L`/`M`/`Q`/`H`、默认 `M`
                          （`probe-sym-qrcode-values.txt`：`value='M  (选中 1 / 共 4 项)'`；
                          `probe-sym-qrcode-combos.txt` combo[3] 逐项 `L / M / Q / H`）。
                          复刻版原先写作 `纠错级别`（缺加速键）且选项带自造的「（约7%）」后缀 → 按真机原文改。 */}
                      <FormField label="纠错级别(&E):">
                        <select data-testid="qr-eclevel" value={bo.eclevel ?? 'M'} onChange={(e) => patchMatrixOption({ eclevel: e.target.value })} style={selStyle}>
                          <option value="L">L</option>
                          <option value="M">M</option>
                          <option value="Q">Q</option>
                          <option value="H">H</option>
                        </select>
                      </FormField>
                      {/* 真机原文 `字符编码:`（无加速键、带冒号），2 项且**顺序为 `UTF-8` / `ANSI`**、默认 `ANSI`
                          （`probe-sym-qrcode-combos.txt` combo[4]：`count=2 sel=1 cur='ANSI'`，逐项 UTF-8 / ANSI）。
                          复刻版原先写作 `字符编码`（缺冒号）且项序为 ANSI / UTF-8 → 按真机改。 */}
                      <FormField label="字符编码:">
                        <select data-testid="qr-encoding" value={bo.encoding ?? 'ansi'} onChange={(e) => patchMatrixOption({ encoding: e.target.value as BarcodeOptions['encoding'] })} style={selStyle}>
                          <option value="utf8">UTF-8</option>
                          <option value="ansi">ANSI</option>
                        </select>
                      </FormField>
                    </div>
                  )
                  // 真机 `图标区域：` 是**下拉**（31 项 `无` + `1`…`30`，默认 `无`）：`probe-sym-qrcode-combos.txt`
                  // combo[5]（xy=(1440,752)，`count=31 sel=0 cur='无'`）。复刻版原先是一个**复选框**
                  // （`图标区域（中央留白，供插入 Logo 图标）`）→ 形态与真机不符，按真机改成下拉。
                  rows.push(
                    <FormField key="qrIcon" label="图标区域：">
                      <select
                        data-testid="qr-icon-area"
                        value={String(bo.qrIconAreaSize ?? 0)}
                        onChange={(e) => patchBo({ qrIconAreaSize: Math.max(0, Math.min(30, parseInt(e.target.value, 10) || 0)) })}
                        style={selStyle}
                      >
                        <option value="0"><LText text="无"/></option>
                        {Array.from({ length: 30 }, (_, index) => index + 1).map((v) => (
                          <option key={v} value={String(v)}>{v}</option>
                        ))}
                      </select>
                    </FormField>
                  )
                  // 中心图标：上传后二值化成单色黑、白底透明，随模板内嵌（大小按码宽百分比）。
                  rows.push(
                    <FormField key="qrIconFile" label="图标：">
                      <QrIconFields bo={bo} patchBo={patchBo} prefix="qr" />
                    </FormField>
                  )
                  // 真机 QR Code 页有「符号版本:」下拉 41 项（自动 + 1 (21x21) … 40 (177x177)）
                  rows.push(
                    <FormField key="qrVer" label="符号版本:">
                      <select data-testid="qr-version" value={bo.qrVersion ?? 'auto'} onChange={(e) => patchMatrixOption({ qrVersion: e.target.value })} style={selStyle}>
                        <option value="auto"><LText text="自动"/></option>
                        {Array.from({ length: 40 }, (_, index) => index + 1).map((v) => (
                          <option key={v} value={String(v)}>{`${v} (${21 + (v - 1) * 4}x${21 + (v - 1) * 4})`}</option>
                        ))}
                      </select>
                    </FormField>
                  )
                }
                if (barcodeObj.symbology === 'pdf417') {
                  rows.push(
                    <label key="trunc" style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, color: '#1A1B1C' }}>
                      <input data-testid="pdf417-truncated" type="checkbox" checked={!!bo.truncated} onChange={(e) => patchBo({ truncated: e.target.checked })} style={{ width: 14, height: 14 }} />
                      截短型 PDF417（节省空间）
                    </label>
                  )
                  rows.push(
                    <div key="pdfSize" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                      {/* 真机 PDF 417 的 `层数(&R):` = 89 项下拉（`自动` + 3…90）、`列数(&C):` = 31 项下拉
                          （`自动` + 1…30），两者默认都是 `自动`（`probe-sym-pdf417-combos.txt` combo[5]/[6]）。
                          复刻版此前是数字框、且 `层数` 绑的是自造的「层高 = X 尺寸倍数」语义 → 按真机改正，
                          并把值接上 bwip-js 的 `rows` / `columns`（`自动` = 不指定）。 */}
                      <FormField label="层数(&R):">
                        <DownwardSelect
                          testId="pdf417-rows"
                          ariaLabel={localizePropertyLabel('层数(&R):', language)}
                          value={bo.pdf417Rows !== undefined ? String(bo.pdf417Rows) : BARCODE_AUTO_LABEL}
                          options={PDF417_ROW_OPTIONS}
                          onChange={(next) => patchBo({ pdf417Rows: next === BARCODE_AUTO_LABEL ? undefined : parseInt(next, 10) })}
                          style={selStyle}
                        />
                      </FormField>
                      <FormField label="列数(&C):">
                        <DownwardSelect
                          testId="pdf417-columns"
                          ariaLabel={localizePropertyLabel('列数(&C):', language)}
                          value={bo.pdf417Columns !== undefined ? String(bo.pdf417Columns) : BARCODE_AUTO_LABEL}
                          options={PDF417_COLUMN_OPTIONS}
                          onChange={(next) => patchBo({ pdf417Columns: next === BARCODE_AUTO_LABEL ? undefined : parseInt(next, 10) })}
                          style={selStyle}
                        />
                      </FormField>
                    </div>
                  )
                  // 真机 PDF 417 页原文 `纠错级别(&E):`，**10 项** `自动` + `0`…`8`、默认 `自动`
                  // （`probe-sym-pdf417-values.txt`：`value='自动  (选中 0 / 共 10 项)'`；
                  // `probe-sym-pdf417-combos.txt` combo[4] 逐项 `自动 / 0 / 1 … 8`）。
                  // 复刻版原先是自造的 5 档 0/2/4/6/8（默认 2）→ 按真机改成 10 项、默认「自动」。
                  rows.push(
                    <FormField key="pdfEcl" label="纠错级别(&E):">
                      <select data-testid="pdf417-eclevel" value={bo.eclevel ?? 'auto'} onChange={(e) => patchBo({ eclevel: e.target.value })} style={selStyle}>
                        <option value="auto"><LText text="自动"/></option>
                        {Array.from({ length: 9 }, (_, index) => index).map((v) => (
                          <option key={v} value={String(v)}>{v}</option>
                        ))}
                      </select>
                    </FormField>
                  )
                  // 复刻版调试项：强制 PDF417 数据压缩模式，便于和 LabelShop 的输出逐位对比。
                  rows.push(
                    <FormField key="pdfCompaction" label="压缩模式（调试）:">
                      <select
                        data-testid="pdf417-compaction"
                        value={bo.pdf417Compaction ?? 'auto'}
                        onChange={(e) => patchBo({ pdf417Compaction: e.target.value as BarcodeOptions['pdf417Compaction'] })}
                        style={selStyle}
                      >
                        <option value="auto"><LText text="自动（编码器选择）"/></option>
                        <option value="text"><LText text="文本 Text"/></option>
                        <option value="byte"><LText text="字节 Byte"/></option>
                        <option value="numeric"><LText text="数字 Numeric"/></option>
                      </select>
                    </FormField>
                  )
                }
                if (barcodeObj.symbology === 'datamatrix') {
                  // 真机 Data Matrix 页原文 `字符编码:`，2 项**顺序 `UTF-8` / `ANSI`**、默认 `ANSI`
                  // （`probe-sym-datamatrix-combos.txt` combo[4]：`count=2 sel=1 cur='ANSI'`）。
                  rows.push(
                    <FormField key="dmEnc" label="字符编码:">
                      <select data-testid="dm-encoding" value={bo.encoding ?? 'ansi'} onChange={(e) => patchMatrixOption({ encoding: e.target.value as BarcodeOptions['encoding'] })} style={selStyle}>
                        <option value="utf8">UTF-8</option>
                        <option value="ansi">ANSI</option>
                      </select>
                    </FormField>
                  )
                  // Data Matrix 规范里 ECC200 是唯一的纠错级别（原版下拉也只有一个 ECC 200 项），
                  // 纠错容量由「符号版本」决定。
                  rows.push(
                    <label key="dmInverse" style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, color: '#1A1B1C' }}>
                      <input data-testid="datamatrix-inverse" type="checkbox" checked={bo.inverse === true} onChange={(e) => patchBo({ inverse: e.target.checked })} style={{ width: 14, height: 14 }} />
                      <LText text="反白（白码黑底）"/>
                    </label>
                  )
                  rows.push(
                    <FormField key="dmEcc" label="纠错级别">
                      <select data-testid="datamatrix-eclevel" value="ECC200" style={selStyle}><option value="ECC200">ECC 200</option></select>
                    </FormField>
                  )
                  // 真机 Data Matrix 页「符号版本」下拉 31 项：自动 + 1 (10x10) … 30 (16x48)，顺序照抄 probe。
                  rows.push(
                    <FormField key="dmVer" label="符号版本:">
                      <select data-testid="dm-version" value={bo.dmVersion ?? 'auto'} onChange={(e) => patchMatrixOption({ dmVersion: e.target.value })} style={selStyle}>
                        <option value="auto"><LText text="自动"/></option>
                        {DM_VERSION_OPTIONS.map((option) => (
                          <option key={option.value} value={option.value}>{option.label}</option>
                        ))}
                      </select>
                    </FormField>
                  )
                }
                if (barcodeObj.symbology === 'microqrcode') {
                  // 真机 Micro QR 页：纠错级别 3 项（L/M/Q，默认 M）、字符编码 2 项、符号版本 5 项（自动 + M1..M4）
                  rows.push(
                    <div key="mx" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                      {/* 真机 Micro QR 页原文 `纠错级别(&E):`，3 项 `L`/`M`/`Q`、默认 `M`
                          （`probe-sym-microqr-combos.txt` combo[3]：`count=3 sel=1 cur='M'`）。 */}
                      <FormField label="纠错级别(&E):">
                        <select data-testid="microqr-eclevel" value={bo.eclevel ?? 'M'} onChange={(e) => patchMatrixOption({ eclevel: e.target.value })} style={selStyle}>
                          <option value="L">L</option>
                          <option value="M">M</option>
                          <option value="Q">Q</option>
                        </select>
                      </FormField>
                      {/* 真机原文 `字符编码:`，2 项顺序 `UTF-8` / `ANSI`、默认 `ANSI`
                          （`probe-sym-microqr-combos.txt` combo[4]：`count=2 sel=1 cur='ANSI'`）。 */}
                      <FormField label="字符编码:">
                        <select data-testid="microqr-encoding" value={bo.encoding ?? 'ansi'} onChange={(e) => patchMatrixOption({ encoding: e.target.value as BarcodeOptions['encoding'] })} style={selStyle}>
                          <option value="utf8">UTF-8</option>
                          <option value="ansi">ANSI</option>
                        </select>
                      </FormField>
                      <FormField label="符号版本:">
                        <select data-testid="microqr-version" value={bo.microQrVersion ?? 'auto'} onChange={(e) => patchMatrixOption({ microQrVersion: e.target.value })} style={selStyle}>
                          <option value="auto"><LText text="自动"/></option>
                          <option value="M1">M1 (11x11)</option>
                          <option value="M2">M2 (13x13)</option>
                          <option value="M3">M3 (15x15)</option>
                          <option value="M4">M4 (17x17)</option>
                        </select>
                      </FormField>
                    </div>
                  )
                  // 微型二维码同样支持中心图标（没有「图标区域」下拉，白块按图标大小自动留）。
                  rows.push(
                    <FormField key="microqrIcon" label="图标：">
                      <QrIconFields bo={bo} patchBo={patchBo} prefix="microqr" />
                    </FormField>
                  )
                }
                if (barcodeObj.symbology === 'hanxin') {
                  // 帮助 label_object_page_barcode_hx.html：纠错级别 / 字符编码（ANSI 或 UTF-8）/ 版本。
                  rows.push(
                    <div key="hx" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                      {/* 真机汉信码页原文 `纠错级别(&E):`，**4 项** `1`/`2`/`3`/`4`、默认 `1`
                          （`probe-sym-hanxin-values.txt`：`value='1  (选中 0 / 共 4 项)'`；
                          `probe-sym-hanxin-combos.txt` combo[2] 逐项 `1 / 2 / 3 / 4`）。
                          复刻版原先是自造的 `L1…L4`（默认 L2），且 `L1` 这类值送进 bwip-js 不合规 → 一并修正。 */}
                      <FormField label="纠错级别(&E):">
                        <select data-testid="hanxin-eclevel" value={bo.eclevel ?? '1'} onChange={(e) => patchMatrixOption({ eclevel: e.target.value })} style={selStyle}>
                          <option value="1">1</option>
                          <option value="2">2</option>
                          <option value="3">3</option>
                          <option value="4">4</option>
                        </select>
                      </FormField>
                      {/* 真机原文 `字符编码:`，2 项顺序 `UTF-8` / `ANSI`、默认 `ANSI`。 */}
                      <FormField label="字符编码:">
                        <select data-testid="hanxin-encoding" value={bo.encoding ?? 'ansi'} onChange={(e) => patchMatrixOption({ encoding: e.target.value as BarcodeOptions['encoding'] })} style={selStyle}>
                          <option value="utf8">UTF-8</option>
                          <option value="ansi">ANSI</option>
                        </select>
                      </FormField>
                      {/* 真机原文 `版本(&V):`，85 项 `自动` + `1`…`84`，**项文本就是纯数字**
                          （`probe-sym-hanxin-combos.txt` combo[3]：`count=85 sel=0 cur='自动'`，逐项 自动 / 1 / 2 …）。
                          复刻版原先写作 `版本 1`… → 按真机改成纯数字。 */}
                      <FormField label="版本(&V):">
                        <select data-testid="hanxin-version" value={bo.hanxinVersion ?? 'auto'} onChange={(e) => patchMatrixOption({ hanxinVersion: e.target.value })} style={selStyle}>
                          <option value="auto"><LText text="自动"/></option>
                          {Array.from({ length: 84 }, (_, index) => index + 1).map((v) => (
                            <option key={v} value={`v${v}`}>{v}</option>
                          ))}
                        </select>
                      </FormField>
                      <HanxinOptions options={bo} change={patchMatrixOption} sample={barcodeConstantText} width={barcodeObj.w} dpi={printerDpi} />
                    </div>
                  )
                }
                if (barcodeObj.symbology === 'pharmacode') {
                  rows.push(
                    <label key="ph-two" style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, color: '#1A1B1C' }}>
                      <input data-testid="barcode-pharmacode-two-track" type="checkbox" checked={bo.pharmacodeTwoTrack === true} onChange={(e) => patchBo({ pharmacodeTwoTrack: e.target.checked })} style={{ width: 14, height: 14 }} />
                      <LText text="双轨（Two-track）"/>
                    </label>
                  )
                }
                if (barcodeObj.symbology === 'code39') {
                  rows.push(
                    <label key="39s" style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, color: '#1A1B1C' }}>
                      <input type="checkbox" checked={bo.code39Stars !== false} onChange={(e) => patchBo({ code39Stars: e.target.checked })} style={{ width: 14, height: 14 }} />
                      显示启始符/终止符（*）
                    </label>
                  )
                  rows.push(
                    <FormField key="39c" label="校验字符">
                      <select value={bo.code39Check ?? 'none'} onChange={(e) => patchBo({ code39Check: e.target.value as BarcodeOptions['code39Check'] })} style={selStyle}>
                        <option value="none"><LText text="无"/></option>
                        <option value="mod10"><LText text="模10校验"/></option>
                        <option value="mod43"><LText text="模43校验"/></option>
                        <option value="library"><LText text="图书馆用校验码"/></option>
                      </select>
                    </FormField>
                  )
                }
                if (usesTwentyFiveOptions(barcodeObj.symbology)) {
                  // 帮助 label_object_page_barcode.html：25 码的特殊选项（提示：包括 Code25、
                  // ITF25、Matrix25 和中国邮政码）——四个码制共用同一组校验字符设置。
                  rows.push(
                    <label key="itf25" style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, color: '#1A1B1C' }}>
                      <input data-testid="barcode-25-check" type="checkbox" checked={!!bo.itf25Check} onChange={(e) => patchBo({ itf25Check: e.target.checked })} style={{ width: 14, height: 14 }} />
                      校验字符（模10）
                    </label>
                  )
                }
                if (barcodeObj.symbology === 'codabar') {
                  rows.push(
                    <label key="cob-show" style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, color: '#1A1B1C' }}>
                      <input data-testid="barcode-codabar-show-start-stop" type="checkbox" checked={bo.codabarShowStartStop !== false} onChange={(e) => patchBo({ codabarShowStartStop: e.target.checked })} style={{ width: 14, height: 14 }} />
                      <LText text="显示起始符/终止符"/>
                    </label>
                  )
                  rows.push(
                    <FormField key="cob" label="校验字符">
                      <select value={bo.codabarCheck ?? 'none'} onChange={(e) => patchBo({ codabarCheck: e.target.value as BarcodeOptions['codabarCheck'] })} style={selStyle}>
                        <option value="none"><LText text="无"/></option>
                        <option value="mod10"><LText text="模10校验"/></option>
                        <option value="library"><LText text="图书馆用校验码"/></option>
                      </select>
                    </FormField>
                  )
                  rows.push(
                    <div key="cobs" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                      <FormField label="起始符">
                        <select value={bo.codabarStart ?? 'a'} onChange={(e) => patchBo({ codabarStart: e.target.value as BarcodeOptions['codabarStart'] })} style={selStyle}>
                          <option value="a">A</option>
                          <option value="b">B</option>
                          <option value="c">C</option>
                          <option value="d">D</option>
                        </select>
                      </FormField>
                      <FormField label="终止符">
                        <select value={bo.codabarStop ?? 'a'} onChange={(e) => patchBo({ codabarStop: e.target.value as BarcodeOptions['codabarStop'] })} style={selStyle}>
                          <option value="a">A</option>
                          <option value="b">B</option>
                          <option value="c">C</option>
                          <option value="d">D</option>
                        </select>
                      </FormField>
                    </div>
                  )
                }
                if (barcodeObj.symbology === 'databaromni') {
                  const rssType = bo.rssType ?? 'omni'
                  // 分隔符只对层排类有意义；其它类型不显示/不设置。
                  const rssStacked = rssType === 'stacked' || rssType === 'stackedomni' || rssType === 'expandedstacked'
                  rows.push(
                    <label key="rss1" style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, color: '#1A1B1C' }}>
                      <input type="checkbox" accessKey="d" data-access-suffix="(D)" checked={bo.rssGs1 !== false} onChange={(e) => patchBo({ rssGs1: e.target.checked })} style={{ width: 14, height: 14 }} />
                      <MCaption text="保持GS1规格(&D):"/>
                    </label>
                  )
                  rows.push(
                    <div key="rsstype" style={{ display: 'grid', gridTemplateColumns: rssStacked ? '1fr 1fr' : '1fr', gap: 12 }}>
                      <FormField label="类型(&E):">
                        <select data-testid="rss-type" value={rssType} onChange={(e) => patchBo({ rssType: e.target.value as BarcodeOptions['rssType'] })} style={selStyle}>
                          <option value="omni"><LText text="全向式"/></option>
                          <option value="truncated"><LText text="截短式"/></option>
                          <option value="stacked"><LText text="层排式"/></option>
                          <option value="stackedomni"><LText text="全向层排式"/></option>
                          <option value="limited"><LText text="限定式"/></option>
                          <option value="expanded"><LText text="扩展式"/></option>
                          <option value="expandedstacked"><LText text="层排扩展式"/></option>
                        </select>
                      </FormField>
                      {rssStacked && (
                        <FormField label="分隔符(&S):">
                          <select
                            data-testid="rss-separator"
                            value={bo.rssSep ?? 10}
                            onChange={(e) => patchBo({ rssSep: parseInt(e.target.value, 10) })}
                            style={selStyle}
                          >
                            {Array.from({ length: 10 }, (_, index) => index + 1).map((n) => (
                              <option key={n} value={n}>{n}X</option>
                            ))}
                          </select>
                        </FormField>
                      )}
                    </div>
                  )
                }
                if (['ean13', 'ean8', 'upca', 'upce'].includes(barcodeObj.symbology)) {
                  rows.push(
                    <FormField key="ean" label="附加条码">
                      <select value={bo.eanAddon ?? 'none'} onChange={(e) => patchBo({ eanAddon: e.target.value as BarcodeOptions['eanAddon'] })} style={selStyle}>
                        <option value="none"><LText text="无"/></option>
                        <option value="2"><LText text="2 位附加码"/></option>
                        <option value="5"><LText text="5 位附加码"/></option>
                      </select>
                    </FormField>
                  )
                }
                if (barcodeObj.symbology === 'itf14') {
                  // 真机 ITF 14 页：检验字符 + 「保护框(&R)」3 项下拉（无/方框/保护条）+
                  // 「粗细(&N)」「空白区(&S)」各 15 档 X 比值（1X…15X，默认 5X/10X）。
                  const bearerMode = itf14BearerModeOf(bo)
                  const ratioOptions = () =>
                    Array.from({ length: 15 }, (_, index) => index + 1).map((n) => (
                      <option key={n} value={n}>{`${n}X`}</option>
                    ))
                  rows.push(
                    <div key="itf" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, color: '#1A1B1C' }}>
                        <input type="checkbox" checked={bo.itf14Check !== false} onChange={(e) => patchBo({ itf14Check: e.target.checked })} style={{ width: 14, height: 14 }} />
                        检验字符（建议总是选中）
                      </label>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }}>
                        <FormField label="保护框">
                          <select
                            data-testid="itf14-bearer"
                            value={bearerMode}
                            onChange={(e) => patchBo({ itf14BearerMode: e.target.value as BarcodeOptions['itf14BearerMode'], itf14Bearer: e.target.value !== 'none' })}
                            style={selStyle}
                          >
                            <option value="none"><LText text="无"/></option>
                            <option value="box"><LText text="方框"/></option>
                            <option value="bar"><LText text="保护条"/></option>
                          </select>
                        </FormField>
                        <FormField label="粗细">
                          <select data-testid="itf14-bearer-ratio" value={bo.itf14BearerRatio ?? 5} onChange={(e) => patchBo({ itf14BearerRatio: parseInt(e.target.value, 10) })} style={selStyle}>
                            {ratioOptions()}
                          </select>
                        </FormField>
                        <FormField label="空白区">
                          <select data-testid="itf14-quiet-ratio" value={bo.itf14QuietRatio ?? 10} onChange={(e) => patchBo({ itf14QuietRatio: parseInt(e.target.value, 10) })} style={selStyle}>
                            {ratioOptions()}
                          </select>
                        </FormField>
                      </div>
                    </div>
                  )
                }
                // 一维码反白：LabelShop 原版没有该项，这里作为复刻版补充能力；
                // 打印时由 capabilities 强制走对象位图（原生 1D 命令无法反色）。
                if (!TWO_DIMENSIONAL_SYMBOLOGIES.has(barcodeObj.symbology)) {
                  rows.push(
                    <label key="barcodeInverse" style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, color: '#1A1B1C' }}>
                      <input
                        data-testid="barcode-inverse"
                        type="checkbox"
                        checked={bo.inverse === true}
                        onChange={(e) => patchBo({ inverse: e.target.checked })}
                        style={{ width: 14, height: 14 }}
                      />
                      <LText text="反白（白码黑底）"/>
                    </label>
                  )
                }
                return (
                  <fieldset
                    data-testid="barcodeSpecial"
                    style={{ border: '1px solid #D5D4CD', borderRadius: 6, padding: '10px 12px 12px', margin: 0, display: 'flex', flexDirection: 'column', gap: 12 }}
                  >
                    <legend style={{ fontSize: 12.5, color: '#1A1B1C', padding: '0 4px' }}><LText text="条码特殊选项"/></legend>
                    {rows}
                  </fieldset>
                )
              })()}
                  {/* 真机「供人识读字符」组：`位置(&P):` / `垂直偏移(&O):`＋`毫米` / `对齐方式(&A):` /
                      `字符模板(&T)` 复选＋只读输入框（`probe-60-barcode-props-tree.txt` (961,857) 起）。
                      **位置按真机 y 序**：`尺寸`(y=521) → `条码特殊选项`(y=665) → `供人识读字符`(y=821)，
                      三者 704 宽、依次向下排列；故本组渲染在「条码特殊选项」之后、页尾「颜色:」之前。
                      round-126 曾把它排在「条码特殊选项」之前（与真机相反），由 ui-v134 的分组框整数组全等断言抓出。
                      （ui-v134 已于 2026-10-18 随 UI 对齐脚本移除，历史记录见 parity 分支。） */}
                  {(() => {
                    const bo = (barcodeObj as { barcodeOptions?: BarcodeOptions }).barcodeOptions ?? {}
                    const patchBo = (p: Partial<BarcodeOptions>) => onPatch({ barcodeOptions: { ...bo, ...p } } as never)
                    return (
                  <fieldset data-testid="barcode-group-human" style={BARCODE_GROUP_STYLE}>
                    <legend style={BARCODE_LEGEND_STYLE}><LText text="供人识读字符"/></legend>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                    <FormField inline label="位置(&P):">
                      <select
                        data-testid="barcode-human-position"
                        value={bo.humanPosition ?? 'default'}
                        onChange={(e) => patchBo({ humanPosition: e.target.value as BarcodeOptions['humanPosition'] })}
                        style={{ ...selStyle, width: '100%', minWidth: 0 }}
                      >
                        <option value="default"><LText text="默认"/></option>
                        <option value="none"><LText text="无"/></option>
                        {!EAN_UPC_SYMBOLOGIES.includes(barcodeObj.symbology) && <option value="above"><LText text="条码上方"/></option>}
                        <option value="below"><LText text="条码下方"/></option>
                      </select>
                    </FormField>
                    <FormField inline label="垂直偏移(&O):">
                      <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <input
                          data-testid="barcode-human-offset"
                          type="number"
                          step={0.01}
                          value={Number(bo.humanOffsetMm ?? 0).toFixed(2)}
                          onChange={(e) => {
                            const nextOffset = Math.max(0, Math.min(100, parseFloat(e.target.value) || 0))
                            const nextBo = { ...bo, humanOffsetMm: nextOffset }
                            // 垂直偏移只拉开文字与柱体的间隔：对象框同步增高/收缩，柱体高度（码高）保持不变。
                            const reserves = barcodeObj.showText === true && (bo.humanPosition ?? 'default') !== 'none'
                            const oldBlock = reserves ? barcodeHumanTextBlockMm(barcodeObj, bo) : 0
                            const newBlock = reserves ? barcodeHumanTextBlockMm(barcodeObj, nextBo) : 0
                            if (Math.abs(newBlock - oldBlock) > 1e-9) {
                              const currentH = parseFloat(h) || barcodeObj.h
                              setH(String(round2(Math.max(0.1, currentH + newBlock - oldBlock))))
                            }
                            patchBo({ humanOffsetMm: nextOffset })
                          }}
                          style={numStyle}
                        />
                        <span style={{ fontSize: 11, color: '#4B5563', whiteSpace: 'nowrap' }}><LText text="毫米"/></span>
                      </span>
                    </FormField>
                    <FormField inline label="对齐方式(&A):">
                      <select
                        data-testid="barcode-human-align"
                        value={bo.humanAlign ?? 'center'}
                        onChange={(e) => patchBo({ humanAlign: e.target.value as BarcodeOptions['humanAlign'] })}
                        style={{ ...selStyle, width: '100%', minWidth: 0 }}
                      >
                        <option value="left"><LText text="左齐"/></option>
                        <option value="right"><LText text="右齐"/></option>
                        <option value="center"><LText text="居中"/></option>
                        <option value="justify"><LText text="撑满"/></option>
                      </select>
                    </FormField>
                    {/* 真机「供人识读字符」组末尾是 `字符模板(&T)` 复选 + 只读输入框
                        （`probe-60-barcode-props-tree.txt` (961,959) Button enabled / (1137,956) Edit DISABLED）。
                        复刻版该值本来就是正式模型字段（`charTemplate`，`lsdxImport` 也解析它），此处只是把入口
                        从「数据源」页迁回真机所在的「条码」页。 */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, gridColumn: '1 / -1' }}>
                      <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, color: '#1A1B1C', whiteSpace: 'nowrap' }}>
                        <input
                          data-testid="barcode-char-template-enabled"
                          type="checkbox"
                          accessKey="t"
                          data-access-suffix="(T)"
                          checked={(barcodeObj as { charTemplate?: string }).charTemplate !== undefined}
                          onChange={(e) => onPatch({ charTemplate: e.target.checked ? ((barcodeObj as { charTemplate?: string }).charTemplate ?? '') : undefined } as never)}
                          style={{ width: 14, height: 14 }}
                        />
                        <MCaption text="字符模板(&T)"/>
                      </label>
                      <input
                        data-testid="barcode-char-template"
                        disabled={(barcodeObj as { charTemplate?: string }).charTemplate === undefined}
                        style={{ ...fullStyle, flex: 1, minWidth: 0 }}
                        value={(barcodeObj as { charTemplate?: string }).charTemplate ?? ''}
                        onChange={(e) => onPatch({ charTemplate: e.target.value } as never)}
                        placeholder="(01)??????????"
                      />
                    </div>
                    </div>
                  </fieldset>
                    )
                  })()}
              {/* 真机「条码」页**页尾**（`verifier-20c-barcode-page.png` 实拍）：`颜色:` + 黑色色块 + 下拉箭头，
                  位于「供人识读字符」组之后、底排按钮之前。round-113 曾据控件树文本 dump 判定"本页无颜色"
                  并把色块迁去「常规」页 —— round-79 实拍更正后**放回本页页尾**（DIFF-72）。
                  真机该行的下拉选项集尚未取证，故只还原有实拍证据的色块，不造第二份下拉。 */}
              <FormField inline label="颜色:">
                <input data-testid="barcode-color" type="color" value={barcodeObj.color ?? '#000000'} onChange={(e) => onPatch({ color: e.target.value } as never)} style={{ width: 44, height: 30, border: 'none', padding: 0, background: 'none' }} />
              </FormField>
            </>
          )}
          {imageObj && (
            <>
              <fieldset data-testid="image-group-source" style={BARCODE_GROUP_STYLE}>
                <legend style={BARCODE_LEGEND_STYLE}><LText text="图片来源"/></legend>
                <div style={{ display: 'grid', gridTemplateColumns: '72px minmax(0, 1fr) auto', gap: '8px 10px', alignItems: 'center' }}>
                  <span style={{ fontSize: 12, color: '#4B5563' }}><MCaption text="类型(T):"/></span>
                  <select
                    data-testid="image-type"
                    value={imageObj.imgType ?? 'embed'}
                    onChange={(e) => changeImageType(e.target.value as NonNullable<ImageObj['imgType']>)}
                    style={{ ...selStyle, width: '100%', minWidth: 0, ...(imageObj.imgType === 'datasource' ? { gridColumn: '2 / 4' } : {}) }}
                  >
                    <option value="embed"><LText text="嵌入图片"/></option>
                    <option value="link"><LText text="链接式图片"/></option>
                    <option value="datasource"><LText text="数据源图片"/></option>
                    <option value="directory"><LText text="目录中的图片"/></option>
                  </select>
                  {imageObj.imgType !== 'datasource' && (
                    <button type="button" data-testid="image-browse" onClick={() => void browseImage()} style={{ padding: '6px 12px', borderRadius: 6, border: '1px solid #D5D4CD', background: '#fff', cursor: 'pointer', fontSize: 13, whiteSpace: 'nowrap', fontFamily: 'inherit' }}>
                      <LText text="浏览…"/>
                    </button>
                  )}
                  {imageObj.imgType === 'datasource' ? (
                    <>
                      <span style={{ fontSize: 12, color: '#4B5563' }}><MCaption text="图片地址:"/></span>
                      <div
                        data-testid="image-datasource-path"
                        title={imageDataSourceText}
                        style={{ ...fullStyle, gridColumn: '2 / 4', background: '#F7F7F5', color: '#4B5563', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', boxSizing: 'border-box' }}
                      >
                        {imageDataSourceText || <LText text="由数据源确定"/>}
                      </div>
                    </>
                  ) : (
                    <>
                      <span style={{ fontSize: 12, color: '#4B5563' }}><MCaption text={imageObj.imgType === 'directory' ? '图片目录:' : '文件名:'}/></span>
                      <input
                        data-testid="image-path"
                        value={imageObj.imgType === 'embed' ? (imageObj.cloudImage || '（内嵌图片）') : (imageObj.linkPath ?? '')}
                        readOnly={imageObj.imgType === 'embed' || imageObj.imgType === 'directory'}
                        onChange={(e) => { if (imageObj.imgType !== 'embed') onPatch({ linkPath: e.target.value } as never) }}
                        placeholder={imageObj.imgType === 'directory' ? '' : 'C:\\images\\logo.png'}
                        style={{ ...fullStyle, gridColumn: '2 / 4', ...(imageObj.imgType === 'embed' ? { background: '#F7F7F5', color: '#4B5563' } : {}) }}
                      />
                    </>
                  )}
                </div>
                {imageObj.imgType === 'embed' && (
                  <>
                    <label style={CHECK_ROW_STYLE}>
                      <input data-testid="image-preview-toggle" type="checkbox" checked={imagePreview} onChange={(e) => setImagePreview(e.target.checked)} />
                      <LText text="预览图片"/>
                    </label>
                    {imagePreview && imageObj.src && (
                      <div data-testid="image-preview" style={{ border: '1px solid #E5E4DE', borderRadius: 6, padding: 6, background: '#FAFAF8', display: 'flex', justifyContent: 'center', maxWidth: '100%', boxSizing: 'border-box', overflow: 'hidden' }}>
                        <img src={imageObj.src} alt="预览图片" style={{ maxWidth: '100%', maxHeight: 140, objectFit: 'contain' }} />
                      </div>
                    )}
                  </>
                )}
                {imageObj.imgType === 'directory' && (
                  <div style={{ fontSize: 12, color: '#64748B', marginTop: 6 }}>
                    <LText text="按文件名自然排序，每张标签换一张图，末尾循环。不含子目录。"/>
                  </div>
                )}
                {imageMsg && <div style={{ fontSize: 11, color: '#C0392B' }}>{imageMsg}</div>}
              </fieldset>

              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.12fr) minmax(0, 0.88fr)', gap: 12, alignItems: 'start' }}>
                <fieldset data-testid="image-group-size" style={BARCODE_GROUP_STYLE}>
                  <legend style={BARCODE_LEGEND_STYLE}><LText text="图片尺寸"/></legend>
                  <div style={{ display: 'grid', gridTemplateColumns: '76px minmax(0, 1fr)', gap: '8px', alignItems: 'center' }}>
                    <span style={{ fontSize: 12, color: '#4B5563' }}><MCaption text="缩放方式(S):"/></span>
                    <select data-testid="image-fit" value={imageObj.imageFit ?? 'fit'} onChange={(e) => {
                      const nextFit = e.target.value as ImageObj['imageFit']
                      if (nextFit === 'original' && imageNaturalMm) {
                        const naturalW = round2(imageNaturalMm.width)
                        const naturalH = round2(imageNaturalMm.height)
                        setW(String(naturalW))
                        setH(String(naturalH))
                        onPatch({ imageFit: nextFit, w: naturalW, h: naturalH } as never)
                        return
                      }
                      onPatch({ imageFit: nextFit } as never)
                    }} style={{ ...selStyle, width: '100%', minWidth: 0 }}>
                      <option value="original"><LText text="原始尺寸"/></option>
                      <option value="scale"><LText text="比例缩放"/></option>
                      <option value="fit"><LText text="适合边框"/></option>
                      <option value="fitBox"><LText text="保持边框尺寸"/></option>
                    </select>
                    <label style={{ ...CHECK_ROW_STYLE, gridColumn: '1 / -1' }}>
                      <input data-testid="image-keep-aspect" type="checkbox" checked={imageObj.keepAspect !== false} onChange={(e) => onPatch({ keepAspect: e.target.checked } as never)} />
                      <MCaption text="保持长宽比(P)"/>
                    </label>
                    <span style={{ fontSize: 12, color: '#4B5563' }}><MCaption text="高度(H):"/></span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                      <input data-testid="image-height-mm" type="number" step={0.1} value={h} disabled={imageOriginalSize} onFocus={beginImageSizeEdit} onChange={(e) => patchImageSize('h', e.target.value)} style={{ ...numStyle, flex: 1, minWidth: 0, ...(imageOriginalSize ? { background: '#F0EFEA', color: '#B0AFA9' } : {}) }} />
                      <span style={UNIT_TEXT_STYLE}><LText text="毫米"/></span>
                      <input data-testid="image-height-percent" type="number" min={1} max={1000} step={1} disabled={(imageObj.imageFit ?? 'fit') !== 'scale'} value={imageObj.heightPercent ?? imageObj.widthPercent ?? 100} onChange={(e) => patchImagePercent('h', Math.max(1, Math.min(1000, parseFloat(e.target.value) || 100)))} style={{ ...numStyle, width: 58 }} />
                      <span style={UNIT_TEXT_STYLE}>%</span>
                    </div>
                    <span style={{ fontSize: 12, color: '#4B5563' }}><MCaption text="宽度(W):"/></span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                      <input data-testid="image-width-mm" type="number" step={0.1} value={w} disabled={imageOriginalSize} onFocus={beginImageSizeEdit} onChange={(e) => patchImageSize('w', e.target.value)} style={{ ...numStyle, flex: 1, minWidth: 0, ...(imageOriginalSize ? { background: '#F0EFEA', color: '#B0AFA9' } : {}) }} />
                      <span style={UNIT_TEXT_STYLE}><LText text="毫米"/></span>
                      <input data-testid="image-width-percent" type="number" min={1} max={1000} step={1} disabled={(imageObj.imageFit ?? 'fit') !== 'scale'} value={imageObj.widthPercent ?? 100} onChange={(e) => patchImagePercent('w', Math.max(1, Math.min(1000, parseFloat(e.target.value) || 100)))} style={{ ...numStyle, width: 58 }} />
                      <span style={UNIT_TEXT_STYLE}>%</span>
                    </div>
                  </div>
                </fieldset>

                <fieldset data-testid="image-group-process" style={BARCODE_GROUP_STYLE}>
                  <legend style={BARCODE_LEGEND_STYLE}><LText text="图片处理"/></legend>
                  <div style={{ display: 'grid', gridTemplateColumns: '92px minmax(0, 1fr)', gap: '8px', alignItems: 'center' }}>
                    <span style={{ fontSize: 12, color: '#4B5563' }}><MCaption text="对齐方式(A):"/></span>
                    <select data-testid="image-align" value={imageObj.imageAlign ?? 'center'} onChange={(e) => onPatch({ imageAlign: e.target.value as ImageObj['imageAlign'] } as never)} style={{ ...selStyle, width: '100%', minWidth: 0 }}>
                      <option value="center"><LText text="中心对齐"/></option>
                      <option value="topLeft"><LText text="左上角对齐"/></option>
                      <option value="topCenter"><LText text="上中对齐"/></option>
                      <option value="topRight"><LText text="右上角对齐"/></option>
                      <option value="middleRight"><LText text="右中对齐"/></option>
                      <option value="bottomRight"><LText text="右下角对齐"/></option>
                      <option value="bottomCenter"><LText text="下中对齐"/></option>
                      <option value="bottomLeft"><LText text="左下角对齐"/></option>
                      <option value="middleLeft"><LText text="左中对齐"/></option>
                    </select>
                    <span style={{ fontSize: 12, color: '#4B5563' }}><MCaption text="无效图片(I):"/></span>
                    <select data-testid="image-missing-behavior" value={imageObj.missingImage ?? 'error'} onChange={(e) => onPatch({ missingImage: e.target.value } as never)} style={{ ...selStyle, width: '100%', minWidth: 0 }}>
                      <option value="error"><LText text="中止输出"/></option>
                      <option value="skip"><LText text="忽略该对象"/></option>
                      <option value="placeholder"><LText text="画占位框"/></option>
                    </select>
                    <label style={{ ...CHECK_ROW_STYLE, gridColumn: '1 / -1' }}>
                      <input data-testid="image-mono" type="checkbox" checked={imageObj.monoMode === 'threshold'} onChange={(e) => onPatch({ monoMode: e.target.checked ? 'threshold' : undefined } as never)} />
                      <LText text="优化为单色黑白图片"/>
                    </label>
                  </div>
                </fieldset>
              </div>
            </>
          )}
        </div>
      )}

      {tab === 'rfid' && rfidObj && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <FormField label="读写器类型">
            <select data-testid="rfid-reader-type" value={rfidObj.readerType ?? 'auto'} onChange={(e) => onPatch({ readerType: e.target.value } as never)} style={selStyle}>
              <option value="auto"><LText text="自动 / 打印机默认"/></option>
              <option value="iso18000-6c">ISO18000-6C（UHF）</option>
              <option value="iso14443">ISO14443（HF）</option>
              <option value="gbt29768"><LText text="国标 GB/T 29768"/></option>
              <option value="gjb7377"><LText text="军标 GJB 7377.1"/></option>
            </select>
          </FormField>
          <FormField label="数据段位置">
            <select data-testid="rfid-bank" value={rfidObj.bank} onChange={(e) => onPatch({ bank: e.target.value as 'EPC' | 'USER' | 'TID' })} style={selStyle}>
              <option value="EPC"><LText text="EPC 区"/></option>
              <option value="USER"><LText text="USER 区"/></option>
              <option value="TID"><LText text="TID 区"/></option>
            </select>
          </FormField>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <FormField label="起始块位置">
              <input data-testid="rfid-start-block" type="number" min={0} value={rfidObj.startBlock ?? 0} onChange={(e) => onPatch({ startBlock: parseInt(e.target.value, 10) || 0 } as never)} style={numStyle} />
            </FormField>
            <FormField label="数据类型">
              <select data-testid="rfid-data-type" value={rfidObj.dataType ?? 'hex'} onChange={(e) => onPatch({ dataType: e.target.value } as never)} style={selStyle}>
                <option value="hex"><LText text="十六进制"/></option>
                <option value="auto"><LText text="自动（纯 16 进制原样，否则按 ASCII 转码）"/></option>
                <option value="ascii">ASCII</option>
              </select>
            </FormField>
          </div>
          {rfidObj.bank === 'EPC' && (
            <FormField label="EPC 区 PC 协议控制字">
              <input data-testid="rfid-pc-word" style={fullStyle} value={rfidObj.pcWord ?? ''} onChange={(e) => onPatch({ pcWord: e.target.value } as never)} placeholder="3000" />
            </FormField>
          )}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <FormField label="编码码头">
              <input data-testid="rfid-code-head" style={fullStyle} value={rfidObj.codeHead ?? ''} onChange={(e) => onPatch({ codeHead: e.target.value } as never)} />
            </FormField>
            <FormField label="编码长度">
              <input data-testid="rfid-code-len" type="number" min={0} value={rfidObj.codeLen ?? 0} onChange={(e) => onPatch({ codeLen: parseInt(e.target.value, 10) || 0 } as never)} style={numStyle} />
            </FormField>
          </div>
          <div style={{ borderTop: '1px solid #ECEBE6', paddingTop: 10 }}>
            <div style={{ fontSize: 13, fontWeight: 600, color: '#1A1B1C', marginBottom: 8 }}><LText text="访问控制"/></div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 150px', gap: 8, alignItems: 'center' }}>
              {([['epc', 'EPC Block'], ['user', 'User Block'], ['tid', 'TID Block'], ['accessPassword', 'Access Password'], ['killPassword', 'Kill Password']] as const).map(([key, label]) => (
                <div key={key} style={{ display: 'contents' }}>
                  <label htmlFor={`rfid-access-${key}`} style={{ fontSize: 12.5, color: '#374151' }}>{label}</label>
                  <select id={`rfid-access-${key}`} data-testid={`rfid-access-${key}`} value={rfidAccess[key]} onChange={(e) => patchRfidAccess(key, e.target.value as 'none' | 'lock' | 'unlock')} style={selStyle}>
                    <option value="none"><LText text="不操作"/></option>
                    <option value="lock"><LText text="锁定"/></option>
                    <option value="unlock"><LText text="解锁"/></option>
                  </select>
                </div>
              ))}
            </div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <FormField label="Access 口令（4 字节 Hex）">
              <div style={{ display: 'flex', gap: 6 }}>
                <input data-testid="rfid-access-password" style={{ ...fullStyle, flex: 1 }} maxLength={8} value={rfidObj.accessPwd ?? '00000000'} onChange={(e) => onPatch({ accessPwd: e.target.value.replace(/[^0-9a-f]/gi, '').slice(0, 8).toUpperCase() })} />
                <button type="button" data-testid="rfid-random-access" onClick={() => onPatch({ accessPwd: randomHex8() })} style={{ padding: '6px 8px', border: '1px solid #D5D4CD', borderRadius: 6, background: '#fff', cursor: 'pointer', whiteSpace: 'nowrap' }}><LText text="随机生成"/></button>
              </div>
            </FormField>
            <FormField label="Kill 口令（4 字节 Hex）">
              <div style={{ display: 'flex', gap: 6 }}>
                <input data-testid="rfid-kill-password" style={{ ...fullStyle, flex: 1 }} maxLength={8} value={rfidObj.killPwd ?? '00000000'} onChange={(e) => onPatch({ killPwd: e.target.value.replace(/[^0-9a-f]/gi, '').slice(0, 8).toUpperCase() })} />
                <button type="button" data-testid="rfid-random-kill" onClick={() => onPatch({ killPwd: randomHex8() })} style={{ padding: '6px 8px', border: '1px solid #D5D4CD', borderRadius: 6, background: '#fff', cursor: 'pointer', whiteSpace: 'nowrap' }}><LText text="随机生成"/></button>
              </div>
            </FormField>
          </div>
        </div>
      )}

      {tab === 'table' && tableObj && (
        <div data-testid="table-property-editor" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <FormField label="行数">
              <input type="number" min={1} max={50} value={tableObj.rows} onChange={(e) => { const rows = Math.max(1, Math.min(50, parseInt(e.target.value || '1', 10) || 1)); onPatch(resizeTableRows(tableObj, rows) as never) }} style={numStyle} />
            </FormField>
            <FormField label="列数">
              <input type="number" min={1} max={50} value={tableObj.cols} onChange={(e) => { const cols = Math.max(1, Math.min(50, parseInt(e.target.value || '1', 10) || 1)); onPatch(resizeTableCols(tableObj, cols) as never) }} style={numStyle} />
            </FormField>
          </div>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, color: '#1A1B1C' }}>
            <input data-testid="table-keep-size" type="checkbox" checked={!!tableObj.keepSize} onChange={(e) => onPatch({ keepSize: e.target.checked } as never)} style={{ width: 14, height: 14 }} />
            增删行列时保持表格尺寸（在表格外框内重排行高列宽）
          </label>
          {/* 行高/列宽（帮助 label_object_page_form.html）：表格属性中可设置行高和列宽 */}
          <FormField label="行高（毫米）">
            <div data-testid="table-row-heights" style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {Array.from({ length: tableObj.rows }, (_, r) => (
                <input
                  key={r}
                  data-testid={`table-row-height-${r}`}
                  type="number"
                  min={0.1}
                  step={0.1}
                  style={{ ...numStyle, width: 66 }}
                  value={tableRowHeights[r] ?? +(tableObj.h / tableObj.rows).toFixed(2)}
                  onChange={(e) => {
                    const next = [...tableRowHeights]
                    next[r] = Math.max(0.1, parseFloat(e.target.value) || 0.1)
                    onPatch({ rowHeights: next } as never)
                  }}
                />
              ))}
            </div>
          </FormField>
          <FormField label="列宽（毫米）">
            <div data-testid="table-col-widths" style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {Array.from({ length: tableObj.cols }, (_, c) => (
                <input
                  key={c}
                  data-testid={`table-col-width-${c}`}
                  type="number"
                  min={0.1}
                  step={0.1}
                  style={{ ...numStyle, width: 66 }}
                  value={tableColWidths[c] ?? +(tableObj.w / tableObj.cols).toFixed(2)}
                  onChange={(e) => {
                    const next = [...tableColWidths]
                    next[c] = Math.max(0.1, parseFloat(e.target.value) || 0.1)
                    onPatch({ colWidths: next } as never)
                  }}
                />
              ))}
            </div>
          </FormField>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <FormField label="边框颜色">
              <input type="color" value={tableObj.borderColor} onChange={(e) => onPatch({ borderColor: e.target.value } as never)} style={{ width: 44, height: 30, border: 'none', padding: 0, background: 'none' }} />
            </FormField>
            <FormField label="边框宽度（mm）">
              <input type="number" step={0.1} min={0} value={tableObj.borderWidth} onChange={(e) => onPatch({ borderWidth: parseFloat(e.target.value) || 0 })} style={numStyle} />
            </FormField>
          </div>
          <div style={{ borderTop: '1px solid #ECEBE6', paddingTop: 12, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ fontSize: 13, fontWeight: 600, color: '#1A1B1C' }}><LText text="合并单元格"/></div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
              <FormField label="起始行"><input data-testid="table-merge-start-row" type="number" min={0} value={mergeR} onChange={(e) => setMergeR(Math.max(0, parseInt(e.target.value || '0', 10)))} style={numStyle} /></FormField>
              <FormField label="起始列"><input data-testid="table-merge-start-col" type="number" min={0} value={mergeC} onChange={(e) => setMergeC(Math.max(0, parseInt(e.target.value || '0', 10)))} style={numStyle} /></FormField>
              <FormField label="结束行"><input data-testid="table-merge-end-row" type="number" min={0} value={mergeR2} onChange={(e) => setMergeR2(Math.max(0, parseInt(e.target.value || '0', 10)))} style={numStyle} /></FormField>
              <FormField label="结束列"><input data-testid="table-merge-end-col" type="number" min={0} value={mergeC2} onChange={(e) => setMergeC2(Math.max(0, parseInt(e.target.value || '0', 10)))} style={numStyle} /></FormField>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                data-testid="table-merge-apply"
                onClick={() => {
                  const r1 = Math.min(mergeR, mergeR2); const r2 = Math.max(mergeR, mergeR2)
                  const c1 = Math.min(mergeC, mergeC2); const c2 = Math.max(mergeC, mergeC2)
                  if (r1 < 0 || r2 >= tableObj.rows || c1 < 0 || c2 >= tableObj.cols) return
                  const merges = [...(tableObj.merges ?? [])]
                  const overlap = merges.some((m) => !(r2 < m.r || r1 > m.r2 || c2 < m.c || c1 > m.c2))
                  if (overlap) { setMergeMsg('与已有合并区域重叠，无法合并'); return }
                  merges.push({ r: r1, c: c1, r2, c2 })
                  onPatch({ merges } as never)
                  setMergeMsg('')
                }}
                style={{ padding: '6px 14px', borderRadius: 6, border: '1px solid #2E6E93', background: '#fff', color: '#2E6E93', cursor: 'pointer', fontSize: 12.5, fontFamily: 'inherit' }}
              >
                合并选中区域
              </button>
              {mergeMsg && <span style={{ fontSize: 12, color: '#EA6668', alignSelf: 'center' }}>{mergeMsg}</span>}
            </div>
            {tableObj.merges && tableObj.merges.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                {tableObj.merges.map((m, idx) => (
                  <div key={idx} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '4px 8px', background: '#F7F6F2', borderRadius: 6, fontSize: 12.5, color: '#1A1B1C' }}>
                    <span>合并区域：第 {m.r + 1}-{m.r2 + 1} 行 × 第 {m.c + 1}-{m.c2 + 1} 列</span>
                    <button
                      type="button"
                      data-testid={`table-merge-remove-${idx}`}
                      onClick={() => {
                        const merges = (tableObj.merges ?? []).filter((_, i) => i !== idx)
                        onPatch({ merges } as never)
                      }}
                      style={{ padding: '3px 10px', borderRadius: 5, border: '1px solid #D5D4CD', background: '#fff', cursor: 'pointer', fontSize: 12, fontFamily: 'inherit' }}
                    >
                      取消合并
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'general' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {/* 结构照真机「文字属性 → 常规」页控件树 dump：`parity/reference/labelshop/probe-44-two-objects-tree.txt`。
              四个分组框按该 dump 的坐标次序（自上而下）：`位置`(934,458) / `对齐`(934,533) / `颜色`(934,611) / `其它`(934,689)；
              字段文案逐字照抄（含 MFC 加速键 `(&X)`，屏幕不显示 `&` 由 FormField 的 displayMfcCaption 处理）。 */}
          <fieldset data-testid="obj-group-position" style={BARCODE_GROUP_STYLE}>
            <legend style={BARCODE_LEGEND_STYLE}><LText text="位置"/></legend>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <FormField label="水平(&H):">
                <div style={UNIT_ROW_STYLE}>
                  <input data-testid="obj-x" accessKey="h" data-access-suffix="(H)" disabled={positionLocked} value={x} onChange={(e) => setX(e.target.value)} style={{ ...numStyle, flex: 1, background: positionLocked ? '#F0EFEA' : undefined, color: positionLocked ? '#B0AFA9' : undefined }} />
                  <span style={UNIT_TEXT_STYLE}><LText text="毫米"/></span>
                </div>
              </FormField>
              <FormField label="垂直(&V):">
                <div style={UNIT_ROW_STYLE}>
                  <input data-testid="obj-y" accessKey="v" data-access-suffix="(V)" disabled={positionLocked} value={y} onChange={(e) => setY(e.target.value)} style={{ ...numStyle, flex: 1, background: positionLocked ? '#F0EFEA' : undefined, color: positionLocked ? '#B0AFA9' : undefined }} />
                  <span style={UNIT_TEXT_STYLE}><LText text="毫米"/></span>
                </div>
              </FormField>
            </div>
          </fieldset>

          <fieldset data-testid="obj-group-align" style={{ ...BARCODE_GROUP_STYLE, ...(type === 'line' ? { opacity: 0.55 } : {}) }}>
            <legend style={BARCODE_LEGEND_STYLE}><LText text="对齐"/></legend>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              {/* 真机 round-57 取证：条码对象这两个下拉有 3 项（左齐/居中/右齐、顶部/居中/底部），
                  文字对象则是**空且禁用**（CB_GETCOUNT=0）——按对象类型决定可用性。
                  dump（probe-44）里文字对象下两个 Static + ComboBox 都是 DISABLED，故此处保持"有控件但禁用"。 */}
              <FormField label="水平(&W):">
                <select
                  data-testid="obj-align-h"
                  accessKey="w"
                  data-access-suffix="(W)"
                  defaultValue=""
                  disabled={positionLocked || !alignOptionsAvailable}
                  style={{ ...selStyle, width: '100%', background: positionLocked || !alignOptionsAvailable ? '#F0EFEA' : undefined, color: positionLocked || !alignOptionsAvailable ? '#B0AFA9' : undefined }}
                  onChange={(e) => {
                    const v = e.target.value
                    if (!v) return
                    const lw = labelWidthMm ?? 0
                    const ow = parseFloat(w) || 0
                    let nx = 0
                    if (v === 'center') nx = Math.max(0, (lw - ow) / 2)
                    else if (v === 'right') nx = Math.max(0, lw - ow)
                    const fx = Math.round(nx * 100) / 100
                    onPatch({ x: fx } as never)
                    setX(String(fx))
                  }}
                >
                  {alignOptionsAvailable && <>
                    <option value=""><LText text="（保持当前位置）"/></option>
                    <option value="left"><LText text="左齐"/></option>
                    <option value="center"><LText text="居中"/></option>
                    <option value="right"><LText text="右齐"/></option>
                  </>}
                </select>
              </FormField>
              <FormField label="垂直(&T):">
                <select
                  data-testid="obj-align-v"
                  accessKey="t"
                  data-access-suffix="(T)"
                  defaultValue=""
                  disabled={positionLocked || !alignOptionsAvailable}
                  style={{ ...selStyle, width: '100%', background: positionLocked || !alignOptionsAvailable ? '#F0EFEA' : undefined, color: positionLocked || !alignOptionsAvailable ? '#B0AFA9' : undefined }}
                  onChange={(e) => {
                    const v = e.target.value
                    if (!v) return
                    const lh = labelHeightMm ?? 0
                    const oh = parseFloat(h) || 0
                    let ny = 0
                    if (v === 'center') ny = Math.max(0, (lh - oh) / 2)
                    else if (v === 'bottom') ny = Math.max(0, lh - oh)
                    const fy = Math.round(ny * 100) / 100
                    onPatch({ y: fy } as never)
                    setY(String(fy))
                  }}
                >
                  {alignOptionsAvailable && <>
                    <option value=""><LText text="（保持当前位置）"/></option>
                    <option value="top"><LText text="顶部"/></option>
                    <option value="center"><LText text="居中"/></option>
                    <option value="bottom"><LText text="底部"/></option>
                  </>}
                </select>
              </FormField>
            </div>
          </fieldset>

          {/* 真机「常规」页的 `颜色(&C):` 是**颜色模式**（本机值 `固定颜色`），与「条码」页页尾的颜色**色块**
              不是同一个控件 —— 见 DIFF-72 的 round-79 更正（`verifier-20c-barcode-page.png` 实拍）。
              模式取值沿用复刻版既有的 COLOR_CHANGE_MODES（第一项即真机显示的 `固定颜色`）。
              可用性判据与「变色设置」同源（`colorChangeEnabled`）：帮助 getstart_color.html 明确
              「普通条码标签打印机无法选择彩色打印」，此时颜色模式**不提供**。此处曾按对象类型单条件
              （`colorGranularities.length > 0`）渲染，导致 USB 直连时
              仍能选颜色模式 —— 与 A-201 冲突，见 round-117 修复。 */}
          <fieldset data-testid="obj-group-color" style={{ ...BARCODE_GROUP_STYLE, ...(type === 'line' ? { opacity: 0.55 } : {}) }}>
            <legend style={BARCODE_LEGEND_STYLE}><LText text="颜色"/></legend>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              {colorChangeEnabled && <FormField label="颜色(&C):">
                <select
                  data-testid="color-change-mode"
                  accessKey="c"
                  data-access-suffix="(C)"
                  disabled={!imageColorAllowed || type === 'line'}
                  value={ccMode}
                  onChange={(e) => patchCc({ mode: e.target.value as ColorChangeConfig['mode'] })}
                  style={!imageColorAllowed || type === 'line' ? { ...selStyle, background: '#F0EFEA', color: '#B0AFA9' } : selStyle}
                >
                  {COLOR_CHANGE_MODES.map((m) => (
                    <option key={m.value} value={m.value}><LText text={m.label}/></option>
                  ))}
                </select>
              </FormField>}
              <FormField label="设置颜色">
                <button type="button" data-testid="obj-set-color" disabled style={{ ...selStyle, width: '100%', cursor: 'default', background: '#F0EFEA', color: '#B0AFA9' }}><LText text="设置颜色"/></button>
              </FormField>
            </div>
          </fieldset>

          <fieldset data-testid="obj-group-other" style={BARCODE_GROUP_STYLE}>
            <legend style={BARCODE_LEGEND_STYLE}><LText text="其它"/></legend>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <FormField label="旋转(&R):">
                <select data-testid="obj-rotation" accessKey="r" data-access-suffix="(R)" value={String(parseInt(rot, 10) || 0)} onChange={(e) => setRot(e.target.value)} style={{ ...selStyle, width: 90 }}>
                  <option value="0">0</option>
                  <option value="90">90</option>
                  <option value="180">180</option>
                  <option value="270">270</option>
                </select>
              </FormField>
              <FormField label="镜像(&M):">
                <select
                  data-testid="obj-mirror"
                  accessKey="m"
                  data-access-suffix="(M)"
                  value={(obj as { flipX?: boolean; flipY?: boolean }).flipX === true && (obj as { flipY?: boolean }).flipY === true ? 'both' : (obj as { flipX?: boolean; flipY?: boolean }).flipX === true ? 'h' : (obj as { flipY?: boolean }).flipY === true ? 'v' : 'none'}
                  onChange={(e) => {
                    const v = e.target.value
                    onPatch({ flipX: v === 'h' || v === 'both' || undefined, flipY: v === 'v' || v === 'both' || undefined } as never)
                  }}
                  style={selStyle}
                >
                  <option value="none"><LText text="无"/></option>
                  <option value="h"><LText text="水平镜像"/></option>
                  <option value="v"><LText text="垂直镜像"/></option>
                </select>
              </FormField>
              <FormField label="背景(&B):">
                <select
                  data-testid="obj-background"
                  accessKey="b"
                  data-access-suffix="(B)"
                  // 图片默认透明：旧模板没有该字段时也显示「透明」；其它对象保持原来的「不透明」默认。
                  value={(obj.type === 'image' ? obj.backgroundTransparent !== false : obj.backgroundTransparent === true) ? 'transparent' : 'opaque'}
                  onChange={(e) => onPatch({ backgroundTransparent: e.target.value === 'transparent' } as never)}
                  style={selStyle}
                >
                  <option value="opaque"><LText text="不透明"/></option>
                  <option value="transparent"><LText text="透明"/></option>
                </select>
              </FormField>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, justifyContent: 'flex-end' }}>
                <label style={CHECK_ROW_STYLE}>
                  <input type="checkbox" accessKey="l" data-access-suffix="(L)" checked={(obj as { locked?: boolean }).locked === true} onChange={(e) => onPatch({ locked: e.target.checked } as never)} />
                  <MCaption text="位置锁定(&L)"/>
                </label>
                <label style={CHECK_ROW_STYLE}>
                  <input type="checkbox" accessKey="n" data-access-suffix="(N)" checked={(obj as { suppressPrint?: boolean }).suppressPrint === true} onChange={(e) => onPatch({ suppressPrint: e.target.checked } as never)} />
                  <MCaption text="不打印输出(&N)"/>
                </label>
              </div>
              <FormField label="对象名称标识：">
                <input data-testid="obj-name" value={(obj as { name?: string }).name ?? ''} onChange={(e) => onPatch({ name: e.target.value } as never)} style={fullStyle} maxLength={128} />
              </FormField>
              <FormField label="图层：">
                <select
                  data-testid="obj-layer"
                  disabled={layersDisabled}
                  value={(obj as { layerId?: string }).layerId ?? DEFAULT_LAYER_ID}
                  onChange={(e) => onPatch({ layerId: e.target.value } as never)}
                  style={selStyle}
                >
                  {layers.length === 0 && <option value={DEFAULT_LAYER_ID}>{L('默认')}</option>}
                  {layers.map((layer) => <option key={layer.id} value={layer.id}>{layer.name}</option>)}
                </select>
              </FormField>
              {canConfigureOpenElement && (
                <div style={{ gridColumn: '1 / -1' }}>
                  <label style={CHECK_ROW_STYLE}>
                    <input
                      type="checkbox"
                      data-testid="obj-open-element"
                      checked={elementOpen === true}
                      onChange={(e) => onToggleOpenElement?.(e.target.checked)}
                    />
                    <MCaption text="允许其他成员修改此元素"/>
                  </label>
                </div>
              )}
            </div>
          </fieldset>

          {/* 真机 dump 里 `对象附加说明(&C)` 的分组框坐标在「其它」组之外（y=980 > 689+288），整行独占。 */}
          <FormField label="对象附加说明(&C)">
            <input data-testid="obj-note" accessKey="c" data-access-suffix="(C)" value={obj.note ?? ''} onChange={(e) => onPatch({ note: e.target.value } as never)} style={fullStyle} maxLength={1024} />
          </FormField>

          {/* 复刻版扩展：真机「条码」页没有「对齐」和「显示人读文本」，为保持条码页与真机排版一致，
              把这两个条码扩展项放到「常规」页。 */}
          {barcodeObj && (
            <>
              <FormField inline label="对齐">
                <select
                  data-testid="barcode-align"
                  value={barcodeObj.barcodeAlign ?? 'center'}
                  onChange={(e) => onPatch({ barcodeAlign: e.target.value as BarcodeObj['barcodeAlign'] } as never)}
                  style={{ ...selStyle, width: '100%', minWidth: 0 }}
                >
                  <option value="left"><LText text="左对齐"/></option>
                  <option value="center"><LText text="居中对齐"/></option>
                  <option value="right"><LText text="右对齐"/></option>
                </select>
              </FormField>
              <label data-testid="barcode-show-text-row" style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, color: '#1A1B1C' }}>
                <input data-testid="barcode-show-text" type="checkbox" checked={barcodeObj.showText === true} onChange={(e) => onPatch({ showText: e.target.checked } as never)} />
                <LText text="显示人读文本"/>
              </label>
            </>
          )}

          {/* ⚠️ 复刻版扩展（真机「常规」页无此两项；真机靠画布拖拽改尺寸）——按验收方口径**明确标注**而非静默保留。
              保留理由：复刻版的数值改尺寸入口在其它页签并不完整（文字对象仅此处可精确输入宽高）。 */}
          {type !== 'line' && (
            <div data-testid="obj-general-extension" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, borderTop: '1px dashed #D5D4CD', paddingTop: 10 }}>
              <FormField label="宽度（毫米）">
                <input
                  value={w}
                  disabled={imageOriginalSize}
                  onChange={(e) => {
                    if (imageOriginalSize) return
                    setW(e.target.value)
                    // 文字宽度以对象框 w 为准：编辑宽度时清掉旧模板的 lineWidth，避免重绘仍按旧值折行。
                    if (type === 'text' && (obj as TextObj).lineWidth !== undefined) onPatch({ lineWidth: undefined } as never)
                    // 方形二维码不允许单独改宽高：改一边另一边跟随；二维码同时反算 X，让码区跟框走。
                    if (type === 'barcode' && isSquareMatrixCode((obj as BarcodeObj).symbology, (obj as BarcodeObj).barcodeOptions)) {
                      setH(e.target.value)
                      syncQrXToFrame(parseFloat(e.target.value) || 0)
                    } else if (type === 'barcode' && !isTwoDimensional((obj as BarcodeObj).symbology) && (obj as BarcodeObj).barcodeOptions?.xSizeFixed !== true) {
                      // 一维码改宽 = 连续拉伸（打印转位图）；改高仍只改条高。
                      onPatch({ barcodeStretch: true } as never)
                    }
                  }}
                  style={{ ...numStyle, ...(imageOriginalSize ? { background: '#F0EFEA', color: '#B0AFA9' } : {}) }}
                />
              </FormField>
              {!(type === 'barcode' && (obj as BarcodeObj).symbology === 'pdf417') && (
                <FormField label="高度（毫米）">
                  <input
                    value={h}
                    disabled={imageOriginalSize}
                    onChange={(e) => {
                      if (imageOriginalSize) return
                      setH(e.target.value)
                      if (type === 'barcode' && isSquareMatrixCode((obj as BarcodeObj).symbology, (obj as BarcodeObj).barcodeOptions)) {
                        setW(e.target.value)
                        syncQrXToFrame(parseFloat(e.target.value) || 0)
                      }
                    }}
                    style={{ ...numStyle, ...(imageOriginalSize ? { background: '#F0EFEA', color: '#B0AFA9' } : {}) }}
                  />
                </FormField>
              )}
            </div>
          )}
          {(type === 'rect' || type === 'ellipse') && (
            <FormField label="线宽（mm）">
              <input
                type="number"
                step={0.1}
                min={0}
                value={(obj as { strokeWidth?: number }).strokeWidth ?? 0.2}
                onChange={(e) => onPatch({ strokeWidth: parseFloat(e.target.value) || 0 } as never)}
                style={numStyle}
              />
            </FormField>
          )}
          {colorChangeEnabled && type !== 'line' && (
            <div style={{ gridColumn: '1 / -1', borderTop: '1px solid #ECEBE6', paddingTop: 12, display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ fontSize: 13, fontWeight: 600, color: '#1A1B1C' }}><LText text="变色设置"/></div>
              {/* 「颜色变化模式」不在这里重复渲染：同一个 `colorChange.mode` 只由上面「常规」页的
                  `颜色(&C):`（`data-testid=color-change-mode`）一处承载 —— 真机的颜色模式就长在常规页
                  （`颜色(&C):` 值 `固定颜色`，见 DIFF-72），两处入口会让同一个值有两个控件。 */}
              {ccNeedsTable && imageColorAllowed && (
                <>
                  <FormField label="索引表来源">
                    <select data-testid="color-index-source" value={cc?.tableSource ?? 'private'} onChange={(e) => patchCc({ tableSource: e.target.value as ColorChangeConfig['tableSource'] })} style={selStyle}>
                      <option value="private"><LText text="对象私有索引表"/></option>
                      <option value="shared"><LText text="模板公共索引表"/></option>
                    </select>
                  </FormField>
                  {(cc?.tableSource ?? 'private') === 'private' ? (
                    <FormField label="私有索引表">
                      <ColorIndexTableEditor values={cc?.privateTable ?? []} onChange={(values) => patchCc({ privateTable: values })} testIdPrefix="color-index-private" />
                    </FormField>
                  ) : (
                    <FormField label="模板公共索引表">
                      <ColorIndexTableEditor values={colorIndexDraft} onChange={setColorIndexDraft} testIdPrefix="color-index-shared" />
                    </FormField>
                  )}
                </>
              )}
              {ccNeedsVariable && imageColorAllowed && (
                <FormField label={ccMode === 'indexVar' ? '颜色索引变量' : '颜色值变量'}>
                  <input data-testid="color-change-variable" value={cc?.variableName ?? ''} onChange={(e) => patchCc({ variableName: e.target.value })} style={fullStyle} />
                </FormField>
              )}
              {ccNeedsInput && imageColorAllowed && (
                <FormField label={ccMode === 'index' ? '颜色索引（输入内容）' : 'RGB 颜色值（输入内容）'}>
                  <input data-testid="color-change-input" value={cc?.inputValue ?? ''} onChange={(e) => patchCc({ inputValue: e.target.value })} style={fullStyle} />
                </FormField>
              )}
              {ccMode !== 'fixed' && imageColorAllowed && (
                <>
                  <FormField label="对象变色方式">
                    <select data-testid="color-change-granularity" value={cc?.changeMode ?? 'solid'} onChange={(e) => patchCc({ changeMode: e.target.value as ColorChangeConfig['changeMode'] })} style={selStyle}>
                      {colorGranularities.map((item) => (
                        <option key={item} value={item}>{COLOR_GRANULARITY_LABELS[item]}</option>
                      ))}
                    </select>
                  </FormField>
                  {(cc?.changeMode === 'block' || cc?.changeMode === 'gradient') && (
                    <div style={{ display: 'flex', gap: 12 }}>
                      <FormField label="区块行数"><input type="number" min={1} value={cc.blockRows ?? 1} onChange={(e) => patchCc({ blockRows: parseInt(e.target.value || '1', 10) })} style={numStyle} /></FormField>
                      <FormField label="区块列数"><input type="number" min={1} value={cc.blockCols ?? 1} onChange={(e) => patchCc({ blockCols: parseInt(e.target.value || '1', 10) })} style={numStyle} /></FormField>
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      )}
    </Modal>
  )
}

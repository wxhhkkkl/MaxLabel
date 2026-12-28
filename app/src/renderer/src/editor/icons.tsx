import type { ReactNode } from 'react'
import type { RectShape } from '../../../shared/domain/shapes'

/** 工具栏文字、下拉标记等继承的语义色。 */
export const ICON_COLORS = {
  file: '#2563EB',
  edit: '#7C3AED',
  history: '#0F766E',
  print: '#EA580C',
  object: '#0891B2',
  data: '#16A34A',
  view: '#D97706',
  help: '#64748B',
  format: '#9333EA',
  formatColor: '#E11D48',
  align: '#4F46E5',
  transform: '#C026D3',
  size: '#0284C7',
  center: '#059669',
  distance: '#0D9488',
  order: '#C2410C',
  snap: '#B45309'
} as const

/** 通用线形图标，用于对话框中的简单标记。 */
export function Icon({ children, size = 19, color = 'currentColor', title }: { children: ReactNode; size?: number; color?: string; title?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {title ? <title>{title}</title> : null}
      {children}
    </svg>
  )
}

const artwork = import.meta.glob<string>('./icons-classic/*.svg', {
  eager: true,
  import: 'default',
  query: '?url&inline'
})

function ClassicIcon({ name, size = 20, themeGlyph = false }: {
  name: string
  size?: number
  themeGlyph?: boolean
}) {
  return (
    <svg className="material-icon" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <image
        href={artwork[`./icons-classic/${name}.svg`]}
        width="24"
        height="24"
        style={themeGlyph ? { filter: 'var(--app-icon-glyph-filter, none)' } : undefined}
      />
    </svg>
  )
}

function classic(name: string, themeGlyph = false) {
  return function ClassicToolbarIcon() {
    return <ClassicIcon name={name} themeGlyph={themeGlyph} />
  }
}

export function ShapeSwatch({ shape, size }: { shape: RectShape; size?: number }) {
  return <ClassicIcon name={`shape-${shape}`} size={size} />
}

export const INew = classic('INew')
export const IOpen = classic('IOpen')
export const ISave = classic('ISave')
export const ICut = classic('ICut')
export const ICopy = classic('ICopy')
export const IPaste = classic('IPaste')
export const IDelete = classic('IDelete')
export const IUndo = classic('IUndo')
export const IRedo = classic('IRedo')
export const ILabelFormat = classic('ILabelFormat')
export const IPreview = classic('IPreview')
export const IPrint = classic('IPrint')
export const ISelect = classic('ISelect')
export const IBarcode = classic('IBarcode')
export const IText = classic('IText')
export const ILine = classic('ILine')
export const IDiagonal = classic('IDiagonal')
export const IRect = classic('IRect')
export const IEllipse = classic('IEllipse')
export const IPdf = classic('IPdf')
export const IImage = classic('IImage')
export const ITable = classic('ITable')
export const IRfid = classic('IRfid')
export const IData = classic('IData')
export const IDbConfig = classic('IDbConfig')
export const IRecord = classic('IRecord')
export const IRefresh = classic('IRefresh')
export const IFirst = classic('IFirst')
export const IPrev = classic('IPrev')
export const INext = classic('INext')
export const ILast = classic('ILast')
export const IZoomIn = classic('IZoomIn')
export const IZoomOut = classic('IZoomOut')
export const IFitWidth = classic('IFitWidth')
export const IFitHeight = classic('IFitHeight')
export const IFitWindow = classic('IFitWindow')
export const IHelp = classic('IHelp')
export const IBold = classic('IBold', true)
export const IItalic = classic('IItalic', true)
export const IUnderline = classic('IUnderline', true)
export const IReverse = classic('IReverse')
export const IColor = classic('IColor')
export const IColorBg = classic('IColorBg')
export const IAlignLeft = classic('IAlignLeft', true)
export const IAlignCenter = classic('IAlignCenter', true)
export const IAlignRight = classic('IAlignRight', true)
export const IAlignJustify = classic('IAlignJustify', true)
export const IGroup = classic('IGroup')
export const IUngroup = classic('IUngroup')
export const IProps = classic('IProps')
export const ILock = classic('ILock')
export const IUnlock = classic('IUnlock')
export const IAlignL = classic('IAlignL')
export const IAlignT = classic('IAlignT')
export const IAlignR = classic('IAlignR')
export const IAlignB = classic('IAlignB')
export const IAlignMidV = classic('IAlignMidV')
export const IAlignMidH = classic('IAlignMidH')
export const IRotateLeft = classic('IRotateLeft')
export const IRotate180 = classic('IRotate180')
export const IRotateRight = classic('IRotateRight')
export const ILabelRotateLeft = classic('ILabelRotateLeft')
export const ILabelRotate180 = classic('ILabelRotate180')
export const ILabelRotateRight = classic('ILabelRotateRight')
export const ISameW = classic('ISameW')
export const ISameH = classic('ISameH')
export const ISameWH = classic('ISameWH')
export const ICenterH = classic('ICenterH')
export const ICenterV = classic('ICenterV')
export const IDistH = classic('IDistH')
export const IDistV = classic('IDistV')
export const IToFront = classic('IToFront')
export const IForward = classic('IForward')
export const IBackward = classic('IBackward')
export const IToBack = classic('IToBack')
export const ISnapTop = classic('ISnapTop')
export const ISnapLeft = classic('ISnapLeft')
export const ISnapRight = classic('ISnapRight')
export const ISnapBottom = classic('ISnapBottom')
export const ICustomize = classic('ICustomize')

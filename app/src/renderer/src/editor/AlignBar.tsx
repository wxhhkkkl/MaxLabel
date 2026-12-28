import * as I from './icons'
import { useI18n } from '../features/i18n/useI18n'
import { localizeToolbarLabel } from '../../../shared/i18n/toolbar.en-US'

/**
 * 对齐栏（对标 原版 对齐栏 7 组）：
 * 对齐（左/顶/右/底/垂直中/水平中）· 旋转（左旋90/180/右旋90）· 尺寸（水平同宽/垂直同高/同尺寸）
 * 居中（相对标签）· 间距（水平/垂直均布）· 顺序（最前/前移/后移/最后）· 位置（贴标签顶部/左侧/右侧/底部）
 */

export type AlignMode = 'left' | 'top' | 'right' | 'bottom' | 'midV' | 'midH'
export type RotateMode = 90 | 180 | 270
export type SameMode = 'w' | 'h' | 'wh'
export type CenterMode = 'h' | 'v'
export type DistMode = 'h' | 'v'
export type OrderMode = 'front' | 'forward' | 'backward' | 'back'
export type SnapEdge = 'top' | 'left' | 'right' | 'bottom'

interface Props {
  /** 至少选中一个对象；旋转 / 顺序 / 居中 / 位置四组用它。 */
  disabled: boolean
  /** 对齐六项（左齐/顶齐/右齐/底齐/垂直中齐/水平中齐）：帮助要求选中两个及以上对象。 */
  disabledAlign: boolean
  /** 尺寸三项（水平同宽/垂直同宽/水平垂直相同）：帮助要求选中两个及以上对象。 */
  disabledSize: boolean
  /** 间距两项（水平间距相同/垂直间距相同）：帮助要求选中三个及以上对象。 */
  disabledDist: boolean
  onAlign: (m: AlignMode) => void
  onRotate: (deg: RotateMode) => void
  /** 标签查看旋转：与右键「标签旋转」共用，不依赖选中对象。 */
  onRotateLabel: (deg: 90 | 180 | 270) => void
  /** 起始页等不可旋转标签时禁用标签旋转按钮。 */
  disabledLabel?: boolean
  onSame: (m: SameMode) => void
  onCenter: (m: CenterMode) => void
  onDist: (m: DistMode) => void
  onOrder: (m: OrderMode) => void
  onSnap: (e: SnapEdge) => void
}

function Btn({ title, onClick, disabled, iconColor, children }: { title: string; onClick: () => void; disabled?: boolean; iconColor?: string; children: React.ReactNode }) {
  const { language } = useI18n()
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={localizeToolbarLabel(title, language)}
      style={{
        width: 28,
        height: 28,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: 5,
        border: '1px solid transparent',
        background: 'transparent',
        color: disabled ? '#B9BCC2' : (iconColor ?? 'var(--app-bar-text, #1A1B1C)'),
        cursor: disabled ? 'not-allowed' : 'pointer',
        opacity: disabled ? 0.45 : 1,
        padding: 0
      }}
    >
      {children}
    </button>
  )
}

function Sep() {
  return <div style={{ width: 1, height: 20, background: '#E4E3DD', margin: '0 5px', flexShrink: 0 }} />
}

export default function AlignBar(props: Props) {
  const d = props.disabled
  const dm = props.disabledAlign
  const ds = props.disabledSize
  const dd = props.disabledDist
  const dl = props.disabledLabel === true
  return (
    <div data-testid="align-bar" style={{ background: 'var(--app-bar-bg, #FFFFFF)', color: 'var(--app-bar-text, #1A1B1C)', borderBottom: '1px solid #E4E3DD', padding: '3px 8px', display: 'flex', gap: 2, alignItems: 'center', flexWrap: 'wrap', boxSizing: 'border-box', userSelect: 'none' }}>
      {/* 同格式栏：原版对齐栏行首无文字标题，直接是图标（真机 96-probe2.png）。 */}
      {/* 对齐：帮助 label_object_align_align.html 要求选中两个及以上对象 */}
      <Btn title="左齐" disabled={dm} iconColor={I.ICON_COLORS.align} onClick={() => props.onAlign('left')}><I.IAlignL /></Btn>
      <Btn title="顶齐" disabled={dm} iconColor={I.ICON_COLORS.align} onClick={() => props.onAlign('top')}><I.IAlignT /></Btn>
      <Btn title="右齐" disabled={dm} iconColor={I.ICON_COLORS.align} onClick={() => props.onAlign('right')}><I.IAlignR /></Btn>
      <Btn title="底齐" disabled={dm} iconColor={I.ICON_COLORS.align} onClick={() => props.onAlign('bottom')}><I.IAlignB /></Btn>
      <Btn title="垂直中齐" disabled={dm} iconColor={I.ICON_COLORS.align} onClick={() => props.onAlign('midV')}><I.IAlignMidV /></Btn>
      <Btn title="水平中齐" disabled={dm} iconColor={I.ICON_COLORS.align} onClick={() => props.onAlign('midH')}><I.IAlignMidH /></Btn>
      <Sep />
      {/* 旋转 */}
      <Btn title="左旋90度" disabled={d} iconColor={I.ICON_COLORS.transform} onClick={() => props.onRotate(270)}><I.IRotateLeft /></Btn>
      <Btn title="旋转180度" disabled={d} iconColor={I.ICON_COLORS.transform} onClick={() => props.onRotate(180)}><I.IRotate180 /></Btn>
      <Btn title="右旋90度" disabled={d} iconColor={I.ICON_COLORS.transform} onClick={() => props.onRotate(90)}><I.IRotateRight /></Btn>
      {/* 标签旋转（查看角度）：与画布右键「标签旋转」一致 */}
      <Btn title="标签左旋转90度" disabled={dl} iconColor={I.ICON_COLORS.view} onClick={() => props.onRotateLabel(270)}><I.ILabelRotateLeft /></Btn>
      <Btn title="标签旋转180度" disabled={dl} iconColor={I.ICON_COLORS.view} onClick={() => props.onRotateLabel(180)}><I.ILabelRotate180 /></Btn>
      <Btn title="标签右旋转90度" disabled={dl} iconColor={I.ICON_COLORS.view} onClick={() => props.onRotateLabel(90)}><I.ILabelRotateRight /></Btn>
      <Sep />
      {/* 尺寸：帮助 label_object_align_size.html 要求选中两个及以上对象 */}
      <Btn title="水平同宽" disabled={ds} iconColor={I.ICON_COLORS.size} onClick={() => props.onSame('w')}><I.ISameW /></Btn>
      <Btn title="垂直同宽" disabled={ds} iconColor={I.ICON_COLORS.size} onClick={() => props.onSame('h')}><I.ISameH /></Btn>
      <Btn title="水平垂直相同" disabled={ds} iconColor={I.ICON_COLORS.size} onClick={() => props.onSame('wh')}><I.ISameWH /></Btn>
      <Sep />
      {/* 居中（相对标签） */}
      <Btn title="水平居中" disabled={d} iconColor={I.ICON_COLORS.center} onClick={() => props.onCenter('h')}><I.ICenterH /></Btn>
      <Btn title="垂直居中" disabled={d} iconColor={I.ICON_COLORS.center} onClick={() => props.onCenter('v')}><I.ICenterV /></Btn>
      <Sep />
      {/* 间距：帮助 label_object_align_pos.html 要求选中三个及以上对象 */}
      <Btn title="水平间距相同" disabled={dd} iconColor={I.ICON_COLORS.distance} onClick={() => props.onDist('h')}><I.IDistH /></Btn>
      <Btn title="垂直间距相同" disabled={dd} iconColor={I.ICON_COLORS.distance} onClick={() => props.onDist('v')}><I.IDistV /></Btn>
      <Sep />
      {/* 顺序 */}
      <Btn title="移到最前" disabled={d} iconColor={I.ICON_COLORS.order} onClick={() => props.onOrder('front')}><I.IToFront /></Btn>
      <Btn title="前移" disabled={d} iconColor={I.ICON_COLORS.order} onClick={() => props.onOrder('forward')}><I.IForward /></Btn>
      <Btn title="后移" disabled={d} iconColor={I.ICON_COLORS.order} onClick={() => props.onOrder('backward')}><I.IBackward /></Btn>
      <Btn title="移到最后" disabled={d} iconColor={I.ICON_COLORS.order} onClick={() => props.onOrder('back')}><I.IToBack /></Btn>
      <Sep />
      {/* 位置（贴标签边） */}
      <Btn title="标签顶部" disabled={d} iconColor={I.ICON_COLORS.snap} onClick={() => props.onSnap('top')}><I.ISnapTop /></Btn>
      <Btn title="标签左侧" disabled={d} iconColor={I.ICON_COLORS.snap} onClick={() => props.onSnap('left')}><I.ISnapLeft /></Btn>
      <Btn title="标签右侧" disabled={d} iconColor={I.ICON_COLORS.snap} onClick={() => props.onSnap('right')}><I.ISnapRight /></Btn>
      <Btn title="标签底部" disabled={d} iconColor={I.ICON_COLORS.snap} onClick={() => props.onSnap('bottom')}><I.ISnapBottom /></Btn>
    </div>
  )
}

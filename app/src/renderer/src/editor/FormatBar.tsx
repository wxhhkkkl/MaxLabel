import { useRef, useState } from 'react'
import type { BarcodeObj, LabelObject, TextObj } from '../types'
import * as I from './icons'
import FontSizeInput from './FontSizeInput'
import { COMMON_FONT_SIZE_PRESETS } from './fontSizePt'
import { useI18n } from '../features/i18n/useI18n'
import { useSystemFonts } from '../features/fonts/useSystemFonts'
import { localizeToolbarLabel } from '../../../shared/i18n/toolbar.en-US'
import { localizeMenuLabel } from '../../../shared/i18n/menu.en-US'
import type { CommandSet } from '../../../shared/domain/printer'
import { printerFontDisplayFamily, printerFontLabel, printerFontOptions } from '../features/object-properties/fontCategories'
import { effectiveTextAlign, textDockForAlign } from '../features/object-properties/textAlignment'

/**
 * 格式栏（对标 原版 格式栏）：
 * 字体名称 / 字号 / 粗体 / 斜体 / 下划线 / 反白 / 颜色 / 文字停靠（居左/居中/居右/撑满）/ 组合 / 取消组合 / 属性
 */

interface Props {
  obj: LabelObject | null
  onPatch: (patch: Partial<LabelObject>) => void
  onGroup: () => void
  onUngroup: () => void
  onProps: () => void
  canGroup?: boolean
  canUngroup?: boolean
  /** 当前选定打印机的驱动与品牌：决定字体下拉底部列出的打印机字体。 */
  printerDriver?: CommandSet
  printerBrand?: string
  /** 格式栏末尾的元素位置锁定快捷按钮。 */
  lockControl?: { locked: boolean; disabled: boolean; onToggle: () => void }
}

/** 常见字号（磅）；存储模型为毫米：mm = pt × 25.4/72 */
export const PT_TO_MM = 25.4 / 72
export const MM_TO_PT = 72 / 25.4

function Btn({ title, testId, onClick, active, disabled, iconColor, children }: { title: string; testId?: string; onClick: () => void; active?: boolean; disabled?: boolean; iconColor?: string; children: React.ReactNode }) {
  const { language } = useI18n()
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={localizeToolbarLabel(title, language)}
      data-testid={testId}
      data-active={active ? 'true' : undefined}
      style={{
        width: 28,
        height: 28,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: 5,
        border: active ? '1px solid #9DC3E0' : '1px solid transparent',
        background: active ? '#EAF3FB' : 'transparent',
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

export default function FormatBar({ obj, onPatch, onGroup, onUngroup, onProps, canGroup = false, canUngroup = false, printerDriver, printerBrand, lockControl }: Props) {
  const { language } = useI18n()
  const fonts = useSystemFonts()
  const [openColor, setOpenColor] = useState(false)
  const [openBg, setOpenBg] = useState(false)
  const colorWrapRef = useRef<HTMLDivElement>(null)
  const isText = obj?.type === 'text'
  const isBarcode = obj?.type === 'barcode'
  const isTextLike = isText || isBarcode
  const isGroup = obj?.type === 'group'
  const text = isText ? (obj as TextObj) : null
  // 条码的人读文字与文字对象共用同一组样式字段；未显式设置时按渲染默认值 8pt / Arial 显示。
  const barcode = isBarcode ? (obj as BarcodeObj) : null
  const style = text ?? barcode
  const fontSizeMm = style?.fontSize ?? (barcode ? (8 * 25.4) / 72 : undefined)
  const fontFamily = style?.fontFamily ?? (barcode ? 'Arial' : '')
  const printerFonts = printerFontOptions(printerDriver, printerBrand)
  const selectedPrinterFont = style?.printerFont
  const selectedFontValue = selectedPrinterFont ? `printer:${selectedPrinterFont}` : fontFamily
  const printerFontOptionLabel = (font: string) => printerFontLabel(font, printerDriver, printerBrand) ?? font
  // 毫米以两位小数存储（mmOf），换算回磅会带残差；显示格式由 FontSizeInput 统一收口
  // （取「换算回毫米仍是同一个存储值」的最短小数，13 显示 13、7.88 不被抹成 7.9）。
  const pt = fontSizeMm ? fontSizeMm * MM_TO_PT : 0
  // 条码没有 align 字段，人读文字的对齐存在 barcodeOptions.humanAlign（默认居中）。
  const align = text ? effectiveTextAlign(text.align ?? 'center', text.textDock) : (barcode?.barcodeOptions?.humanAlign ?? 'center')
  const mmOf = (p: number) => Math.round(p * PT_TO_MM * 100) / 100

  const apply = (patch: Partial<LabelObject>) => {
    if (obj) onPatch(patch)
  }
  const applyAlign = (value: 'left' | 'center' | 'right' | 'justify') => {
    if (text) apply({ align: value, textDock: textDockForAlign(value) } as Partial<LabelObject>)
    // 只带 humanAlign：上层对每个条码各自合并 barcodeOptions，保留其余的码制选项。
    else if (barcode) apply({ barcodeOptions: { humanAlign: value } } as Partial<LabelObject>)
  }

  return (
    <div data-testid="format-bar" style={{ background: 'var(--app-bar-bg, #FFFFFF)', color: 'var(--app-bar-text, #1A1B1C)', borderBottom: '1px solid #E4E3DD', padding: '3px 8px', display: 'flex', gap: 2, alignItems: 'center', flexWrap: 'wrap', boxSizing: 'border-box', userSelect: 'none' }}>
      {/* 原版格式栏只有图标与控件，行首没有文字标题（真机 `parity/reference/labelshop/96-probe2.png`
          的工具栏左缘是点状握把 + 图标），故此处不排任何标题文字。 */}
      {/* 字体名称 */}
      <select
        value={selectedFontValue}
        disabled={!isTextLike}
        onChange={(e) => {
          const raw = e.target.value
          if (raw.startsWith('printer:')) {
            const value = raw.slice('printer:'.length)
            const display = printerFontDisplayFamily(value, printerDriver, printerBrand)
            apply({ printerFont: value || undefined, ...(display ? { fontFamily: display } : {}) } as never)
            return
          }
          apply({ fontFamily: raw, printerFont: undefined } as never)
        }}
        data-testid="format-font-family"
        title="字体"
        style={{ height: 26, fontSize: 12, border: '1px solid #D5D4CD', color: 'var(--app-bar-text, #1A1B1C)', borderRadius: 5, background: 'var(--app-bar-bg, #fff)', maxWidth: 130 }}
      >
        {!isTextLike && <option value="">—</option>}
        {/* 导入的 lsdx 可能带字体栈（如 `Arial, 宋体`），系统字体清单里没有，保留当前值避免下拉显示空白 */}
        {isTextLike && !selectedPrinterFont && fontFamily && !fonts.includes(fontFamily) && <option value={fontFamily}>{fontFamily}</option>}
        {fonts.map((f) => (
          <option key={f} value={f}>
            {f}
          </option>
        ))}
        {/* 最下方根据当前选定打印机追加固件字库；选中后写 printerFont 并同步模拟显示字体。 */}
        {isTextLike && (printerFonts.length > 0 || selectedPrinterFont) && (
          <optgroup label={localizeToolbarLabel('打印机字体', language)}>
            {selectedPrinterFont && !printerFonts.some((f) => f.toLowerCase() === selectedPrinterFont.toLowerCase()) && (
              <option value={`printer:${selectedPrinterFont}`}>{printerFontOptionLabel(selectedPrinterFont)}</option>
            )}
            {printerFonts.map((f) => (
              <option key={f} value={`printer:${f}`}>
                {printerFontOptionLabel(f)}
              </option>
            ))}
          </optgroup>
        )}
      </select>
      {/* 字号（磅，存储毫米）：档位只作候选，可输入任意磅值（导入的 lsdx 会是 13 / 7.88 这类值） */}
      <FontSizeInput
        key={style?.id ?? 'none'}
        pt={pt}
        presets={COMMON_FONT_SIZE_PRESETS}
        empty={!isTextLike}
        disabled={!isTextLike}
        onCommit={(value) => apply({ fontSize: mmOf(value) })}
        testId="format-font-size"
        title="字号"
        style={{ height: 26, fontSize: 12, border: '1px solid #D5D4CD', color: 'var(--app-bar-text, #1A1B1C)', borderRadius: 5, background: 'var(--app-bar-bg, #fff)', width: 58 }}
      />
      <Sep />
      {/* 粗体 / 斜体 / 下划线 / 反白 */}
      <Btn title="粗体" active={!!style?.bold} disabled={!isTextLike} iconColor={I.ICON_COLORS.format} onClick={() => style && apply({ bold: !style.bold })}>
        <I.IBold />
      </Btn>
      <Btn title="斜体" active={!!style?.italic} disabled={!isTextLike} iconColor={I.ICON_COLORS.format} onClick={() => style && apply({ italic: !style.italic })}>
        <I.IItalic />
      </Btn>
      <Btn title="下划线" active={!!style?.underline} disabled={!isTextLike} iconColor={I.ICON_COLORS.format} onClick={() => style && apply({ underline: !style.underline })}>
        <I.IUnderline />
      </Btn>
      <Btn title="反白" active={!!style?.reverse} disabled={!isTextLike} iconColor={I.ICON_COLORS.format} onClick={() => style && apply({ reverse: !style.reverse })}>
        <I.IReverse />
      </Btn>
      {/* 颜色 */}
      <div ref={colorWrapRef} style={{ position: 'relative', display: 'inline-flex' }}>
        <button
          type="button"
          disabled={!isTextLike}
          onClick={() => setOpenColor((v) => !v)}
          title="字体颜色"
          style={{
            width: 28,
            height: 28,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            borderRadius: 5,
            border: openColor ? '1px solid #9DC3E0' : '1px solid transparent',
            background: openColor ? '#EAF3FB' : 'transparent',
            cursor: isTextLike ? 'pointer' : 'not-allowed',
            color: isTextLike ? I.ICON_COLORS.formatColor : '#B9BCC2',
            opacity: isTextLike ? 1 : 0.45,
            padding: 0
          }}
        >
          <I.IColor />
        </button>
        {openColor && isTextLike && (
          <>
            <div style={{ position: 'fixed', inset: 0, zIndex: 40 }} onClick={() => setOpenColor(false)} />
            <div style={{ position: 'absolute', top: 32, left: 0, zIndex: 41, background: '#fff', border: '1px solid #E4E3DD', borderRadius: 8, padding: 8, boxShadow: '0 8px 24px rgba(0,0,0,0.14)' }}>
              <input
                type="color"
                value={style?.color ?? '#000000'}
                onChange={(e) => {
                  apply({ color: e.target.value })
                  setOpenColor(false)
                }}
                style={{ width: 96, height: 32, border: 'none', padding: 0, cursor: 'pointer' }}
              />
              <div style={{ fontSize: 11, color: '#6B7280', marginTop: 4 }}>{localizeToolbarLabel('当前：', language)}{style?.color ?? '#000000'}</div>
            </div>
          </>
        )}
      </div>
      {/* 背景颜色（原版格式栏"背景颜色"按钮） */}
      <div ref={colorWrapRef} style={{ position: 'relative', display: 'inline-flex' }}>
        <button
          type="button"
          disabled={!isText}
          onClick={() => setOpenBg((v) => !v)}
          title="背景颜色"
          style={{
            width: 28,
            height: 28,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            borderRadius: 5,
            border: openBg ? '1px solid #9DC3E0' : '1px solid transparent',
            background: openBg ? '#EAF3FB' : 'transparent',
            cursor: isText ? 'pointer' : 'not-allowed',
            color: isText ? I.ICON_COLORS.formatColor : '#B9BCC2',
            opacity: isText ? 1 : 0.45,
            padding: 0
          }}
        >
          <I.IColorBg />
        </button>
        {openBg && isText && (
          <>
            <div style={{ position: 'fixed', inset: 0, zIndex: 40 }} onClick={() => setOpenBg(false)} />
            <div style={{ position: 'absolute', top: 32, left: 0, zIndex: 41, background: '#fff', border: '1px solid #E4E3DD', borderRadius: 8, padding: 8, boxShadow: '0 8px 24px rgba(0,0,0,0.14)' }}>
              <input
                type="color"
                value={text?.backgroundColor ?? '#FFFFFF'}
                onChange={(e) => {
                  apply({ backgroundColor: e.target.value, backgroundTransparent: false })
                  setOpenBg(false)
                }}
                style={{ width: 96, height: 32, border: 'none', padding: 0, cursor: 'pointer' }}
              />
              <div style={{ fontSize: 11, color: '#6B7280', marginTop: 4 }}>{localizeToolbarLabel('当前：', language)}{text?.backgroundColor ?? localizeToolbarLabel('透明', language)}</div>
            </div>
          </>
        )}
      </div>
      <Sep />
      {/* 文字停靠 */}
      <Btn title="居左" active={align === 'left'} disabled={!isTextLike} iconColor={I.ICON_COLORS.align} onClick={() => applyAlign('left')}>
        <I.IAlignLeft />
      </Btn>
      <Btn title="居中" active={align === 'center'} disabled={!isTextLike} iconColor={I.ICON_COLORS.align} onClick={() => applyAlign('center')}>
        <I.IAlignCenter />
      </Btn>
      <Btn title="居右" active={align === 'right'} disabled={!isTextLike} iconColor={I.ICON_COLORS.align} onClick={() => applyAlign('right')}>
        <I.IAlignRight />
      </Btn>
      <Btn title="撑满（两端对齐）" active={align === 'justify'} disabled={!isTextLike} iconColor={I.ICON_COLORS.align} onClick={() => applyAlign('justify')}>
        <I.IAlignJustify />
      </Btn>
      <Sep />
      {/* 组合 / 取消组合 */}
      <Btn title="组合（将选中的多个对象组合为一个整体）" onClick={onGroup} disabled={!canGroup} iconColor={I.ICON_COLORS.center}>
        <I.IGroup />
      </Btn>
      <Btn title="取消组合" active={isGroup} onClick={onUngroup} disabled={!canUngroup} iconColor={I.ICON_COLORS.center}>
        <I.IUngroup />
      </Btn>
      <Sep />
      {/* 属性对话框 */}
      <Btn title="属性" testId="format-props" onClick={onProps} iconColor={I.ICON_COLORS.help}>
        <I.IProps />
      </Btn>
      {lockControl && (
        <>
          <Sep />
          <button
            type="button"
            data-testid="formatbar-lock"
            data-locked={lockControl.locked ? 'true' : 'false'}
            data-icon={lockControl.locked ? 'unlock' : 'lock'}
            aria-pressed={lockControl.locked}
            disabled={lockControl.disabled}
            title={`${localizeMenuLabel(lockControl.locked ? '解除锁定' : '位置锁定', language)} (Ctrl+L)`}
            onClick={lockControl.onToggle}
            style={{
              width: 28,
              height: 28,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              border: lockControl.locked ? '1px solid #9DC3E0' : '1px solid transparent',
              borderRadius: 5,
              background: lockControl.locked ? '#EAF3FB' : 'transparent',
              cursor: lockControl.disabled ? 'not-allowed' : 'pointer',
              padding: 0,
              opacity: lockControl.disabled ? 0.45 : 1
            }}
          >
            {lockControl.locked ? <I.IUnlock /> : <I.ILock />}
          </button>
        </>
      )}
    </div>
  )
}

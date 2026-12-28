import { useLayoutEffect, useRef } from 'react'
import { resolveObjectText, type Dataset, type TextObj } from '../../types'
import { layoutArcText } from '../../../../shared/print/arcText'
import { fitSingleLineJustify } from '../../../../shared/print/justifyText'
import { isSingleLineText, singleLineTextValue, verticalText } from '../../../../shared/domain/objects'
import type { CommandSet } from '../../../../shared/domain/printer'
import { PT_TO_MM } from '../../editor/fontSizePt'
import { lineHeightFactorForText } from '../../rendering/textMetrics'
import { printerFontPreviewStyle } from './printerFontPreview'

interface Props {
  text: TextObj
  previewPt: number | null
  frameMm: number
  heightMm: number
  datasets: Record<string, Dataset>
  recordIndex: number
  printerFont?: string
  driver?: CommandSet
  brand?: string
}

export default function TextFontSample({ text, previewPt, frameMm, heightMm, datasets, recordIndex, printerFont, driver, brand }: Props) {
  const mm = Math.max(0.1, previewPt === null ? text.fontSize : previewPt * PT_TO_MM)
  const natural = mm * 96 / 25.4
  const printer = printerFont ? printerFontPreviewStyle(printerFont, driver, natural, brand, false) : null
  const naturalPx = printer?.fontSizePx ?? natural
  // Bound the measurement surface for very large fonts, then account for
  // this reduction when displaying the combined preview scale.
  const px = Math.min(256, naturalPx)
  const pxPerMm = (96 / 25.4) * px / naturalPx
  const family = printer?.fontFamily ?? text.fontFamily
  let scale = (text.fontWidthScale ?? 1) * (printer?.scaleX ?? 1)
  const decoration = [text.underline && 'underline', text.strikeout && 'line-through'].filter(Boolean).join(' ')
  const raw = resolveObjectText(text, {
    labelIndex: 1, recordIndex, copy: 1, count: 1, totalLabels: 1, title: '', printerName: '',
    datasets, activeDataset: Object.keys(datasets)[0], sharedVars: {}, keyboardValues: {},
    previewKeyboard: true, allowScript: false
  }).slice(0, 512) || '1234567890 Abc 标签'
  const content = (isSingleLineText(text) ? singleLineTextValue(raw) : raw) || '1234567890 Abc 标签'
  const align = text.align === 'justify' && text.textDock && text.textDock !== 'both' ? text.textDock : text.align
  const multiline = text.textType === 'multi' && !text.vertical
  const circular = text.arc || text.textType === 'circle'
  const justify = text.align === 'justify' && !multiline && !text.vertical
  const frame = (text.lineWidth ?? frameMm) * pxPerMm
  let spacing = (text.charSpacing ?? 0) * pxPerMm
  let arcScale = 1
  let arc: React.ReactElement | null = null
  if (circular || justify) {
    const ctx = document.createElement('canvas').getContext('2d')
    if (ctx) {
      ctx.font = [text.italic ? 'italic' : 'normal', text.bold ? 'bold' : 'normal', px + 'px', family].join(' ')
      const chars = Array.from(content)
      if (circular) {
        const widthsPx = chars.map(char => ctx.measureText(char).width * scale)
        const { placements } = layoutArcText({
          widthsPx, heightPx: px, gapPx: spacing, extentDeg: text.arcExtent,
          angleDeg: text.arcAngle, radiusPx: (text.arcRadius ?? 0) * pxPerMm, direction: text.arcDir
        })
        // Fit the occupied arc, not an entire circle for a short segment.
        const xs = placements.map(p => p.xPx)
        const ys = placements.map(p => p.yPx)
        const padding = Math.max(px, ...widthsPx) * 0.8
        const x = Math.min(...xs) - padding
        const y = Math.min(...ys) - padding
        const width = Math.max(...xs) + padding - x
        const height = Math.max(...ys) + padding - y
        const fit = Math.min(1, 4096 / Math.max(width, height))
        arcScale = fit
        arc = (
          <svg data-testid="text-font-arc" viewBox={[x, y, width, height].join(' ')}
            width={width * fit} height={height * fit} style={{ display: 'block', margin: 'auto', letterSpacing: 0 }}>
            {placements.map((p, i) => (
              <text key={i} textAnchor="middle" dominantBaseline="central" fill="currentColor"
                textDecoration={decoration || 'none'}
                transform={`translate(${p.xPx} ${p.yPx}) rotate(${p.angleDeg + 90 + (text.arcTextDir === 'in' ? 180 : 0)}) scale(${scale} 1)`}>
                {chars[i]}
              </text>
            ))}
          </svg>
        )
      } else {
        const fitted = fitSingleLineJustify({
          naturalWidthPx: ctx.measureText(content).width + spacing * (chars.length - 1),
          frameWidthPx: frame, scaleX: scale, charSpacingPermille: 1000 * spacing / px,
          fontSizePx: px, charCount: chars.length, dock: text.textDock ?? 'both'
        })
        spacing = fitted.charSpacingPermille * px / 1000
        scale = fitted.scaleX
      }
    }
  }

  const viewport = useRef<HTMLDivElement>(null)
  const artwork = useRef<HTMLDivElement>(null)
  const percentage = useRef<HTMLOutputElement>(null)
  useLayoutEffect(() => {
    const box = viewport.current!
    const item = artwork.current!
    const indicator = percentage.current!
    const fit = () => {
      // offset/scroll dimensions are independent of the previous CSS transform.
      const stretch = arc ? 1 : scale
      const width = Math.max(1, item.offsetWidth, item.scrollWidth) * stretch
      const height = Math.max(1, item.offsetHeight, item.scrollHeight)
      const ratio = Math.min(1, Math.max(1, box.clientWidth - 24) / width, Math.max(1, box.clientHeight - 12) / height)
      const free = box.clientWidth - width * ratio
      const x = arc || align === 'center' ? free / 2 : align === 'right' ? free - 12 : 12
      const y = (box.clientHeight - height * ratio) / 2
      item.style.transform = `translate(${x}px,${y}px) scale(${ratio * stretch},${ratio})`
      const percent = ratio * arcScale * px / naturalPx * 100
      indicator.value = percent < 0.1 ? '<0.1%' : Number(percent.toFixed(1)) + '%'
    }
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(box)
    observer.observe(item)
    return () => observer.disconnect()
  })

  return <>
    <output ref={percentage} data-testid="text-font-preview-ratio" style={{
      position: 'absolute', top: 9, right: 12, color: '#526174', background: '#EDF1F5',
      fontSize: 11, lineHeight: '18px', fontVariantNumeric: 'tabular-nums', padding: '0 7px', borderRadius: 4
    }} />
    <div
      ref={viewport}
      data-testid="text-font-sample"
      data-printer-font-preview={printer ? 'true' : undefined}
      style={{
        fontFamily: family, fontSize: px, fontWeight: text.bold ? 700 : 400,
        fontStyle: text.italic ? 'italic' : 'normal',
        lineHeight: text.lineSpacingMm === undefined ? text.lineSpacing ?? (text.vertical ? 1 : 1.16)
          : lineHeightFactorForText(family, naturalPx * 25.4 / 96, text.lineSpacingMm, text.bold, text.italic),
        letterSpacing: arc ? 0 : spacing,
        color: text.reverse ? '#fff' : text.color,
        background: text.reverse ? '#000' : text.backgroundTransparent ? 'transparent' : text.backgroundColor,
        textAlign: align, position: 'relative', width: '100%', minWidth: 0, height: 96,
        overflow: 'clip', contain: 'strict', borderRadius: 4,
        boxSizing: 'border-box', whiteSpace: multiline ? 'pre-wrap' : 'pre',
        ...(multiline ? {
          display: 'grid',
          alignItems: text.verticalAlign === 'bottom' ? 'end' : text.verticalAlign === 'middle' ? 'center' : 'start',
          justifyItems: align === 'justify' ? 'start' : align
        } : {})
      }}
    >
      <div ref={artwork} data-testid="text-font-artwork" style={{
        position: 'absolute', left: 0, top: 0, display: 'grid', width: 'max-content',
        transformOrigin: 'top left', alignItems: 'inherit', justifyItems: 'inherit',
        minHeight: multiline ? heightMm * pxPerMm : undefined,
        paddingBlock: arc ? 0 : '0.12em', paddingInline: !arc && text.italic ? '0.16em' : 0
      }}>
        {arc ?? <span style={{
          textDecorationLine: decoration || 'none',
          ...(multiline ? { width: frame / scale, overflowWrap: 'anywhere' } : {})
        }}>
          {text.vertical ? verticalText(content) : content}
        </span>}
      </div>
    </div>
  </>
}

import { useEffect } from 'react'
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react'
import { displayMfcCaption } from '../../../shared/mfcCaption'
import { useI18n } from '../features/i18n/useI18n'
import { localizePropertyLabel } from '../../../shared/i18n/property.en-US'
import { useDialogDrag } from '../features/shell/useDialogDrag'

interface Props {
  title: string
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
  width?: number
  /** Reserve a fixed content area for tabbed dialogs so changing tabs cannot move the window. */
  stableContentHeight?: number
  trapFocus?: boolean
  isolateKeys?: boolean
  testId?: string
}

export default function Modal({ title, onClose, children, footer, width = 580, stableContentHeight, trapFocus = false, isolateKeys = false, testId }: Props) {
  const { t } = useI18n()
  const drag = useDialogDrag()
  useEffect(() => {
    const panel = drag.panelRef.current
    if (!trapFocus || !panel) return
    const previous = document.activeElement
    panel.focus()
    return () => {
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus()
    }
  }, [trapFocus])

  const keepFocus = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (isolateKeys) {
      event.stopPropagation()
      if (event.key === 'Escape' && !event.nativeEvent.isComposing) onClose()
    }
    if (event.key !== 'Tab') return
    const panel = event.currentTarget
    const controls = Array.from(panel.querySelectorAll<HTMLElement>('button, input, select, textarea, a[href]'))
      .filter((element) => !element.matches(':disabled') && element.tabIndex >= 0 && element.getClientRects().length)
    const first = controls[0]
    const last = controls.at(-1)
    if (!first) return
    if (event.target === panel || event.target === (event.shiftKey ? first : last)) {
      event.preventDefault()
      const next = event.shiftKey ? last : first
      next?.focus()
    }
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div
      style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 200 }}
    >
      <div
        ref={drag.panelRef}
        role={trapFocus ? 'dialog' : undefined}
        aria-modal={trapFocus || undefined}
        aria-label={trapFocus ? title : undefined}
        tabIndex={trapFocus ? -1 : undefined}
        onKeyDown={trapFocus ? keepFocus : undefined}
        data-testid={testId}
        style={{
          background: '#fff',
          borderRadius: 12,
          width,
          maxWidth: '94vw',
          maxHeight: '90vh',
          height: stableContentHeight ? `min(calc(${stableContentHeight}px + 120px), 90vh)` : undefined,
          // 外壳永不滚动：滚动只发生在下面那个内容区里，标题栏与底部按钮因此
          // 不会随内容一起被滚走（015 现场反馈）。
          overflow: 'hidden',
          boxShadow: '0 8px 40px rgba(0,0,0,0.3)',
          display: 'flex',
          flexDirection: 'column',
          ...drag.panelStyle
        }}
      >
        <div
          data-testid="modal-titlebar"
          {...drag.titleBarProps}
          style={{ display: 'flex', flex: '0 0 auto', alignItems: 'center', justifyContent: 'space-between', padding: '14px 18px', borderBottom: '1px solid #E4E3DD', ...drag.titleBarStyle }}
        >
          <div data-testid="modal-title" style={{ fontSize: 15, fontWeight: 600 }}>{title}</div>
          <button
            type="button"
            onClick={onClose}
            style={{ border: 'none', background: 'none', fontSize: 20, color: '#6B7280', cursor: 'pointer', width: 32, height: 32, borderRadius: 6 }}
            aria-label={t('common.close')}
          >
            ×
          </button>
        </div>
        <div style={{
          boxSizing: 'border-box',
          minHeight: 0,
          flex: '1 1 auto',
          overflowY: 'auto',
          padding: 18,
          ...(stableContentHeight ? { height: `min(${stableContentHeight}px, calc(90vh - 120px))`, flex: '0 1 auto' } : {})
        }}>
          {children}
        </div>
        {footer && <div style={{ padding: '12px 18px', borderTop: '1px solid #E4E3DD', display: 'flex', flex: '0 0 auto', justifyContent: 'flex-end', gap: 8 }}>{footer}</div>}
      </div>
    </div>
  )
}

/**
 * 页签条吸顶样式：内容区是唯一的滚动容器，页签条必须留在原位不动。
 *
 * 负 margin 抵消内容区的 18px 内边距——否则滚动时内容会从页签条上方的
 * 缝隙里露出来。各对话框在它之上追加自己的 `gap` / `borderBottom`。
 */
export const stickyTabBarStyle: CSSProperties = {
  position: 'sticky',
  top: -18,
  zIndex: 3,
  margin: '-18px -18px 12px',
  padding: '18px 18px 0',
  background: '#fff'
}

/** Overlap tab panes in one grid cell. Hidden panes still size the grid, so the
 * dialog keeps the dimensions of the largest tab while the active tab changes. */
export function TabPanels({ children }: { children: ReactNode }) {
  return <div style={{ display: 'grid', gridTemplateAreas: '"tab-panel"' }}>{children}</div>
}

export function TabPanel({ active, children, testId }: { active: boolean; children: ReactNode; testId?: string }) {
  return (
    <div data-testid={testId} aria-hidden={!active} style={{ gridArea: 'tab-panel', minWidth: 0, visibility: active ? 'visible' : 'hidden' }}>
      {children}
    </div>
  )
}

export function FormField({ label, children, hint, inline = false }: { label: string; children: ReactNode; hint?: string; inline?: boolean }) {
  // 标签原文照抄真机**控件树 dump**，而 dump 里带 MFC 加速键标记 `(&X)`——
  // 真机屏幕上 `&` 不显示（DIFF-83），所以这里统一走 displayMfcCaption。
  // 英文标签同样保留 `(&X)`，先本地化再剥掉加速键标记。
  const { language } = useI18n()
  const labelText = displayMfcCaption(localizePropertyLabel(label, language))
  if (inline) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
          <label style={{ fontSize: 12, color: '#4B5563', flex: '0 0 auto', whiteSpace: 'nowrap' }}>{labelText}</label>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flex: 1, minWidth: 0 }}>{children}</div>
        </div>
        {hint && <div style={{ fontSize: 11, color: '#9CA3AF' }}>{localizePropertyLabel(hint, language)}</div>}
      </div>
    )
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <label style={{ fontSize: 12, color: '#4B5563' }}>{labelText}</label>
      {children}
      {hint && <div style={{ fontSize: 11, color: '#9CA3AF' }}>{localizePropertyLabel(hint, language)}</div>}
    </div>
  )
}

export const selStyle: CSSProperties = {
  padding: '6px 8px',
  border: '1px solid #D5D4CD',
  borderRadius: 6,
  fontSize: 13,
  fontFamily: 'inherit',
  background: '#fff'
}

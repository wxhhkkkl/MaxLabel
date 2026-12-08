import { useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react'

interface DragState {
  pointerId: number
  startX: number
  startY: number
  baseX: number
  baseY: number
  headerHeight: number
}

export interface DialogDrag {
  panelRef: RefObject<HTMLDivElement>
  /** 加到弹窗面板 style 上：用 transform 表示拖动偏移。 */
  panelStyle: { transform?: string }
  /** 加到标题栏：pointer 事件 + 拖动光标。 */
  titleBarProps: {
    onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void
    onPointerMove: (event: ReactPointerEvent<HTMLElement>) => void
    onPointerUp: (event: ReactPointerEvent<HTMLElement>) => void
    onPointerCancel: (event: ReactPointerEvent<HTMLElement>) => void
    onLostPointerCapture: (event: ReactPointerEvent<HTMLElement>) => void
  }
  titleBarStyle: { cursor: 'move'; touchAction: 'none'; userSelect: 'none' }
}

/**
 * 设置类弹窗的标题栏拖动。
 *
 * - 只拖标题栏，窗口位置用 `transform: translate(...)` 表示；弹窗卸载后自动复位。
 * - 标题栏里的按钮/输入框不触发拖动。
 * - 拖动范围夹在视口内：横向不出视口，纵向至少保留标题栏高度可见，避免把窗口拖丢。
 */
export function useDialogDrag(): DialogDrag {
  const panelRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<DragState | null>(null)
  const [offset, setOffset] = useState({ x: 0, y: 0 })

  const onPointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0) return
    if ((event.target as HTMLElement).closest('button, input, select, textarea, a')) return
    const panel = panelRef.current
    if (!panel) return
    event.preventDefault()
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      baseX: offset.x,
      baseY: offset.y,
      headerHeight: Math.max(24, Math.round(event.currentTarget.getBoundingClientRect().height) || 38)
    }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  const onPointerMove = (event: ReactPointerEvent<HTMLElement>) => {
    const drag = dragRef.current
    const panel = panelRef.current
    if (!drag || !panel || drag.pointerId !== event.pointerId) return
    // getBoundingClientRect 已包含当前偏移，先还原成未偏移的基准框再夹取。
    const rect = panel.getBoundingClientRect()
    const baseLeft = rect.left - offset.x
    const baseTop = rect.top - offset.y
    const nextX = drag.baseX + event.clientX - drag.startX
    const nextY = drag.baseY + event.clientY - drag.startY
    setOffset({
      x: Math.min(Math.max(nextX, -baseLeft), Math.max(-baseLeft, window.innerWidth - rect.width - baseLeft)),
      y: Math.min(Math.max(nextY, -baseTop), Math.max(-baseTop, window.innerHeight - drag.headerHeight - baseTop))
    })
  }

  const onPointerUp = (event: ReactPointerEvent<HTMLElement>) => {
    if (dragRef.current?.pointerId !== event.pointerId) return
    dragRef.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
  }

  return {
    panelRef,
    panelStyle: { transform: offset.x || offset.y ? `translate(${offset.x}px, ${offset.y}px)` : undefined },
    titleBarProps: {
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerCancel: onPointerUp,
      onLostPointerCapture: onPointerUp
    },
    titleBarStyle: { cursor: 'move', touchAction: 'none', userSelect: 'none' }
  }
}

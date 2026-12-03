import { useEffect, useRef } from 'react'
import { handleAppShortcut, type AppShortcutActions } from './shortcutHandler'

export type { AppShortcutActions } from './shortcutHandler'

/** 原版 6.37 快捷键的唯一绑定入口。菜单和工具栏应调用同一 actions。 */
export function useAppShortcuts(actions: AppShortcutActions, suspended = false): void {
  const actionsRef = useRef(actions)
  const suspendedRef = useRef(suspended)
  actionsRef.current = actions
  suspendedRef.current = suspended
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (suspendedRef.current) return
      handleAppShortcut(event, actionsRef.current)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])
}

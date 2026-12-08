import { useEffect } from 'react'

function isNumberInput(target: EventTarget | null): target is HTMLInputElement {
  return target instanceof HTMLInputElement && target.type === 'number'
}

/** 删除空格、单独负号、小数点等编辑中间态；这些值不应立刻写回数字模型。 */
function isIncomplete(input: HTMLInputElement): boolean {
  if (input.validity.badInput) return true
  const value = input.value
  if (value === '' || value.endsWith('.')) return true
  return !Number.isFinite(Number(value))
}

/**
 * 全局数字输入草稿。
 *
 * 受控 `input[type=number]` 在用户清空或输入负号时会给 `''`/无效值；如果 onChange
 * 立刻 `Number(value) || 0`，输入框会被写回 0，导致无法删空，也输不进负号。
 * 在捕获阶段拦住这些中间态，不让 React 的 onChange 触发；失焦时恢复上一个有效值。
 */
export function useNumericInputDraft(): void {
  useEffect(() => {
    const lastValid = new WeakMap<HTMLInputElement, string>()

    const remember = (input: HTMLInputElement): void => {
      if (isIncomplete(input)) return
      lastValid.set(input, input.value)
      // React 可能把越界值夹紧后重写 input.value；等这一轮渲染结束再记一次，
      // 否则清空/失焦会恢复成夹紧前的旧值。
      setTimeout(() => {
        if (document.activeElement === input && !isIncomplete(input)) lastValid.set(input, input.value)
      }, 0)
    }

    const onFocus = (event: FocusEvent): void => {
      const input = event.target
      if (!isNumberInput(input)) return
      if (!isIncomplete(input)) lastValid.set(input, input.value)
    }

    const onInput = (event: Event): void => {
      const input = event.target
      if (!isNumberInput(input)) return
      if (isIncomplete(input)) {
        event.stopPropagation()
        return
      }
      remember(input)
    }

    const onBlur = (event: FocusEvent): void => {
      const input = event.target
      if (!isNumberInput(input)) return
      if (isIncomplete(input)) input.value = lastValid.get(input) ?? ''
      lastValid.delete(input)
    }

    const onKeyDown = (event: KeyboardEvent): void => {
      const input = event.target
      if (isNumberInput(input) && event.key === 'Enter') input.blur()
    }

    document.addEventListener('focusin', onFocus, true)
    document.addEventListener('input', onInput, true)
    document.addEventListener('focusout', onBlur, true)
    document.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('focusin', onFocus, true)
      document.removeEventListener('input', onInput, true)
      document.removeEventListener('focusout', onBlur, true)
      document.removeEventListener('keydown', onKeyDown, true)
    }
  }, [])
}

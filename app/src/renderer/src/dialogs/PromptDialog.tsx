import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useI18n } from '../features/i18n/useI18n'
import Modal from './Modal'

export interface PromptOptions {
  title: string
  defaultValue?: string
  testId?: string
  inputMode?: 'numeric' | 'text'
  validate?: (value: string) => string | undefined
}

interface Props extends PromptOptions {
  onOk: (value: string) => void
  onCancel: () => void
}

const btnBase: React.CSSProperties = { padding: '7px 16px', borderRadius: 7, border: '1px solid #D3D6DA', background: '#fff', color: '#1A1B1C', cursor: 'pointer', fontSize: 13, fontFamily: 'inherit' }
const btnPrimary: React.CSSProperties = { ...btnBase, border: '1px solid #2E6E93', background: '#2E6E93', color: '#fff' }

/** 应用内文本输入弹窗：替代 Electron 不支持的浏览器 prompt。 */
export default function PromptDialog({ title, defaultValue = '', testId = 'prompt-dialog', inputMode, validate, onOk, onCancel }: Props) {
  const { t } = useI18n()
  const [value, setValue] = useState(defaultValue)
  const error = validate?.(value)
  const submit = () => {
    if (!error) onOk(value)
  }
  const inputRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    // Modal 的 trapFocus 会把焦点移到面板；弹窗挂载后把焦点放回输入框并选中默认文本。
    inputRef.current?.focus()
    inputRef.current?.select()
  }, [])
  return createPortal(
    <Modal
      title={title}
      onClose={onCancel}
      width={420}
      trapFocus
      isolateKeys
      testId={testId}
      footer={
        <>
          <button type="button" data-testid="prompt-cancel" onClick={onCancel} style={btnBase}>{t('common.cancel')}</button>
          <button type="button" data-testid="prompt-ok" disabled={!!error} onClick={submit} style={error ? { ...btnPrimary, opacity: 0.5, cursor: 'not-allowed' } : btnPrimary}>{t('common.ok')}</button>
        </>
      }
    >
      <form onSubmit={(event) => { event.preventDefault(); submit() }}>
        <input
          ref={inputRef}
          data-testid="prompt-input"
          autoFocus
          aria-label={title}
          inputMode={inputMode}
          aria-invalid={!!error}
          aria-describedby={error ? 'prompt-error' : undefined}
          value={value}
          onChange={(event) => setValue(event.target.value)}
          style={{ width: '100%', padding: '8px 10px', border: '1px solid #D5D4CD', borderRadius: 6, fontSize: 13, fontFamily: 'inherit', boxSizing: 'border-box' }}
        />
        {error && <div id="prompt-error" role="alert" style={{ color: '#B42318', marginTop: 8 }}>{error}</div>}
      </form>
    </Modal>,
    document.body
  )
}

interface PendingPrompt {
  id: number
  options: PromptOptions
  finish: (value: string | null) => void
}

/**
 * 给组件用的文本输入入口：返回的 Promise 在用户确定/取消/关闭/Esc/Abort 时结算。
 * 取消、关闭和 Abort 都返回 null。
 */
export function usePromptDialog(): {
  prompt: (options: PromptOptions, signal?: AbortSignal) => Promise<string | null>
  dialog: ReactNode
} {
  const [pending, setPending] = useState<PendingPrompt | null>(null)
  const pendingRef = useRef<PendingPrompt | null>(null)
  const seqRef = useRef(0)

  const prompt = useCallback((options: PromptOptions, signal?: AbortSignal) => {
    return new Promise<string | null>((resolve) => {
      let settled = false
      const finish = (value: string | null) => {
        if (settled) return
        settled = true
        signal?.removeEventListener('abort', onAbort)
        if (pendingRef.current?.finish === finish) pendingRef.current = null
        setPending((current) => current?.finish === finish ? null : current)
        resolve(value)
      }
      const onAbort = () => finish(null)
      if (signal?.aborted) {
        resolve(null)
        return
      }
      signal?.addEventListener('abort', onAbort, { once: true })
      pendingRef.current?.finish(null)
      seqRef.current += 1
      const request: PendingPrompt = { id: seqRef.current, options, finish }
      pendingRef.current = request
      setPending(request)
    })
  }, [])

  const dialog = pending
    ? (
      <PromptDialog
        key={pending.id}
        {...pending.options}
        onOk={(value) => pending.finish(value)}
        onCancel={() => pending.finish(null)}
      />
    )
    : null

  return { prompt, dialog }
}

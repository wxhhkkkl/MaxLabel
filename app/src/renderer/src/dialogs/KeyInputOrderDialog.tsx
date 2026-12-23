import { useMemo, useState } from 'react'
import type { LabelDoc, LabelObject } from '../types'
import Modal from './Modal'
import { useI18n } from '../features/i18n/useI18n'
import { localizePropertyLabel } from '../../../shared/i18n/property.en-US'
import LText from '../features/i18n/LText'
import { compilePrintTemplate } from '../../../shared/print/scene'


interface Props {
  doc: LabelDoc
  onSave: (order: string[]) => void
  onClose: () => void
}

/** 收集所有键盘输入数据源（按对象顺序去重） */
export function collectKeyboardLabels(d: LabelDoc, print?: { includeSuppressed: boolean }): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  const walk = (arr: LabelObject[]) => {
    for (const o of arr) {
      if (o.type === 'group') {
        walk(o.children)
        continue
      }
      // 键盘输入数据源要收集；序列号的「初始值来源=键盘输入」也要收集——
      // 它的 `initialValueField` 就是原版那个「提示(P)」文字，打印时按这句话弹框取值。
      const collect = (s: import('../types').DataSource | undefined) => {
        if (!s) return
        if (print && s.kind === 'keyboard' && s.inputDevice === 'weigh') return
        const label = s.kind === 'keyboard'
          ? (s.label || '请输入')
          : s.kind === 'serial' && s.initialValueSource === 'keyboard'
            ? (s.initialValueField ?? '').trim()
            : ''
        if (label && !seen.has(label)) {
          seen.add(label)
          out.push(label)
        }
      }
      if ('source' in o) collect(o.source)
      // 附加数据源（子串）中的键盘输入也需收集
      const subs = ('subSources' in o ? (o as { subSources?: Array<import('../types').DataSource> }).subSources : undefined) ?? []
      for (const s of subs) collect(s)
    }
  }
  walk(print ? compilePrintTemplate(d, print) : d.objects)
  return out
}

/**
 * 键盘输入的「文字内容提示」(placeholder)：显示在打印面板/弹窗输入框的占位符里，
 * 打印结束后输入框清空会自然恢复显示。取值键仍是 source.label，提示文字不参与取值。
 */
export function collectKeyboardPlaceholders(d: LabelDoc, print?: { includeSuppressed: boolean }): Record<string, string> {
  const out: Record<string, string> = {}
  const walk = (arr: LabelObject[]) => {
    for (const o of arr) {
      if (o.type === 'group') {
        walk(o.children)
        continue
      }
      const collect = (s: import('../types').DataSource | undefined) => {
        if (!s || s.kind !== 'keyboard') return
        if (print && s.inputDevice === 'weigh') return
        const key = s.label || '请输入'
        const hint = (s.placeholder ?? '').trim()
        if (hint) out[key] = hint
      }
      if ('source' in o) collect(o.source)
      const subs = ('subSources' in o ? (o as { subSources?: Array<import('../types').DataSource> }).subSources : undefined) ?? []
      for (const s of subs) collect(s)
    }
  }
  walk(print ? compilePrintTemplate(d, print) : d.objects)
  return out
}

/** 收集「初始值来源=键盘输入」的序列号提示名 → 对应字符集（用于输入框内实时校验）。 */
export function collectKeyboardSerialCharsets(d: LabelDoc, print?: { includeSuppressed: boolean }): Record<string, string> {
  const out: Record<string, string> = {}
  const walk = (arr: LabelObject[]) => {
    for (const o of arr) {
      if (o.type === 'group') {
        walk(o.children)
        continue
      }
      const collect = (s: import('../types').DataSource | undefined) => {
        if (!s || s.kind !== 'serial' || s.initialValueSource !== 'keyboard') return
        const prompt = (s.initialValueField ?? '').trim()
        if (prompt) out[prompt] = s.charset && s.charset.length > 1 ? s.charset : '0123456789'
      }
      if ('source' in o) collect(o.source)
      const subs = ('subSources' in o ? (o as { subSources?: Array<import('../types').DataSource> }).subSources : undefined) ?? []
      for (const s of subs) collect(s)
    }
  }
  walk(print ? compilePrintTemplate(d, print) : d.objects)
  return out
}

/** 已保存的顺序优先，新发现的标签按文档顺序追加。 */
export function mergeKeyboardOrder(all: string[], saved: string[]): string[] {
  const rest = all.filter((label) => !saved.includes(label))
  return [...saved.filter((label) => all.includes(label)), ...rest]
}

/** 键盘输入变量顺序（编辑 → 键盘输入变量顺序） */
export default function KeyInputOrderDialog({ doc, onSave, onClose }: Props) {
  const { language } = useI18n()
  const L = (text: string) => localizePropertyLabel(text, language)
  const all = useMemo(() => collectKeyboardLabels(doc), [doc])
  const saved = doc.keyboardOrder ?? []
  const [order, setOrder] = useState<string[]>(() => mergeKeyboardOrder(all, saved))

  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir
    if (j < 0 || j >= order.length) return
    const next = [...order]
    ;[next[i], next[j]] = [next[j], next[i]]
    setOrder(next)
  }

  return (
    <Modal
      title={L('键盘输入变量顺序')}
      onClose={onClose}
      width={480}
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            style={{ padding: '7px 18px', borderRadius: 7, border: '1px solid #D5D4CD', background: '#fff', cursor: 'pointer', fontSize: 13, fontFamily: 'inherit' }}
          >
            取消
          </button>
          <button
            type="button"
            onClick={() => {
              onSave(order)
              onClose()
            }}
            style={{ padding: '7px 22px', borderRadius: 7, border: '1px solid #2E6E93', background: '#2E6E93', color: '#fff', cursor: 'pointer', fontSize: 13, fontFamily: 'inherit' }}
          >
            确定
          </button>
        </>
      }
    >
      {all.length === 0 ? (
        <div style={{ fontSize: 13, color: '#6B7280', padding: '30px 0', textAlign: 'center' }}><LText text="当前模板没有「键盘输入」数据源对象"/></div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ fontSize: 11, color: '#9CA3AF' }}><LText text="打印时按以下顺序弹出输入框（点按右侧箭头调整顺序）："/></div>
          {order.map((label, i) => (
            <div key={label} style={{ display: 'flex', alignItems: 'center', gap: 8, border: '1px solid #ECEBE6', borderRadius: 8, padding: '6px 8px', background: '#FAFAF7' }}>
              <span style={{ width: 22, height: 22, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', borderRadius: '50%', background: '#EAF3FB', color: '#2E6E93', fontSize: 12, fontWeight: 600 }}>{i + 1}</span>
              <span style={{ flex: 1, fontSize: 13, color: '#1A1B1C', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{label}</span>
              <button type="button" onClick={() => move(i, -1)} disabled={i === 0} title={L('上移')} style={{ border: '1px solid #D5D4CD', background: '#fff', width: 28, height: 28, borderRadius: 6, cursor: i === 0 ? 'not-allowed' : 'pointer', opacity: i === 0 ? 0.4 : 1, fontSize: 14 }}>↑</button>
              <button type="button" onClick={() => move(i, 1)} disabled={i === order.length - 1} title={L('下移')} style={{ border: '1px solid #D5D4CD', background: '#fff', width: 28, height: 28, borderRadius: 6, cursor: i === order.length - 1 ? 'not-allowed' : 'pointer', opacity: i === order.length - 1 ? 0.4 : 1, fontSize: 14 }}>↓</button>
            </div>
          ))}
        </div>
      )}
    </Modal>
  )
}

import { useI18n } from '../features/i18n/useI18n'
import { localizePropertyLabel } from '../../../shared/i18n/property.en-US'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { encryptedLength, type HanxinKey, type HanxinRequest } from '../../../shared/hanxin'
import type { BarcodeOptions } from '../types'
import { loadBwip, toBwipOptions } from '../editor/barcode'
import './hanxinKeys.css'

const keyLabel = (key: HanxinKey) => key.name + ' · ' + key.id
const message = (error: unknown) => error instanceof Error ? error.message : '密钥操作失败'

export function HanxinKeys({ onClose, initial = '', sample = '', onSelect }: {
  onClose: () => void
  initial?: string
  sample?: string
  onSelect?: (id: string) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const { language } = useI18n()
  const L = (label: string) => localizePropertyLabel(label, language)
  const [keys, setKeys] = useState<HanxinKey[]>([])
  const [id, setId] = useState(initial)
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [plain, setPlain] = useState(sample)
  const [scan, setScan] = useState('')
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const [test, setTest] = useState(false)

  async function run(req: HanxinRequest) {
    setBusy(true)
    setStatus('')
    try {
      if (req.action === 'decrypt') setPlain('')
      if (req.action === 'encrypt') setScan('')
      const result = await window.maxlabel.hanxin(req)
      if (result.cancelled) return
      if (result.error) throw new Error(result.error)
      if (result.keys) {
        setKeys(result.keys)
        if (req.action === 'create' || req.action === 'import') {
          setId(result.keys.at(-1)?.id ?? '')
          setName('')
          setStatus(req.action === 'create' ? L('密钥已生成，请及时导出备份。') : L('已导入密钥。'))
        } else if (req.action === 'export') setStatus(L('已导出加密备份。'))
        else if (!result.keys.some(k => k.id === id)) setId(result.keys[0]?.id ?? '')
      }
      if (req.action === 'encrypt') setScan(result.text ?? '')
      if (req.action === 'decrypt') { setPlain(result.text ?? ''); setStatus(L('验证通过，已解密。')) }
    } catch (error) { setStatus(message(error)) }
    finally {
      if (req.action === 'import' || req.action === 'export') setPassword('')
      setBusy(false)
    }
  }

  useEffect(() => {
    const node = dialog.current!
    node.showModal()
    void run({ action: 'list' })
    return () => node.close()
  }, [])

  return createPortal(<dialog className="hx-panel" ref={dialog} onCancel={e => { e.preventDefault(); if (!busy) onClose() }}
    onKeyDown={e => e.stopPropagation()} onClick={e => e.stopPropagation()} data-testid="hx-manager">
    <header>{L('汉信码密钥管理')}<button disabled={busy} aria-label={L('关闭')} onClick={onClose}>×</button></header>
    <nav>
      <button aria-pressed={!test} onClick={() => { setTest(false); setStatus('') }}>{L('本机密钥')}</button>
      <button aria-pressed={test} onClick={() => { setTest(true); setStatus(''); setPassword('') }}>{L('扫码与加解密测试')}</button>
    </nav>
    <fieldset disabled={busy}>
      <label>{L('当前密钥 · AES-256-GCM')}
        <select data-testid="hx-key" value={id} onChange={e => setId(e.target.value)}>
          {!keys.length && <option value="">{L('暂无密钥，请新建或导入')}</option>}
          {keys.map(k => <option key={k.id} value={k.id}>{keyLabel(k)}</option>)}
        </select>
      </label>
      {test ? <>
        <label>{L('扫码内容')}
          <textarea data-testid="hx-scan" rows={3} value={scan} placeholder={L('在此扫码或粘贴 ML1. 开头的密文，按回车解密')}
            onChange={e => { setScan(e.target.value); setStatus('') }}
            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); void run({ action: 'decrypt', text: scan }) } }} />
        </label>
        <div><button disabled={!scan.trim()} onClick={() => run({ action: 'decrypt', text: scan })}>{L('解密到下方')}</button>
          <button disabled={!id || !plain} onClick={() => run({ action: 'encrypt', text: plain, id })}>{L('加密到上方')}</button></div>
        <label>{L('明文')}
          <textarea data-testid="hx-plain" rows={3} value={plain} placeholder={L('输入测试内容或查看解密结果')}
            onChange={e => { setPlain(e.target.value); setStatus('') }} />
        </label>
        <small>{L('解密自动匹配密文中的密钥编号。测试内容不会写入模板。')}</small>
      </> : <>
        <label>{L('新建密钥')}
          <div><input data-testid="hx-name" maxLength={48} placeholder={L('输入名称，例如 生产线 A')} value={name} onChange={e => setName(e.target.value)} />
            <button disabled={!name.trim()} onClick={() => run({ action: 'create', name })}>{L('生成密钥')}</button></div>
        </label>
        <label>{L('备份密码')}
          <input type="password" autoComplete="new-password" value={password} maxLength={256} placeholder={L('导入或导出 .mlkey 文件时输入，至少 12 位')}
            onChange={e => setPassword(e.target.value)} />
        </label>
        <div><button disabled={password.length < 12} onClick={() => run({ action: 'import', password })}>{L('导入备份')}</button>
          <button disabled={!id || password.length < 12} onClick={() => run({ action: 'export', id, password })}>{L('导出当前密钥')}</button></div>
        <small>{L('密钥由当前系统账户保护。换电脑前请备份并妥善保管密码。更换密钥时请保留旧密钥，以便读取历史标签。')}</small>
      </>}
    </fieldset>
    <footer><span role="status">{busy ? L('处理中…') : status}</span>
      <button disabled={busy} onClick={onClose}>{L('关闭')}</button>
      {onSelect && <button className="hx-primary" disabled={busy || !id} onClick={() => { onSelect(id); onClose() }}>{L('使用此密钥')}</button>}
    </footer>
  </dialog>, document.body)
}

export function HanxinOptions({ options, change, sample, width, dpi }: {
  options: BarcodeOptions; change: (patch: Partial<BarcodeOptions>) => void; sample: string; width: number; dpi: number
}) {
  const { language } = useI18n()
  const L = (label: string) => localizePropertyLabel(label, language)
  const [keys, setKeys] = useState<HanxinKey[]>([])
  const [manager, setManager] = useState(false)
  const [hint, setHint] = useState('')
  const id = options.hanxinKeyId
  useEffect(() => {
    if (!manager) void window.maxlabel.hanxin({ action: 'list' }).then(r => setKeys(r.keys ?? [])).catch(() => setKeys([]))
  }, [manager])
  useEffect(() => {
    let active = true
    setHint('')
    if (!id || !sample) return
    const timer = setTimeout(async () => {
      try {
        const { text, error } = await window.maxlabel.hanxin({ action: 'encrypt', id, text: sample })
        if (!text) throw new Error(error || '无法加密')
        const bwip = await loadBwip()
        const [matrix] = bwip.raw({ ...toBwipOptions('hanxin', text, { barcodeOptions: options, bwipjs: bwip }), bcid: 'hanxin', text }) as Array<{pixx: number}>
        const dots = width * dpi / 25.4 / matrix.pixx
        if (active) setHint(matrix.pixx + ' × ' + matrix.pixx + L(' 模块') + (dots < 2 ? L('，每模块不足 2 点，建议放大码图并试扫') : ''))
      } catch (error) {
        if (active) setHint(message(error).includes('bwipp') ? L('当前版本容量不足，请选择自动版本或缩短内容') : message(error))
      }
    }, 180)
    return () => { active = false; clearTimeout(timer) }
  }, [id, options.eclevel, options.hanxinVersion, sample, width, dpi])
  return <div className="hx-options">
    <div><label><input type="checkbox" data-testid="hx-enable" checked={!!id} onChange={e => {
      if (e.target.checked && !keys.length) setManager(true)
      else change({ hanxinKeyId: e.target.checked ? keys[0].id : undefined })
    }} /> {L('启用数据加密')}</label>
      <button type="button" onClick={() => setManager(true)}>{L('密钥管理与测试…')}</button></div>
    {id && <>
      <select aria-label={L('加密密钥')} value={id} onChange={e => change({ hanxinKeyId: e.target.value })}>
        {!keys.some(k => k.id === id) && <option value={id}>{L('缺少密钥 · ')}{id}</option>}
        {keys.map(k => <option key={k.id} value={k.id}>{keyLabel(k)}</option>)}
      </select>
      <small>AES-256-GCM · {sample ? new TextEncoder().encode(sample).length + L(' 字节 → ') + encryptedLength(sample) + L(' 字符') : L('按每张标签的实际内容加密')} {hint}</small>
      <small>{L('只加密码内数据。模板和数据源中的原文仍可查看。')}</small>
    </>}
    {manager && <HanxinKeys initial={id} sample={sample} onClose={() => setManager(false)} onSelect={key => change({ hanxinKeyId: key })} />}
  </div>
}

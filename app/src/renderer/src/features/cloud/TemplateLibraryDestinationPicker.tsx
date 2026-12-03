import { useEffect, useMemo, useRef, useState } from 'react'
import type { AppOptions } from '../../dialogs/OptionsDialog'
import type { MallMember } from '../../../../shared/ipcContract'
import { useShareLibrary } from './useShareLibrary'
import LText from '../i18n/LText'
import { createTemplateDestination, destinationLabel, type TemplateLibraryDestination } from './templateDestination'

interface Props {
  options: AppOptions
  member: MallMember | null
  value?: TemplateLibraryDestination
  disabled?: boolean
  onChange: (destination: TemplateLibraryDestination) => void
}

const selectStyle: React.CSSProperties = {
  padding: '6px 8px', border: '1px solid #D5D4CD', borderRadius: 6, fontSize: 13, background: '#fff', color: '#1A1B1C'
}

/** 个人/企业模板库 + 文件夹选择；个人根目录用 null，企业必须具体文件夹。 */
export default function TemplateLibraryDestinationPicker({ options, member, value, disabled, onChange }: Props) {
  const [scope, setScope] = useState<1 | 2>(value?.scope ?? 1)
  const [folderId, setFolderId] = useState<number | null>(value?.folderId ?? null)
  const personal = useShareLibrary({ options, member, scope: 1, enabled: scope === 1 })
  const enterprise = useShareLibrary({ options, member, scope: 2, enabled: scope === 2 })
  const active = scope === 1 ? personal : enterprise
  const lastKey = useRef('')

  useEffect(() => {
    if (scope !== 2) return
    if (folderId != null && active.folders.some((folder) => folder.id === folderId)) return
    const first = active.folders[0]
    if (first) setFolderId(first.id)
  }, [scope, folderId, active.folders])

  const destination = useMemo(() => {
    const folderName = folderId == null ? undefined : active.folders.find((folder) => folder.id === folderId)?.name
    return createTemplateDestination(scope, folderId, destinationLabel(scope, folderName))
  }, [scope, folderId, active.folders])

  useEffect(() => {
    const key = `${destination.scope}:${destination.folderId ?? 'root'}`
    if (lastKey.current === key) return
    lastKey.current = key
    onChange(destination)
  }, [destination, onChange])

  const changeScope = (next: 1 | 2) => {
    setScope(next)
    setFolderId(next === 1 ? null : null)
  }

  return (
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
      <select
        data-testid="template-destination-scope"
        value={scope}
        disabled={disabled}
        onChange={(event) => changeScope(Number(event.target.value) === 2 ? 2 : 1)}
        style={selectStyle}
      >
        <option value={1}><LText text="个人模板库"/></option>
        <option value={2}><LText text="企业模板库"/></option>
      </select>
      <select
        data-testid="template-destination-folder"
        value={folderId ?? ''}
        disabled={disabled || active.loading || (scope === 2 && !active.overview?.enterprise?.seatActive)}
        onChange={(event) => setFolderId(event.target.value ? Number(event.target.value) : null)}
        style={selectStyle}
      >
        {scope === 1 && <option value=""><LText text="根目录"/></option>}
        {scope === 2 && active.folders.length === 0 && <option value=""><LText text="请选择企业文件夹"/></option>}
        {active.folders.map((folder) => (
          <option key={folder.id} value={folder.id}>{folder.name}</option>
        ))}
      </select>
      {active.error && <span style={{ fontSize: 12, color: '#B3261E' }}>{active.error}</span>}
      {scope === 2 && active.overview?.enterprise && !active.overview.enterprise.seatActive && (
        <span style={{ fontSize: 12, color: '#B3261E' }}><LText text="需要企业席位"/></span>
      )}
    </div>
  )
}

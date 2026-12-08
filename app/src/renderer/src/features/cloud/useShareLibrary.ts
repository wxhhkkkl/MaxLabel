import { useCallback, useEffect, useMemo, useState } from 'react'
import type { AppOptions } from '../../dialogs/OptionsDialog'
import type { MallMember, ShareContentItem, ShareFolderItem, ShareSpaceOverview } from '../../../../shared/ipcContract'
import {
  fetchShareFolders,
  fetchShareOverview,
  fetchShareTemplates,
  shareContext,
  type ShareLibraryScope
} from './shareLibrary'

interface Options {
  options: AppOptions
  member: MallMember | null
  scope: ShareLibraryScope
  folderId?: number | null
  pageNo?: number
  pageSize?: number
  enabled?: boolean
  includeContents?: boolean
}

export interface ShareLibraryState {
  overview: ShareSpaceOverview | null
  folders: ShareFolderItem[]
  items: ShareContentItem[]
  total: number
  loading: boolean
  error: string
  reload: () => void
}

export function useShareLibrary({
  options,
  member,
  scope,
  folderId,
  pageNo = 1,
  pageSize = 200,
  enabled = true,
  includeContents = true
}: Options): ShareLibraryState {
  const context = useMemo(() => shareContext(options), [options.mallBaseUrl, options.mallTenantId])
  const [overview, setOverview] = useState<ShareSpaceOverview | null>(null)
  const [folders, setFolders] = useState<ShareFolderItem[]>([])
  const [items, setItems] = useState<ShareContentItem[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  const reload = useCallback(() => setRevision((value) => value + 1), [])

  useEffect(() => {
    if (!enabled) {
      setOverview(null)
      setFolders([])
      setItems([])
      setTotal(0)
      setLoading(false)
      setError('')
      return
    }
    if (!options.mallBaseUrl || !member) {
      setOverview(null)
      setFolders([])
      setItems([])
      setTotal(0)
      setLoading(false)
      setError('')
      return
    }
    let live = true
    setLoading(true)
    setError('')
    void (async () => {
      try {
        // 先单独读取概览：即使文件夹/列表接口失败，也要保留企业席位/授权信息，
        // 不能把“列表失败”误显示成“企业模板库不可用”。
        const nextOverview = await fetchShareOverview(context)
        if (!live) return
        setOverview(nextOverview)
        const [foldersResult, pageResult] = await Promise.allSettled([
          fetchShareFolders(context, scope),
          includeContents ? fetchShareTemplates(context, scope, folderId, pageNo, pageSize) : Promise.resolve({ items: [], total: 0 })
        ])
        if (!live) return
        const errors: string[] = []
        if (foldersResult.status === 'fulfilled') setFolders(foldersResult.value)
        else errors.push(foldersResult.reason instanceof Error ? foldersResult.reason.message : String(foldersResult.reason))
        if (pageResult.status === 'fulfilled') {
          setItems(pageResult.value.items)
          setTotal(pageResult.value.total)
        } else {
          errors.push(pageResult.reason instanceof Error ? pageResult.reason.message : String(pageResult.reason))
        }
        setError(errors.join('；'))
      } catch (reason) {
        if (live) setError(reason instanceof Error ? reason.message : String(reason))
      } finally {
        if (live) setLoading(false)
      }
    })()
    return () => { live = false }
  }, [context, enabled, folderId, includeContents, member, options.mallBaseUrl, pageNo, pageSize, revision, scope])

  return { overview, folders, items, total, loading, error, reload }
}

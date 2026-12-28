import { useCallback, useMemo, useRef, useState, type SetStateAction } from 'react'
import type { MallContext } from '../../../../shared/ipcContract'
import type { LabelDoc } from '../../types'

export const WORKSPACE_START_KEY = 'start'

/** 从云空间打开模板时的来源；保存时用于询问是否覆盖云端。 */
export interface CloudOrigin {
  id: number
  scope: number
  folderId?: number | null
  name: string
  context: MallContext
  /** 当前会员是否有该企业模板的编辑权限；false 时进入元素级受限编辑。 */
  canEdit?: boolean
  pendingLsdxDeleteId?: number
}

import type { PrintRecordRange } from '../../../../shared/print/recordSelection'

export interface DocTab {
  key: string
  title: string
  doc: LabelDoc
  /** Local queue alias or fallback, never serialized into the template. */
  localPrinter?: { original: LabelDoc['printer']; resolved: LabelDoc['printer']; unavailable?: string }
  diskVersion?: string
  selectedId: string | null
  /** 当前活动图层（019）；缺省/null 时按默认图层处理 */
  activeLayerId?: string | null
  /** 打印数量：右侧停靠面板与 Ctrl+P 打印对话框共用同一个值。 */
  count: number
  /** 单签拷贝：右侧停靠面板与打印对话框共用同一个值。 */
  copies: number
  datasetName: string
  zoom: number
  zoomMode?: 'manual' | 'win' | 'w' | 'h'
  tool: string
  recordIdx: number
  startLabel: number
  /** 打印范围：全部记录或所选记录（仅内存标签页状态，不写入模板）。 */
  printRange?: PrintRecordRange
  printSelectedRecords?: string
  /** 当前文档对应的可覆盖保存路径；导入 原版 文件时为空。 */
  path?: string
  /** 云空间来源；有值时保存前询问是否覆盖云端模板。 */
  cloudOrigin?: CloudOrigin
  /** 本标签页的元素级编辑模式；企业编辑者另存本地后仍保留 full，本地重开由文档标记判定。 */
  elementEditMode?: import('../../../../shared/domain/elementEditPolicy').ElementEditMode
  /** 另存为时已导出的云图片：对象 id → 相对（或跨盘绝对）链接路径。运行期字段，不写入文档。 */
  cloudImageLinks?: Record<string, string>
  /** 自上次成功保存后是否发生过编辑。 */
  dirty: boolean
  /** 单调递增的编辑版本，用于防止异步保存覆盖更新后的 dirty 状态。 */
  revision: number
}

/**
 * 文档标签页、当前文档选择和文档更新的唯一状态入口。
 *
 * 启动时**没有**任何文档标签页——与原版一致（真机启动截图
 * `parity/reference/labelshop/92-00-startup.png`：标签页条上只有「起始页」一个页签，
 * 不存在空白模板页签）。新建标签模板由「文件 → 新建标签模板」(Ctrl+N) 或起始页左栏
 * 的「新建标签模板」链接产生，编号从 `新标签模板1` 起。
 */
export function useDocumentWorkspace() {
  const [tabs, setTabsState] = useState<DocTab[]>(() => [])
  const tabsRef = useRef(tabs)
  const setTabs = useCallback((value: SetStateAction<DocTab[]>) => {
    // Async save/close operations must observe a mutation immediately, even
    // before React commits its next render.
    const next = typeof value === 'function' ? value(tabsRef.current) : value
    tabsRef.current = next
    setTabsState(next)
  }, [])
  const [active, setActive] = useState<string>(WORKSPACE_START_KEY)
  const isStart = active === WORKSPACE_START_KEY
  const activeTab = useMemo(() => isStart ? undefined : tabs.find((tab) => tab.key === active), [tabs, active, isStart])

  const patchTab = useCallback((key: string, patch: (tab: DocTab) => DocTab) => {
    setTabs((current) => {
      const next = current.map((tab) => tab.key === key ? patch(tab) : tab)
      tabsRef.current = next
      return next
    })
  }, [setTabs])

  const patchDocument = useCallback((key: string, patch: (doc: LabelDoc) => LabelDoc) => {
    patchTab(key, (tab) => {
      const next = patch(tab.doc)
      return next === tab.doc ? tab : { ...tab, doc: next, dirty: true, revision: tab.revision + 1 }
    })
  }, [patchTab])

  const setActiveDoc = useCallback((patch: (doc: LabelDoc) => LabelDoc) => {
    patchTab(active, (tab) => {
      const next = patch(tab.doc)
      return next === tab.doc ? tab : { ...tab, doc: next, dirty: true, revision: tab.revision + 1 }
    })
  }, [active, patchTab])

  return { tabs, setTabs, tabsRef, active, setActive, activeTab, isStart, patchTab, patchDocument, setActiveDoc }
}

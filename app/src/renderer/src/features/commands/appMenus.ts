import type { LabelDoc } from '../../../../shared/domain'
import type { EntitlementState, FeatureKey } from '../../../../shared/domain/entitlement'
import type { Language } from '../../../../shared/i18n/types'
import { localizeMenuLabel } from '../../../../shared/i18n/menu.en-US'
import { translate } from '../../../../shared/i18n/translate'
import type { ModalKind } from '../shell/modalTypes'
import type { DocTab } from '../workspace/useDocumentWorkspace'
import type { MenuItem, MenuSection } from '../../editor/MenuBar'
import { editorAvailability } from '../editor/editorAvailability'
import { LABEL_FORMAT_SETTINGS_MODAL } from '../label-formats/templateGeometry'
import * as I from '../../editor/icons'
import * as M from '../../editor/menuIcons'

export type LabelRotation = 0 | 90 | 180 | 270
export type EditorTool = 'select' | 'barcode' | 'text' | 'line' | 'diagonal' | 'rect' | 'image' | 'data' | 'table'

export interface AppMenuContext {
  visible: boolean
  x: number
  y: number
  hasSelection: boolean
  selectionCount: number
}

export interface AppMenuDeps {
  language: Language
  isStart: boolean
  active: string
  openHanxinKeys?: () => void
  startKey: string
  activeTab?: DocTab
  selectedObj: boolean
  selectionCount: number
  /** 当前选中的对象是否全部处于位置锁定状态（决定菜单显示「位置锁定」还是「解除锁定」）。 */
  selectionLocked: boolean
  selectedGroup: boolean
  canUndo: boolean
  canRedo: boolean
  activeTool: EditorTool
  canPaste: boolean
  doc?: LabelDoc
  busy: boolean
  /** 当前授权状态：只读与版本功能限制的唯一来源。 */
  entitlement: EntitlementState
  /** 企业模板元素级受限编辑：只开放部分元素，结构性修改一律禁用。 */
  restricted?: boolean
  /** 当前模板编辑者可配置开放元素，且已选中单个对象。 */
  canConfigureOpenElement?: boolean
  selectedElementOpen?: boolean
  onToggleOpenElement?: () => void
  /** 版本受限时的升级入口（打开商城购买页）。 */
  onUpgrade: () => void
  /** 只读时的登录/续费入口。 */
  onReadOnlyHelp: () => void
  tabs: DocTab[]
  recents: Array<{ name: string; path?: string }>
  dbRecordCount: number
  labelRotation: LabelRotation
  appTheme: 'blue' | 'black' | 'silver' | 'aqua'
  showToolbar: boolean
  showFormatBar: boolean
  showAlignBar: boolean
  showStatusBar: boolean
  showPrintPanel: boolean
  showLayerPanel: boolean
  showProperties: boolean
  showObjectInfo: boolean
  contextMenu: AppMenuContext | null
  setModal: (modal: ModalKind) => void
  /** 帮助 → 查找更新版本：联网检查并如实回报结果（帮助 install_upgrade.html）。 */
  checkUpdate: () => void
  requestNew: () => void
  setActive: (key: string) => void
  setStatus: (message: string) => void
  setLabelRotation: (rotation: LabelRotation) => void
  toggleToolbar: () => void
  toggleFormatBar: () => void
  toggleAlignBar: () => void
  toggleStatusBar: () => void
  togglePrintPanel: () => void
  toggleLayerPanel: () => void
  toggleProperties: () => void
  toggleObjectInfo: () => void
  setAppTheme: (theme: AppMenuDeps['appTheme']) => void
  handleAlign: (mode: 'left' | 'right' | 'top' | 'bottom' | 'midV' | 'midH') => void
  handleCenter: (mode: 'h' | 'v') => void
  handleSnap: (mode: 'top' | 'left' | 'right' | 'bottom') => void
  handleSame: (mode: 'w' | 'h' | 'wh') => void
  handleDist: (mode: 'h' | 'v') => void
  handleRotate: (degree: 90 | 180 | 270) => void
  handleOrder: (mode: 'front' | 'forward' | 'backward' | 'back') => void
  handleTool: (tool: EditorTool) => void
  handleOpen: () => Promise<void>
  handleOpenRecent: (item: { name: string; path?: string }) => Promise<void>
  handleSave: () => Promise<void>
  handleSaveAs: () => Promise<void>
  handlePreview: () => Promise<void>
  handlePrint: (test: boolean) => void
  handleExportCommand: () => Promise<void>
  handleDeleteDb: () => void
  handleLogout: () => void
  handleDbRefresh: () => Promise<void>
  closeTab: (key: string) => Promise<void>
  closeOthers: (key: string) => Promise<void>
  closeAll: () => Promise<boolean>
  setRecord: (index: number) => void
  undo: () => void
  redo: () => void
  handleCut: () => void
  copySelected: () => void
  pasteClipboard: () => void
  selectAll: () => void
  deleteSelected: () => void
  handleGroup: () => void
  handleUngroup: () => void
  handleLockToggle: () => void
  zoomIn: () => void
  zoomOut: () => void
  fit: (mode: 'w' | 'h' | 'win') => void
  openCloud: () => void
  cloudSignedIn: boolean
}

/**
 * 查看 → 标签旋转。帮助 `menu_view.html`：「左旋90度 —— 向**左**旋转90度显示标签板面」、
 * 「右旋90度 —— 向**右**旋转90度显示标签板面」，即左旋为逆时针、右旋为顺时针。
 * 板面用 CSS `rotate(${labelRotation}deg)` 渲染，正角度在屏幕上就是顺时针
 * （`canvasCoordinates.clientToCanvasPoint` 用同一约定做逆变换），因此
 * 左旋 = 270、右旋 = 90。这与 `AlignBar` 对象旋转的口径一致（round-90 收口）。
 */
function rotationItems(deps: AppMenuDeps): MenuItem[] {
  return [
    { label: '正常显示', icon: M.Document, radio: deps.labelRotation === 0, action: () => deps.setLabelRotation(0) },
    { label: '左旋90度', icon: I.IRotateLeft, radio: deps.labelRotation === 270, action: () => deps.setLabelRotation(270) },
    { label: '右旋90度', icon: I.IRotateRight, radio: deps.labelRotation === 90, action: () => deps.setLabelRotation(90) },
    { label: '旋转180度', icon: I.IRotate180, radio: deps.labelRotation === 180, action: () => deps.setLabelRotation(180) }
  ]
}

/**
 * 对齐子菜单分成两段：
 * - 左/右/顶/底/垂直中齐/水平中齐 是「对象彼此之间」的对齐，帮助 `label_object_align_align.html`
 *   要求选中两个及以上对象，否则灰色；
 * - 居中与「相对于标签的位置」针对整个选区，一个对象即可。
 */
function alignmentItems(deps: AppMenuDeps, disabled: boolean, disabledAlign: boolean): MenuItem[] {
  return [
    { label: '左对齐', icon: I.IAlignL, action: () => deps.handleAlign('left'), disabled: disabledAlign },
    { label: '右对齐', icon: I.IAlignR, action: () => deps.handleAlign('right'), disabled: disabledAlign },
    { label: '顶对齐', icon: I.IAlignT, action: () => deps.handleAlign('top'), disabled: disabledAlign },
    { label: '底对齐', icon: I.IAlignB, action: () => deps.handleAlign('bottom'), disabled: disabledAlign },
    { label: '垂直中齐', icon: I.IAlignMidV, action: () => deps.handleAlign('midV'), disabled: disabledAlign },
    { label: '水平中齐', icon: I.IAlignMidH, action: () => deps.handleAlign('midH'), disabled: disabledAlign },
    { divider: true, label: '' },
    { label: '水平居中', icon: I.ICenterH, action: () => deps.handleCenter('h'), disabled },
    { label: '垂直居中', icon: I.ICenterV, action: () => deps.handleCenter('v'), disabled },
    { label: '标签顶部', icon: I.ISnapTop, action: () => deps.handleSnap('top'), disabled },
    { label: '标签左侧', icon: I.ISnapLeft, action: () => deps.handleSnap('left'), disabled },
    { label: '标签右侧', icon: I.ISnapRight, action: () => deps.handleSnap('right'), disabled },
    { label: '标签底部', icon: I.ISnapBottom, action: () => deps.handleSnap('bottom'), disabled }
  ]
}

function editorMenus(deps: AppMenuDeps): MenuSection[] {
  const availability = editorAvailability({
    isStart: deps.isStart,
    editable: deps.entitlement.editable,
    hasDatabase: Boolean(deps.doc && Object.keys(deps.doc.datasets ?? {}).length > 0),
    selectionCount: deps.selectionCount,
    selectedGroup: deps.selectedGroup
  })
  const noObj = !availability.hasSelection
  const hasDb = availability.hasDatabase
  const readOnly = !deps.entitlement.editable
  const lock = (item: MenuItem, reason: 'readonly' | 'feature'): MenuItem => ({
    ...item,
    disabled: true,
    locked: reason,
    onLocked: reason === 'feature' ? deps.onUpgrade : deps.onReadOnlyHelp
  })
  const edit = (item: MenuItem): MenuItem => readOnly ? lock(item, 'readonly') : item
  const restricted = deps.restricted === true
  const restrict = (item: MenuItem): MenuItem => restricted ? { ...item, disabled: true } : item
  const feature = (item: MenuItem, key: FeatureKey): MenuItem => deps.entitlement.features[key] ? item : lock(item, 'feature')
  const editFeature = (item: MenuItem, key: FeatureKey): MenuItem => readOnly ? lock(item, 'readonly') : feature(item, key)
  const alignChildren = alignmentItems(deps, noObj, !availability.canAlignObjects)
  // 帮助 label_object_align_size.html：命令名为「水平同宽 / 垂直同宽 / 水平垂直相同」，
  // 且「除非在标签中选择了两个或多个对象，否则这些选项多数是不可用的（灰色）」。
  const tooFewForSize = !availability.canSizeObjects
  const sizeChildren: MenuItem[] = [
    { label: '水平同宽', icon: I.ISameW, action: () => deps.handleSame('w'), disabled: tooFewForSize },
    { label: '垂直同宽', icon: I.ISameH, action: () => deps.handleSame('h'), disabled: tooFewForSize },
    { label: '水平垂直相同', icon: I.ISameWH, action: () => deps.handleSame('wh'), disabled: tooFewForSize }
  ]
  // 帮助 label_object_align_pos.html：「这个命令与对齐命令不同，对齐命令需要选定两个或多个
  // 对象，而这个命令至少需要选定三个对象」。
  const tooFewForDist = !availability.canDistribute
  const distChildren: MenuItem[] = [
    { label: '水平间距相同', icon: I.IDistH, action: () => deps.handleDist('h'), disabled: tooFewForDist },
    { label: '垂直间距相同', icon: I.IDistV, action: () => deps.handleDist('v'), disabled: tooFewForDist }
  ]
  const rotateChildren: MenuItem[] = [
    { label: '左旋90度', icon: I.IRotateLeft, action: () => deps.handleRotate(270), disabled: noObj },
    { label: '旋转180度', icon: I.IRotate180, action: () => deps.handleRotate(180), disabled: noObj },
    { label: '右旋90度', icon: I.IRotateRight, action: () => deps.handleRotate(90), disabled: noObj }
  ]
  const themeChildren: MenuItem[] = [
    { label: '蓝色样式(B)', icon: M.Blue, radio: deps.appTheme === 'blue', action: () => deps.setAppTheme('blue') },
    { label: '黑色样式(L)', icon: M.Black, radio: deps.appTheme === 'black', action: () => deps.setAppTheme('black') },
    { label: '银色样式(S)', icon: M.Silver, radio: deps.appTheme === 'silver', action: () => deps.setAppTheme('silver') },
    { label: '水绿色样式(A)', icon: M.Aqua, radio: deps.appTheme === 'aqua', action: () => deps.setAppTheme('aqua') }
  ]
  const windowItems: MenuItem[] = [
    { label: '1 启始页', icon: M.Home, checked: deps.active === deps.startKey, action: () => deps.setActive(deps.startKey) },
    ...deps.tabs.map((tab, index) => ({ label: `${index + 2} ${tab.title}`, icon: M.Document, checked: deps.active === tab.key, action: () => deps.setActive(tab.key) }))
  ]
  return [
    { title: '文件(F)', icon: I.IOpen, items: [
      edit({ label: '新建(N)', icon: I.INew, shortcut: 'Ctrl+N', action: deps.requestNew }),
      { label: '打开(O)...', icon: I.IOpen, shortcut: 'Ctrl+O', action: () => void deps.handleOpen() },
      { label: '关闭(C)', icon: M.Close, shortcut: 'Ctrl+W', action: () => { if (!deps.isStart) void deps.closeTab(deps.active) }, disabled: deps.isStart },
      edit({ label: '保存(S)', icon: I.ISave, shortcut: 'Ctrl+S', action: () => void deps.handleSave(), disabled: deps.isStart }),
      edit({ label: '另存为(A)...', icon: M.SaveAs, shortcut: 'Ctrl+Shift+S', action: () => void deps.handleSaveAs(), disabled: deps.isStart }),
      { divider: true, label: '' },
      { label: '打印(P)...', icon: I.IPrint, shortcut: 'Ctrl+P', action: () => deps.handlePrint(false), disabled: deps.isStart || deps.busy },
      { label: '打印预览(V)', icon: I.IPreview, action: () => void deps.handlePreview(), disabled: deps.isStart || deps.busy },
      { label: '导出打印机指令文件(E)', icon: M.Export, action: () => void deps.handleExportCommand(), disabled: deps.isStart || deps.busy },
      ...(deps.entitlement.features.cloudTemplates ? [{ label: '分享(T)...', icon: M.Export, action: () => deps.setModal('share'), disabled: deps.isStart || deps.busy }] : []),
      { divider: true, label: '' },
      restrict(edit({ label: '标签格式设置(L)...', icon: I.ILabelFormat, action: () => deps.setModal(LABEL_FORMAT_SETTINGS_MODAL), disabled: deps.isStart })),
      { label: '安装直连打印机(I)...', icon: I.IPrint, action: () => deps.setModal('printersMenu') },
      { divider: true, label: '' },
      ...(deps.recents.length
        ? [{ label: '最近的文件', icon: M.History, children: deps.recents.map((item) => ({ label: item.name, icon: M.Document, action: () => void deps.handleOpenRecent(item) })) }]
        : [{ label: '最近的文件', icon: M.History, disabled: true }]),
      { divider: true, label: '' },
      { label: '退出(X)', icon: M.Exit, action: () => { void deps.closeAll().then((closed) => { if (closed) void window.maxlabel.closeWindow() }) } }
    ] },
    { title: '编辑(E)', icon: M.Keyboard, items: [
      { label: '撤销(U)', icon: I.IUndo, shortcut: 'Ctrl+Z', action: deps.undo, disabled: deps.isStart || !deps.canUndo },
      { label: '恢复(R)', icon: I.IRedo, shortcut: 'Ctrl+Y', action: deps.redo, disabled: deps.isStart || !deps.canRedo },
      { divider: true, label: '' },
      restrict(edit({ label: '剪切(T)', icon: I.ICut, shortcut: 'Shift+Delete', action: deps.handleCut, disabled: noObj })),
      { label: '复制(C)', icon: I.ICopy, shortcut: 'Ctrl+C', action: deps.copySelected, disabled: noObj },
      restrict(edit({ label: '粘贴(P)', icon: I.IPaste, shortcut: 'Ctrl+V', action: deps.pasteClipboard, disabled: deps.isStart || !deps.canPaste })),
      { label: '全选(A)', icon: M.SelectAll, shortcut: 'Ctrl+A', action: deps.selectAll, disabled: deps.isStart },
      restrict(edit({ label: '删除(D)', icon: I.IDelete, shortcut: 'Delete', action: deps.deleteSelected, disabled: noObj })),
      { divider: true, label: '' },
      restrict(edit({ label: '键盘输入变量顺序(Q)', icon: M.Keyboard, action: () => deps.setModal('keyorder'), disabled: deps.isStart })),
      edit({ label: '属性', icon: I.IProps, shortcut: 'Alt+Enter', action: () => (deps.selectedObj ? deps.setModal('props') : deps.setStatus(translate(deps.language, 'status.selectObjectFirst'))), disabled: deps.isStart })
    ] },
    { title: '查看(V)', icon: I.IPreview, items: [
      { label: '工具栏(T)', icon: M.Tools, checked: deps.showToolbar, action: deps.toggleToolbar },
      { label: '格式栏(F)', icon: I.IBold, checked: deps.showFormatBar, action: deps.toggleFormatBar },
      { label: '对齐栏(A)', icon: I.IAlignL, checked: deps.showAlignBar, action: deps.toggleAlignBar },
      { label: '状态栏(S)', icon: M.Status, checked: deps.showStatusBar, action: deps.toggleStatusBar },
      { divider: true, label: '' },
      // 菜单项与顺序照抄 menu_view.html：显示启始页 / 显示打印窗体 / 打印历史记录 / 显示对象信息。
      // 「显示图层窗体」是复刻版自造项，原版菜单没有，故不在此列出（图层窗体本身保留为等价替代）。
      { label: '显示图层窗体', icon: M.Layers, checked: deps.showLayerPanel, action: deps.toggleLayerPanel },
      { label: '常用属性', icon: I.IProps, checked: deps.showProperties, action: deps.toggleProperties },
      { label: '显示启始页(M)', icon: M.Home, action: () => deps.setActive(deps.startKey) },
      { label: '显示打印窗体(P)', icon: I.IPrint, checked: deps.showPrintPanel, action: deps.togglePrintPanel },
      feature({ label: '打印历史记录', icon: M.History, action: () => deps.setModal('history') }, 'printHistory'),
      { divider: true, label: '' },
      { label: '显示对象信息(R)', icon: M.Info, shortcut: 'Ctrl+R', checked: deps.showObjectInfo, action: deps.toggleObjectInfo },
      { divider: true, label: '' },
      { label: '适应宽度', icon: I.IFitWidth, action: () => deps.fit('w'), disabled: deps.isStart },
      { label: '适应高度', icon: I.IFitHeight, action: () => deps.fit('h'), disabled: deps.isStart },
      { label: '撑满窗口(W)', icon: I.IFitWindow, shortcut: 'Ctrl+Alt+0', action: () => deps.fit('win'), disabled: deps.isStart },
      { label: '放大(I)', icon: I.IZoomIn, shortcut: 'Ctrl+=', action: deps.zoomIn, disabled: deps.isStart },
      { label: '缩小(O)', icon: I.IZoomOut, shortcut: 'Ctrl+-', action: deps.zoomOut, disabled: deps.isStart },
      { divider: true, label: '' },
      edit({ label: '标签旋转', icon: I.IRotateRight, children: rotationItems(deps) })
    ] },
    { title: '工具(T)', icon: M.Tools, items: [
      // 前九项按真机实测顺序（并排图 parity/review/cmp-menu-tool-r162.png，左＝真机 r156 弹菜单实拍
      // `parity/reference/labelshop/r162-menu-03-tool.png`）：选取 → 条码 → 文字 → 线条 → 斜线 → 矩形 →
      // 图片 → 数据(D) → 表格(G)。**真机是「数据」在「表格」之前**，复刻版原先按帮助 `menu_tools.html`
      // 写成「表格」在前，已按真机改正（DIFF-65）。
      // `RFID` 已按 DIFF-65 从本菜单**移除**：真机 exe 的**菜单资源**里 `工具(&T)` 段逐字为
      // `选取(&S) | 条码(&B) | 文字(&T) | 线条(&L) | 斜线(&L) | 矩形(&R) | 图片(&P) | 数据(&D) | 表格(&G) |
      //  放大(&I) | 缩小(&O) | 适应宽度 | 适应高度 | 适合窗口(&W)` —— **没有 RFID**；
      // 与真机弹菜单实拍 `parity/reference/labelshop/r162-menu-03-tool.png` 一致。
      // 复刻版的 RFID 能力**没有丢**：对象类型 / 属性页 / 图层 / 打印链路全部保留，
      // 创建入口仍在主工具栏的 RFID 按钮（`Toolbar.tsx` OBJECT_TOOLS），只是不再占据真机没有的菜单项。
      ...([
        ['select', I.ISelect, '选取(S)'], ['barcode', I.IBarcode, '条码(B)'], ['text', I.IText, '文字(T)'], ['line', I.ILine, '线条(L)'],
        ['diagonal', I.IDiagonal, '斜线(L)'], ['rect', I.IRect, '矩形(R)'], ['image', I.IImage, '图片(P)'], ['data', I.IData, '数据(D)'],
        ['table', I.ITable, '表格(G)']
      ] as Array<[EditorTool, MenuItem['icon'], string]>).map(([tool, icon, label]) => ({
        label, icon,
        action: () => deps.handleTool(tool),
        active: deps.activeTool === tool,
        disabled: deps.isStart || (!deps.entitlement.editable && tool !== 'select') || (restricted && tool !== 'select'),
        ...(!deps.entitlement.editable && tool !== 'select' ? { locked: 'readonly' as const } : {})
      })),
      { divider: true, label: '' },
      { label: '汉信码密钥管理…', icon: I.IBarcode, action: () => deps.openHanxinKeys?.() },
      { label: '放大(I)', icon: I.IZoomIn, action: deps.zoomIn, disabled: deps.isStart },
      { label: '缩小(O)', icon: I.IZoomOut, shortcut: 'Ctrl+-', action: deps.zoomOut, disabled: deps.isStart },
      { label: '适应宽度', icon: I.IFitWidth, action: () => deps.fit('w'), disabled: deps.isStart },
      { label: '适应高度', icon: I.IFitHeight, action: () => deps.fit('h'), disabled: deps.isStart },
      { label: '适合窗口(W)', icon: I.IFitWindow, shortcut: 'Ctrl+Alt+0', action: () => deps.fit('win'), disabled: deps.isStart }
    ] },
    { title: '排列(A)', icon: M.Layers, items: [
      restrict(edit({ label: '组合(G)', icon: I.IGroup, shortcut: 'Ctrl+G', action: deps.handleGroup, disabled: !availability.canGroup })),
      restrict(edit({ label: '取消组合(U)', icon: I.IUngroup, shortcut: 'Ctrl+U', action: deps.handleUngroup, disabled: !availability.canUngroup })),
      { divider: true, label: '' },
      edit({ label: '对齐', icon: I.IAlignL, children: alignChildren, disabled: noObj }),
      edit({ label: '尺寸', icon: I.ISameWH, children: sizeChildren, disabled: noObj }),
      edit({ label: '间距', icon: I.IDistH, children: distChildren, disabled: noObj }),
      edit({ label: '旋转', icon: I.IRotateRight, children: rotateChildren, disabled: noObj }),
      { divider: true, label: '' },
      edit({ label: deps.selectionLocked ? '解除锁定' : '位置锁定', icon: deps.selectionLocked ? M.Unlock : I.ILock, shortcut: 'Ctrl+L', action: deps.handleLockToggle, disabled: noObj }),
      { divider: true, label: '' },
      restrict(edit({ label: '移到最前', icon: I.IToFront, action: () => deps.handleOrder('front'), disabled: noObj })),
      restrict(edit({ label: '前移', icon: I.IForward, action: () => deps.handleOrder('forward'), disabled: noObj })),
      restrict(edit({ label: '后移', icon: I.IBackward, action: () => deps.handleOrder('backward'), disabled: noObj })),
      restrict(edit({ label: '移到最后', icon: I.IToBack, shortcut: 'Ctrl+B', action: () => deps.handleOrder('back'), disabled: noObj }))
    ] },
    { title: '数据库(D)', icon: I.IDbConfig, items: [
      restrict(editFeature({ label: '设置数据库(D)...', icon: I.IDbConfig, action: () => deps.setModal('data'), disabled: deps.isStart }, 'databaseSources')),
      { divider: true, label: '' },
      { label: '定位记录(S)', icon: I.IRecord, shortcut: 'Ctrl+F', action: () => deps.setModal('locate'), disabled: !hasDb },
      restrict(editFeature({ label: '更新数据库', icon: I.IRefresh, action: () => void deps.handleDbRefresh(), disabled: !hasDb }, 'databaseSources')),
      { divider: true, label: '' },
      { label: '第一条记录', icon: I.IFirst, action: () => deps.setRecord(0), disabled: !hasDb },
      { label: '上一条记录', icon: I.IPrev, action: () => deps.setRecord((deps.activeTab?.recordIdx ?? 0) - 1), disabled: !hasDb },
      { label: '下一条记录', icon: I.INext, action: () => deps.setRecord((deps.activeTab?.recordIdx ?? 0) + 1), disabled: !hasDb },
      { label: '最后一条记录', icon: I.ILast, action: () => deps.setRecord(deps.dbRecordCount - 1), disabled: !hasDb },
      { divider: true, label: '' },
      restrict(editFeature({ label: '删除数据库(E)', icon: I.IDelete, action: deps.handleDeleteDb, disabled: !hasDb }, 'databaseSources'))
    ] },
    { title: '账户(A)', icon: M.Person, items: [
      { label: '登录 / 会员中心...', icon: M.Person, action: () => deps.setModal('mall') },
      { label: '注销...', icon: M.Exit, action: () => deps.setModal('mall') },
      { divider: true, label: '' },
      { label: '账号和授权管理...', icon: M.License, action: deps.openCloud, disabled: true },
      { label: '试用管理...', icon: M.Trial, action: () => deps.setModal('license'), disabled: true }
    ] },
    { title: '选项(O)', icon: I.ICustomize, items: [
      { label: '系统选项(C)...', icon: I.ICustomize, action: () => deps.setModal('options') },
      { label: '应用程序外观(A)', icon: I.IColor, children: themeChildren },
      feature({ label: '电子称', icon: M.Scale, action: () => deps.setModal('weigh') }, 'scaleAutoPrint')
    ] },
    // 菜单项与顺序照抄真机 `57-editor-menu-window.png`：新建窗口(N) / 分隔线 / 已打开文档列表。
    // 真机该版本没有「层叠/平铺/排列图标」三项，复刻版同步不列出（帮助 menu_windows.html 的对应段落已过时）。
    { title: '窗口(W)', icon: M.Window, items: [
      { label: '新建窗口(N)', icon: M.Window, disabled: true },
      { divider: true, label: '' },
      ...windowItems
    ] },
    // 分组照抄真机 `58-editor-menu-help.png`：帮助主题 / 分隔线 / 在线网站 + 查找更新版本 / 分隔线 / 关于。
    // 该图未给「帮助主题(H)」标注快捷键，故此处不显示 F1（F1 键位仍有效，见 shortcut_main.html）。
    { title: '帮助(H)', icon: I.IHelp, items: [
      { label: '帮助主题(H)', icon: I.IHelp, action: () => deps.setModal('help') },
      { divider: true, label: '' },
      { label: '在线网站(W)', icon: M.Website, action: () => window.open('https://new.yuwangchenfa.com/') },
      // 015：原本是顶层菜单，产品决定收进「帮助」。
      { label: '建议与反馈', icon: M.Feedback, action: () => deps.setModal('feedback') },
      // 帮助 install_upgrade.html：查找到更新的版本后按提示下载更新；与启动自动检查共用同一实现。
      { label: '查找更新版本', icon: M.Update, action: () => deps.checkUpdate() },
      { divider: true, label: '' },
      { label: '关于(A)...', icon: M.Info, action: () => deps.setModal('about') }
    ] }
  ]
}

function startMenus(deps: AppMenuDeps): MenuSection[] {
  // 真机启始页菜单栏与编辑态**同为 12 个顶层菜单**（`parity/reference/labelshop/probe-01-newlabel.png`
  // 显示 文件(F) 编辑(E) 查看(V) 工具(T) 排列(A) 数据库(D) 账户(A) 选项(O) 窗口(W) 帮助(H) 建议与反馈，
  // 与 `40-editor.png` 的编辑态一致），差别只在「文件(F)」换成了启始页专用条目、其余菜单里的文档相关项变灰。
  // 复刻版原先在启始页只列 7 个菜单（文件/查看/账户/云服务/选项/帮助/建议与反馈），少列 编辑(E)、工具(T)、
  // 排列(A)、数据库(D)、窗口(W) 五项，与真机不符；原 `app/scripts/ui-v118.cjs` 断言两态菜单标题序列完全一致
  //（该脚本已于 2026-10-18 随 UI 对齐脚本移除，历史记录见 parity 分支）。
  // 015 起「建议与反馈」收进「帮助(H)」；本次再移除「云服务(C)」，顶层为 10 个（产品侧要求）。
  const full = editorMenus(deps)
  const readOnly = !deps.entitlement.editable
  const edit = (item: MenuItem): MenuItem => readOnly
    ? { ...item, disabled: true, locked: 'readonly', onLocked: deps.onReadOnlyHelp }
    : item
  return [
    {
      title: '文件(F)', icon: I.IOpen,
      items: [
        edit({ label: '新建(N)', icon: I.INew, shortcut: 'Ctrl+N', action: deps.requestNew }),
        { label: '打开(Q)...', icon: I.IOpen, shortcut: 'Ctrl+O', action: () => void deps.handleOpen() },
        { label: '关闭(C)', icon: M.Close, disabled: true },
        { label: '打印设置(R)...', icon: I.IPrint, action: () => deps.setModal('printer') },
        ...(deps.recents.length
          ? [{ label: '最近的文件', icon: M.History, children: deps.recents.map((item) => ({ label: item.name, icon: M.Document, action: () => void deps.handleOpenRecent(item) })) }]
          : [{ label: '最近的文件', icon: M.History, disabled: true }]),
        { divider: true, label: '' },
        { label: '退出(X)', icon: M.Exit, action: () => { void deps.closeAll().then((closed) => { if (closed) void window.maxlabel.closeWindow() }) } }
      ]
    },
    ...full.filter((section) => section.title !== '文件(F)')
  ]
}

function contextMenu(deps: AppMenuDeps): MenuItem[] {
  const ctxCount = deps.contextMenu?.selectionCount ?? 0
  const hasSelection = deps.contextMenu?.hasSelection ?? false
  const readOnly = !deps.entitlement.editable
  const lock = (item: MenuItem, reason: 'readonly' | 'feature'): MenuItem => ({
    ...item,
    disabled: true,
    locked: reason,
    onLocked: reason === 'feature' ? deps.onUpgrade : deps.onReadOnlyHelp
  })
  const edit = (item: MenuItem): MenuItem => readOnly ? lock(item, 'readonly') : item
  const restricted = deps.restricted === true
  const restrict = (item: MenuItem): MenuItem => restricted ? { ...item, disabled: true } : item
  // 右键菜单与对齐栏、排列菜单共用同一套阈值来源，避免同一命令在三处可用性不一致。
  const multi = hasSelection && ctxCount >= 2
  const three = hasSelection && ctxCount >= 3
  const noObj = !hasSelection
  const sizeDist: MenuItem[] = [
    { label: '宽度相同', action: () => deps.handleSame('w'), disabled: !multi },
    { label: '高度相同', action: () => deps.handleSame('h'), disabled: !multi },
    { label: '宽度高度相同', action: () => deps.handleSame('wh'), disabled: !multi },
    { divider: true, label: '' },
    // 帮助 label_object_align_pos.html：间距至少要选中三个对象。
    { label: '水平间距相同', action: () => deps.handleDist('h'), disabled: !three },
    { label: '垂直间距相同', action: () => deps.handleDist('v'), disabled: !three }
  ]
  const rotateOrder: MenuItem[] = [
    { label: '左旋90度', action: () => deps.handleRotate(270), disabled: noObj },
    { label: '旋转180度', action: () => deps.handleRotate(180), disabled: noObj },
    { label: '右旋90度', action: () => deps.handleRotate(90), disabled: noObj },
    { divider: true, label: '' },
    { label: '移到最前', action: () => deps.handleOrder('front'), disabled: noObj || restricted },
    { label: '前移', action: () => deps.handleOrder('forward'), disabled: noObj || restricted },
    { label: '后移', action: () => deps.handleOrder('backward'), disabled: noObj || restricted },
    { label: '移到最后', shortcut: 'Ctrl+B', action: () => deps.handleOrder('back'), disabled: noObj || restricted }
  ]
  return [
    edit({ label: '属性', shortcut: 'Alt+Enter', action: () => deps.setModal('props'), disabled: noObj }),
    ...(deps.canConfigureOpenElement ? [edit({
      label: deps.selectedElementOpen ? '取消开放编辑' : '开放给其他成员编辑',
      checked: deps.selectedElementOpen === true,
      action: () => deps.onToggleOpenElement?.()
    })] : []),
    { divider: true, label: '' },
    restrict(edit({ label: '组合(G)', shortcut: 'Ctrl+G', action: deps.handleGroup, disabled: noObj })),
    restrict(edit({ label: '取消组合(U)', shortcut: 'Ctrl+U', action: deps.handleUngroup, disabled: noObj })),
    edit({ label: deps.selectionLocked ? '解除锁定' : '位置锁定', shortcut: 'Ctrl+L', action: deps.handleLockToggle, disabled: noObj }),
    { divider: true, label: '' },
    edit({ label: '对齐', children: alignmentItems(deps, noObj, !multi), disabled: noObj }),
    edit({ label: '尺寸与间距', children: sizeDist, disabled: noObj }),
    edit({ label: '旋转与层次', children: rotateOrder, disabled: noObj }),
    { divider: true, label: '' },
    restrict(edit({ label: '剪切', shortcut: 'Shift+Delete', action: deps.handleCut, disabled: noObj })),
    { label: '复制', shortcut: 'Ctrl+C', action: deps.copySelected, disabled: noObj },
    restrict(edit({ label: '粘贴', shortcut: 'Ctrl+V', action: deps.pasteClipboard })),
    restrict(edit({ label: '删除', shortcut: 'Delete', action: deps.deleteSelected, disabled: noObj })),
    { label: '全选', shortcut: 'Ctrl+A', action: deps.selectAll },
    { label: '导出(E)...', shortcut: 'Ctrl+E', action: () => deps.setModal('export'), disabled: noObj },
    { divider: true, label: '' },
    restrict(edit({ label: '标签格式设置(L)...', action: () => deps.setModal(LABEL_FORMAT_SETTINGS_MODAL) })),
    { divider: true, label: '' },
    { label: '放大(I)', action: deps.zoomIn },
    { label: '缩小(O)', shortcut: 'Ctrl+-', action: deps.zoomOut },
    { label: '适应宽度', action: () => deps.fit('w') },
    { label: '适应高度', action: () => deps.fit('h') },
    { label: '撑满窗口(W)', shortcut: 'Ctrl+Alt+0', action: () => deps.fit('win') },
    { divider: true, label: '' },
    { label: '标签旋转', children: rotationItems(deps) }
  ]
}

function localizeItems(items: MenuItem[], language: Language): MenuItem[] {
  if (language !== 'en-US') return items
  return items.map((item) => ({
    ...item,
    label: localizeMenuLabel(item.label, language),
    ...(item.children ? { children: localizeItems(item.children, language) } : {})
  }))
}

export function buildAppMenus(deps: AppMenuDeps): { sections: MenuSection[]; contextItems: MenuItem[] } {
  const sections = deps.isStart ? startMenus(deps) : editorMenus(deps)
  const contextItems = contextMenu(deps)
  if (deps.language !== 'en-US') return { sections, contextItems }
  return {
    sections: sections.map((section) => ({ ...section, title: localizeMenuLabel(section.title, deps.language), items: localizeItems(section.items, deps.language) })),
    contextItems: localizeItems(contextItems, deps.language)
  }
}

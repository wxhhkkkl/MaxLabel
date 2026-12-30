import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import * as fabric from 'fabric'
import { defaultPrinterConfig, resolveObjectText, round2, uid } from './types'
import type { LabelDoc, LabelObject, ObjType, PrinterConfig } from './types'
import { measureBarcodeFrameMm } from './editor/barcode'
import { printerNameOf } from '../../shared/print/engine'
import { renderLabelDataUrl } from './print/renderLabel'
import { blankTemplate } from './editor/demoTemplate'
import Toolbar from './editor/Toolbar'
import FormatBar from './editor/FormatBar'
import AlignBar from './editor/AlignBar'
import MenuBar from './editor/MenuBar'
import { I18nProvider } from './features/i18n/I18nProvider'
import { translate } from '../../shared/i18n/translate'
import { localizeErrorText } from '../../shared/i18n/errors.en-US'
import { localizeIpcMessage } from '../../shared/i18n/translate'
import type { Language } from '../../shared/i18n/types'
import type { MallMember } from '../../shared/ipcContract'
import ContextMenu from './editor/ContextMenu'
import TabStrip, { type TabInfo } from './editor/TabStrip'
import LayerPanel from './editor/LayerPanel'
import LayerPropsDialog from './dialogs/LayerPropsDialog'
import { DEFAULT_LAYER_ID, layerById, normalizeLayers, objectCountOfLayer, type Layer } from '../../shared/domain/layers'
import WorkArea, { MIN_ZOOM, ZOOM_LEVELS } from './editor/WorkArea'
import PrintDock from './editor/PrintDock'
import StatusBar from './editor/StatusBar'
import StartPage, { type LibItem } from './pages/StartPage'
import { renewalChannel } from './pages/start/profile'
import { MALL_ENTERPRISE_CENTER_PATH } from '../../shared/config'
import ObjectInfoPopup from './dialogs/ObjectInfoPopup'
import OpenTemplateDialog from './dialogs/OpenTemplateDialog'
import TemplateSaveDialog, { type TemplateSaveChoice } from './dialogs/TemplateSaveDialog'
import { useBarcodePreflightDialog } from './dialogs/BarcodePreflightDialog'
import { MAX_PRINT_COPIES } from '../../shared/print/plan'
import { usePromptDialog } from './dialogs/PromptDialog'
import { FIXED_SERVER_URL, loadOptions, saveOptions, type AppOptions, type ToolbarGroupKey } from './dialogs/OptionsDialog'
import { collectKeyboardLabels, collectKeyboardPlaceholders, collectKeyboardSerialCharsets, mergeKeyboardOrder } from './dialogs/KeyInputOrderDialog'
import { optimizeDocumentImages } from './print/imageValidation'
import { importLsdx } from './io/lsdxImport'
import { cloudContentKind, fromDocJson, looksLikeLsdx, toMsdx, toMsdxForLocalSave } from './io/msdx'
import { resolveDocumentImagePaths } from './io/documentImagePaths'
import { buildCloudImageLinks, collectCloudImages, suggestCloudImageDir } from './io/cloudImageExport'
import { useDocumentWorkspace, WORKSPACE_START_KEY as START, type CloudOrigin, type DocTab } from './features/workspace/useDocumentWorkspace'
import { useNumericInputDraft } from './features/shell/useNumericInputDraft'
import { useDocumentHistory, type DocumentMutation, type DocumentMutationOptions } from './features/workspace/useDocumentHistory'
import { assertDocumentSavePathAvailable, canonicalDocumentPath, confirmDocumentClosures, DocumentSaveQueue, savedTemplatePath } from './features/workspace/documentPersistence'
import { useRecentTemplates } from './features/workspace/useRecentTemplates'
import { fetchShareOverview, findCreatedShareTemplateId, findShareTemplateByName, shareContext } from './features/cloud/shareLibrary'
import { cloudTemplateName, validateTemplateDestination } from './features/cloud/templateDestination'
import { useViewPreferences } from './features/shell/useViewPreferences'
import { useAsyncOperation, type AsyncOperation } from './features/shell/useAsyncOperation'
import { useLicenseStartup } from './features/shell/useLicenseStartup'
import { useEntitlements } from './features/entitlement/useEntitlements'
import { effectiveAllowScript, guardEdit } from './features/entitlement/entitlementGuards'
import ReadOnlyNotice from './features/entitlement/ReadOnlyNotice'
import { useWindowTitle } from './features/shell/useWindowTitle'
import { titleAccount } from './features/shell/titleAccount'
import { useUpdateStartup } from './features/shell/useUpdateStartup'
import { useUpdateState } from './features/shell/useUpdateState'
import { UpdateDialog } from './dialogs/MoreDialogs'
import type { UpdateCheckResultDto } from '../../shared/ipcContract'
import { clampObjectToLabel, createLabelObject } from './features/editor/objectFactory'
import { useDocumentCommands } from './features/editor/useDocumentCommands'
import { useEditorTransformCommands } from './features/editor/useEditorTransformCommands'
import { editorAvailability } from './features/editor/editorAvailability'
import { advanceDocumentSerials, createPrintContext, persistPrintedKeyboardHints, serialProgressRebaser } from './features/printing/printJob'
import { nextStartLabelAfterPrint } from './features/printing/startSlot'
import { serialBumpFor } from './features/printing/entitlementPrint'
import { useAppShortcuts } from './features/commands/useAppShortcuts'
import { HanxinKeys } from './dialogs/HanxinKeys'
import { buildAppMenus, type EditorTool } from './features/commands/appMenus'
import { normalizeDocument, redactDocumentSecrets } from '../../shared/domain'
import { elementEditModeOnOpen, setOpenElement, withElementEditMarker, type ElementEditMode } from '../../shared/domain/elementEditPolicy'
import { canConfigureOpenElements, resolveTabElementEditMode, tabDocumentChangeAllowed, tabElementPolicy } from './features/editor/elementEditing'
import { parseSerialKeyboardInitial, type SerialAdvanceCounts } from '../../shared/domain/datasource'
import type { DbConnectionConfig } from '../../shared/domain/printer'
import { findObjectById, updateObjectById } from '../../shared/domain/objects'
import type { RectShape } from '../../shared/domain/shapes'
import { shouldProceedClose } from '../../shared/domain/closeGuard'
import { usePrintWorkflow } from './features/printing/usePrintWorkflow'
import PrintProgressOverlay, { type PrintProgressValue } from './features/printing/PrintProgressOverlay'
import { closingIncludesTrackedTab } from './features/printing/operationTracking'
import { usePreviewWorkflow } from './features/printing/usePreviewWorkflow'
import type { PrintExecutionDeps } from './features/printing/printExecutor'
import { useCommandExportWorkflow } from './features/printing/useCommandExportWorkflow'
import { collectWeighSources, hasWeighSources } from './features/scale/resolveWeights'
import { keyboardInputFields, missingKeyboardLabels } from './features/printing/keyboardInputs'
import { readScaleSettings } from './features/scale/scalePreferences'
import { applyLabelFormatToDoc } from './features/label-formats/applyFormat'
import { useAutoPrint } from './features/scale/useAutoPrint'
import type { ModalKind } from './features/shell/modalTypes'
import type { HelpKey } from '../../shared/i18n/help'
import HelpDialog from './dialogs/HelpDialog'
import ModalHost from './features/shell/ModalHost'
import { DEFAULT_LOCATE_SEARCH, locateRecordIndex, type LocateSearchState } from './features/printing/locateRecord'
import Modal from './dialogs/Modal'
import PdfImportDialog from './dialogs/PdfImportDialog'
import { EnterpriseRenewNotice, KeyboardInputModal, PreviewModal, PrintOutOfBoundsNotice } from './features/shell/TransientModals'
import ShareTemplateDialog from './dialogs/ShareTemplateDialog'
import { hasDefaultPrinterPreference, readDefaultPrinter, writeDefaultPrinter } from './features/shell/printerPreferences'
import { builtInPrinterValue, installedBuiltInPrinters, printerBrandOf } from './features/shell/installedPrinters'
import { pruneUnavailablePrinter } from './features/shell/templatePrinter'
import { loadPorts } from './features/shell/portsCache'
import { serialWriteback } from './features/printing/serialWriteback'
import { loadPrinterList, onPrinterListChanged, peekPrinterList } from './features/shell/printerCache'
import { defaultNewLabelPort } from '../../shared/domain/printer'
import { printJobJournal } from './features/printing/printJobJournal'
import type { RecoverablePrintJob } from '../../shared/ipcContract'
import { withResolvedUsbPort } from './features/printing/usbPort'
import { useDataManagement } from './features/data/useDataManagement'
import { labelSpecOf } from './features/workspace/labelSpec'
import { fitPdfPageIntoLabel } from './features/pdf/pdfGeometry'
import type { LabelFormatSelection } from './dialogs/NewLabelDialog'
import type { PrintAdvancedOptions } from './dialogs/PrintDialog'
import { loadPrintAdvanced, savePrintAdvanced } from './features/printing/printAdvancedPreferences'

const serverUrlKey = 'maxlabel_server_url'

/** 本地模板的存储名：文件名去掉模板后缀。'未命名标签' 之类的默认名不应盖过它。 */
function templateNameFromPath(path: string): string {
  const base = path.split(/[\\/]/).pop() ?? ''
  return base.replace(/\.(?:msdx|lsdx|json)$/i, '') || base
}

/** 打开模板时的页签名：文档里还是默认「未命名标签」时，改用本地文件名 / 云端模板名。 */
function storedTemplateName(docName: string | undefined, stored: string, untitledLabel: string): string {
  const name = (docName ?? '').trim()
  if (name && name !== '未命名标签' && name !== untitledLabel) return name
  return templateNameFromPath(stored) || untitledLabel
}

function printerPositionOf(printer: PrinterConfig, language: Language = 'zh-CN'): string {
  const port = printer.port
  if (port.type === 'tcp') return `${port.tcpHost ?? '127.0.0.1'}:${port.tcpPort ?? 9100}`
  if (port.type === 'com') return port.comPort ?? 'COM1'
  if (port.type === 'lpt') return port.lptPort ?? 'LPT1:'
  if (port.type === 'file') return translate(language, 'port.file')
  if (port.type === 'bluetooth') return port.comPort ?? translate(language, 'port.bluetooth')
  if (port.type === 'usb') return 'USB'
  return translate(language, 'port.windowsDriver')
}

/** 打开云服务窗口：使用系统选项/授权页配置的服务器地址。 */
function openCloud(language: Language, onError?: (message: string) => void): void {
  const url = FIXED_SERVER_URL
  void window.maxlabel.cloudService.open(url, language).then((result) => {
    if (!result.ok) onError?.(localizeIpcMessage(language, { message: result.error ?? '', messageKey: result.messageKey }) || translate(language, 'status.cloudWindowOpenFailed'))
  }).catch((error) => onError?.(translate(language, 'status.cloudWindowOpenFailedDetail', { message: localizeErrorText(language, error instanceof Error ? error.message : String(error)) })))
}

async function prepareOpenedTemplate(doc: LabelDoc): Promise<LabelDoc> {
  await optimizeDocumentImages(doc)
  if (doc.printer?.port.type === 'driver' && doc.printer.printerName?.trim()) await loadPrinterList()
  return doc
}

function openMallStore(options: AppOptions, onError?: (message: string) => void, path = '/mall'): void {
  if (!options.mallBaseUrl) {
    onError?.('请先在「系统设置 → 商城地址」配置商城地址')
    return
  }
  void window.maxlabel.mall.open({ baseUrl: options.mallBaseUrl, tenantId: options.mallTenantId }, path)
    .then((result) => { if (!result.ok) onError?.(result.error || '无法打开商城') })
    .catch((error) => onError?.(String((error as { message?: string }).message ?? error)))
}

interface PrintSelection {
  previewDoc?: LabelDoc
  previewDirectories?: import('./features/printing/imageDirectories').DirectoryManifest
  recordIndices?: number[]
  firstCopies?: number
}

export default function App() {
  const [hanxinKeysOpen, setHanxinKeysOpen] = useState(false)
  useNumericInputDraft()
  const { tabs, setTabs, tabsRef, active, setActive, activeTab: activeDocumentTab, isStart, patchTab, patchDocument: patchDocumentBase, setActiveDoc } = useDocumentWorkspace()
  const [options, setOptions] = useState<AppOptions>(() => loadOptions())
  // Stable translator: callbacks read the current language through a ref so a
  // language change never leaves them reporting status in the previous language.
  const languageRef = useRef<Language>(options.language)
  languageRef.current = options.language
  const tr = useCallback((key: string, params?: Record<string, string | number>) => translate(languageRef.current, key, params), [])
  const localizedError = useCallback((error: unknown) => localizeErrorText(languageRef.current, error instanceof Error ? error.message : String(error)), [])
  const [status, setStatus] = useState(() => translate(options.language, 'status.ready'))
  const [recoveryJobs, setRecoveryJobs] = useState<RecoverablePrintJob[]>(() => printJobJournal.pending())
  const [unreadableReceipts, setUnreadableReceipts] = useState(0)
  const [checkingPrintRecovery, setCheckingPrintRecovery] = useState(true)
  const refreshPrintRecovery = useCallback(async (isCurrent: () => boolean = () => true) => {
    const result = await window.maxlabel.printRecovery?.()
    if (!result || !isCurrent()) return
    setUnreadableReceipts(result.unreadableCount)
    setRecoveryJobs((current) => {
      const merged = new Map(current.map((job) => [job.jobId, job]))
      for (const job of result.jobs) merged.set(job.jobId, job)
      return [...merged.values()]
    })
  }, [])
  useEffect(() => {
    let mounted = true
    void refreshPrintRecovery(() => mounted)
      .catch(() => { if (mounted) setStatus(tr('print.recovery.readFailed')) })
      .finally(() => { if (mounted) setCheckingPrintRecovery(false) })
    return () => { mounted = false }
  }, [refreshPrintRecovery, tr])
  const [busy, setBusy] = useState(false)
  const startupChecked = useRef(false)
  const [normalStartup, setNormalStartup] = useState(false)
  const [openingFile, setOpeningFile] = useState('')
  const [openError, setOpenError] = useState('')
  /** 打印进度（挂在编辑页面顶部的进度条）；null = 当前没有打印任务。 */
  const [printProgress, setPrintProgress] = useState<PrintProgressValue | null>(null)
  const [modal, setModal] = useState<ModalKind>(null)
  const [contextHelp, setContextHelp] = useState<HelpKey | null>(null)
  const [layerDialog, setLayerDialog] = useState<{ mode: 'rename' | 'properties'; layer: Layer } | null>(null)
  const [importWarnings, setImportWarnings] = useState<string[]>([])
  const [saveRequest, setSaveRequest] = useState<{
    tab: DocTab
    saveAs: boolean
    commit: (choice: TemplateSaveChoice) => Promise<boolean>
    cancel: () => void
  } | null>(null)
  /** 企业版点击「购买/续费」时的提示弹窗（续费由管理员办理）。 */
  const [renewNotice, setRenewNotice] = useState(false)
  // 空串 = 不指定，由 ObjectPropsDialog 落到该对象类型的第一个页签（文字/条码是「数据源」）。
  const [propsTab, setPropsTab] = useState('')
  const [selectionRequest, setSelectionRequest] = useState<{ ids: string[]; token: number } | null>(null)
  const selectionRequestTokenRef = useRef(0)
  const requestSelection = useCallback((ids: string[]) => {
    selectionRequestTokenRef.current += 1
    setSelectionRequest({ ids, token: selectionRequestTokenRef.current })
  }, [])
  /** 图形工具当前选中的形状（工具栏图形面板写回，拖拽创建时落到对象上）。 */
  const [shapeKind, setShapeKind] = useState<RectShape>('rect')
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [keyboardDraft, setKeyboardDraft] = useState<{ labels: string[]; isTest: boolean; count?: number; selection?: PrintSelection } | null>(null)
  /** 已选中、等待页码确认的 PDF；确认后作为图片对象插入当前标签。 */
  const [pdfImport, setPdfImport] = useState<{ fileName: string; data: Uint8Array } | null>(null)
  const [keyboardValues, setKeyboardValues] = useState<Record<string, string>>({})
  /** 本次打印使用的键盘输入值：打印后序列号写回要从键盘起始值继续。 */
  const printKeyboardValuesRef = useRef<Record<string, string>>({})
  /** 打印对话框-数据库高级选项（对标原版 print_dlg_dbs） */
  const [dbAdv, setDbAdv] = useState<PrintAdvancedOptions>(() => loadPrintAdvanced())
  const dbAdvRef = useRef(dbAdv)
  dbAdvRef.current = dbAdv
  const [cursor, setCursor] = useState('')
  const { recents, addRecent } = useRecentTemplates()
  const [cloudSignedIn, setCloudSignedIn] = useState(false)
  /** 云端登录账号；用于程序标题栏的「登录状态」分段（帮助 interface_interface.html 元素 1）。 */
  const [cloudEmail, setCloudEmail] = useState<string | null>(null)
  const [mallMember, setMallMember] = useState<MallMember | null>(null)
  const [syncCounts, setSyncCounts] = useState({ pending: 0, failed: 0 })
  useEffect(() => {
    setSyncCounts({ pending: 0, failed: 0 })
    if (!mallMember || !options.mallBaseUrl || !window.maxlabel.printSnapshotStatus) return
    let active = true
    const refresh = () => {
      void window.maxlabel.printSnapshotStatus({ baseUrl: options.mallBaseUrl, tenantId: options.mallTenantId })
        .then(counts => { if (active) setSyncCounts(counts) }).catch(() => undefined)
    }
    refresh()
    const timer = setInterval(refresh, 15000)
    return () => { active = false; clearInterval(timer) }
  }, [mallMember?.userId, options.mallBaseUrl, options.mallTenantId])
  const syncNotice = syncCounts.pending ? tr(syncCounts.failed ? 'print.status.syncRetry' : 'print.status.syncPending',
    { count: syncCounts.pending, failed: syncCounts.failed }) : ''
  /** 「购买/续费」先登录时记住意图，登录完成后继续进入购买页。 */
  const [pendingMallPurchase, setPendingMallPurchase] = useState(false)
  // 登录弹窗以外的方式关闭（例如被其它弹窗替换）时，清掉未完成的购买意图。
  useEffect(() => {
    if (modal !== 'mallLogin') setPendingMallPurchase(false)
  }, [modal])
  /** 起始页「刷新订阅情况」的进行中状态（图标旋转）。 */
  const [refreshingSubscription, setRefreshingSubscription] = useState(false)
  /** 「查找更新版本」/启动自动检查的结果；null 表示尚未检查（对话框显示"正在检查更新…"）。 */
  const [updateResult, setUpdateResult] = useState<UpdateCheckResultDto | null>(null)

  useEffect(() => {
    if (!options.mallBaseUrl) {
      setMallMember(null)
      return
    }
    let live = true
    void window.maxlabel.mall.session({ baseUrl: options.mallBaseUrl, tenantId: options.mallTenantId })
      .then((result) => { if (live && result.ok) setMallMember(result.member ?? null) })
      .catch(() => {})
    return () => { live = false }
  }, [options.mallBaseUrl, options.mallTenantId])

  useEffect(() => {
    if (!options.mallBaseUrl) return
    return window.maxlabel.mall.onKicked(() => {
      setMallMember(null)
      setPendingMallPurchase(false)
      setModal('mallKicked')
    })
  }, [options.mallBaseUrl])

  /** 起始页的「立即登录」：打开软件内登录弹窗，成功后原地刷新起始页。 */
  const loginMallMember = useCallback(() => {
    if (!options.mallBaseUrl) {
      setStatus(translate(languageRef.current, 'status.mallUrlMissing'))
      return
    }
    setPendingMallPurchase(false)
    setModal('mallLogin')
  }, [options.mallBaseUrl])

  /** 起始页「刷新订阅情况」：重新读取商城会话，主进程同时刷新授权状态。 */
  const refreshMallSubscription = useCallback(() => {
    if (!options.mallBaseUrl) {
      setStatus(tr('status.mallUrlMissing'))
      return
    }
    setRefreshingSubscription(true)
    void window.maxlabel.mall.session({ baseUrl: options.mallBaseUrl, tenantId: options.mallTenantId })
      .then((result) => {
        if (!result.ok) {
          setStatus(result.error || tr('status.subscriptionRefreshFailed'))
          return
        }
        setMallMember(result.member ?? null)
        setStatus(tr('status.subscriptionRefreshed'))
      })
      .catch((error) => setStatus(String((error as { message?: string }).message ?? error)))
      .finally(() => setRefreshingSubscription(false))
  }, [options.mallBaseUrl, options.mallTenantId, tr])

  /** 企业续费：所有者/管理员进入企业中心；普通成员仍提示联系管理员。 */
  const openEnterpriseRenewal = useCallback(() => {
    if (!options.mallBaseUrl) {
      setStatus(translate(languageRef.current, 'status.mallUrlMissing'))
      return
    }
    void window.maxlabel.mall.enterpriseRole({ baseUrl: options.mallBaseUrl, tenantId: options.mallTenantId })
      .then((result) => {
        if (result.ok && result.isAdmin) {
          openMallStore(options, setStatus, MALL_ENTERPRISE_CENTER_PATH)
          return
        }
        if (!result.ok) setStatus(result.error || translate(languageRef.current, 'status.loginFailed'))
        setRenewNotice(true)
      })
      .catch((error) => {
        setStatus(String((error as { message?: string }).message ?? error))
        setRenewNotice(true)
      })
  }, [options])

  /** 购买/续费：企业版管理员进入企业中心，普通成员提示联系管理员；个人用户进入个人购买页。 */
  const buyMallMembership = useCallback(() => {
    const proceed = (member: MallMember) => {
      if (renewalChannel(member) === 'enterprise') {
        openEnterpriseRenewal()
        return
      }
      openMallStore(options, setStatus, options.mallPurchasePath)
    }
    if (mallMember) {
      proceed(mallMember)
      return
    }
    if (!options.mallBaseUrl) {
      setStatus(translate(languageRef.current, 'status.mallUrlMissing'))
      return
    }
    setStatus(translate(languageRef.current, 'entitlement.loginToBuy'))
    setPendingMallPurchase(true)
    setModal('mallLogin')
  }, [mallMember, openEnterpriseRenewal, options])

  /** 软件内登录完成（或取消）：购买意图在登录成功后继续执行。 */
  const handleMallLogin = useCallback((member: MallMember | null) => {
    if (!member) {
      setPendingMallPurchase(false)
      return
    }
    setMallMember(member)
    if (!pendingMallPurchase) return
    setPendingMallPurchase(false)
    if (renewalChannel(member) === 'enterprise') {
      openEnterpriseRenewal()
      return
    }
    openMallStore(options, setStatus, options.mallPurchasePath)
  }, [openEnterpriseRenewal, pendingMallPurchase, options])

  useEffect(() => {
    let live = true
    void window.maxlabel.cloudCredentials.load(options.serverUrl).then((result) => {
      if (!live) return
      setCloudSignedIn(Boolean(result.ok && result.token))
      setCloudEmail(result.ok && result.token ? (result.email ?? null) : null)
    }).catch(() => { if (live) { setCloudSignedIn(false); setCloudEmail(null) } })
    return () => { live = false }
  }, [options.serverUrl])
  const {
    showToolbar, setShowToolbar, showFormatBar, setShowFormatBar,
    showAlignBar, setShowAlignBar, showStatusBar, setShowStatusBar,
    showPrintPanel, setShowPrintPanel, showLayerPanel, setShowLayerPanel,
    showObjectInfo, setShowObjectInfo, appTheme, setAppTheme, themeVars
  } = useViewPreferences()
  const canvasRef = useRef<fabric.Canvas | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const dbSecretOperationsRef = useRef(new Map<string, Promise<void>>())
  const saveQueuesRef = useRef(new DocumentSaveQueue())
  const pendingSavePathsRef = useRef(new Map<string, string>())
  const [contextMenu, setContextMenu] = useState<{ visible: boolean; x: number; y: number; hasSelection: boolean; selectionCount: number } | null>(null)
  const beginAsyncOperation = useAsyncOperation()
  const activeOperationRef = useRef<{ id: number; isCurrent: () => boolean; cancel: () => void } | null>(null)
  const printFromPreviewRef = useRef<(tab: DocTab, selection: PrintSelection) => void>(() => {})
  // The tab whose print/preview/export is running, so closing it can release the scale port.
  const activeOperationTabRef = useRef<string | null>(null)
  const { run: runPrint, cancel: cancelPrintWorkflow } = usePrintWorkflow(beginAsyncOperation)
  const { confirm: confirmBarcodePreflight, dialog: barcodePreflightDialog } = useBarcodePreflightDialog()
  const { prompt: askPrompt, dialog: promptDialog } = usePromptDialog()
  const askFirstCopies = async (copies: number, signal?: AbortSignal): Promise<number | null> => {
    const input = await askPrompt({
      title: tr('prompt.firstCopies'),
      defaultValue: String(copies),
      inputMode: 'numeric',
      validate: (value) => /^[0-9]+$/.test(value.trim()) && Number(value) >= 1 && Number(value) <= MAX_PRINT_COPIES
        ? undefined
        : tr('prompt.invalidCopies', { max: MAX_PRINT_COPIES })
    }, signal)
    return input === null ? null : Number(input)
  }
  const { run: runPreview, cancel: cancelPreview } = usePreviewWorkflow(beginAsyncOperation)
  const { run: runCommandExport, cancel: cancelCommandExport } = useCommandExportWorkflow(beginAsyncOperation)
  const licenseState = useLicenseStartup(serverUrlKey)
  const { state: entitlement } = useEntitlements()
  /** 脚本功能需要会员版本包含 scripts；用户设置只作为额外开关。 */
  const allowScript = effectiveAllowScript(options.allowScript, entitlement)
  const patchDocument = useCallback((key: string, patch: (value: LabelDoc) => LabelDoc, options: { bypassElementRestriction?: boolean } = {}) => {
    if (!entitlement.editable) {
      setStatus(tr('entitlement.readOnly'))
      return
    }
    if (!options.bypassElementRestriction) {
      const tab = tabsRef.current.find((item) => item.key === key)
      if (tab) {
        const next = patch(tab.doc)
        if (next !== tab.doc && !tabDocumentChangeAllowed(tab, next)) {
          setStatus(tr('status.elementEditRestricted'))
          return
        }
      }
    }
    patchDocumentBase(key, patch)
  }, [entitlement.editable, patchDocumentBase, setStatus, tabsRef, tr])

  /** 主工具栏「添加或删除按钮」：按组显示/隐藏按钮，结果随即写入系统选项（下次启动仍生效）。 */
  const handleToggleToolbarGroup = useCallback((key: ToolbarGroupKey, visible: boolean) => {
    setOptions((prev) => {
      const next = { ...prev, toolbarGroups: { ...prev.toolbarGroups, [key]: visible } }
      saveOptions(next)
      return next
    })
  }, [])

  /** 帮助 → 查找更新版本：始终发起检查，并如实回报结果（帮助 install_upgrade.html）。 */
  const handleCheckUpdate = useCallback(() => {
    setUpdateResult(null)
    setModal('update')
    setStatus(tr('status.checkingUpdate'))
    void window.maxlabel.update.check().then((result) => {
      setUpdateResult(result)
      setStatus(result.status === 'update' ? tr('status.newVersion', { version: result.latest ?? '' }) : result.status === 'latest' ? tr('status.latestVersion', { version: result.current ?? '' }) : (localizeIpcMessage(options.language, { message: result.message ?? '', messageKey: result.messageKey, messageParams: result.messageParams }) || tr('status.updateFailed')))
    }).catch(() => {
      setUpdateResult({ status: 'unavailable', current: '', message: tr('status.updateUnavailable') })
      setStatus(tr('status.updateFailed'))
    })
  }, [options.language, tr])

  const openUpdateDialog = useCallback((result: UpdateCheckResultDto) => {
    setUpdateResult(result)
    setModal('update')
  }, [])
  // 启动时自动检查更新：按「不提示更新」设置决定是否发起；失败静默（帮助 install_upgrade.html）。
  useUpdateStartup(options.updateCheckOnStartup, openUpdateDialog)
  const updateState = useUpdateState()

  const handleDownloadUpdate = useCallback(() => {
    setStatus(tr('status.updateDownloading'))
    void window.maxlabel.update.download().then((result) => {
      if (!result.ok) setStatus(result.error || tr('status.updateFailed'))
    }).catch((error) => setStatus(String((error as { message?: string }).message ?? error)))
  }, [tr])

  const handleCancelUpdate = useCallback(() => {
    void window.maxlabel.update.cancel().then((result) => {
      if (result.canceled) setStatus(tr('status.updateCanceled'))
    }).catch(() => undefined)
  }, [tr])

  const requestNew = useCallback(() => {
    if (!entitlement.editable) {
      setStatus(tr('entitlement.readOnly'))
      return
    }
    // 模板向导已下线：新建直接进入「选择标签格式」页。
    setModal('new')
  }, [entitlement.editable, tr])

  const hasRunningOperation = () => busy || !!promptDialog || Boolean(activeOperationRef.current?.isCurrent?.())

  const cancelCurrentOperation = useCallback(() => {
    activeOperationTabRef.current = null
    activeOperationRef.current?.cancel()
    const printSettling = cancelPrintWorkflow()
    cancelPreview()
    cancelCommandExport()
    if (!printSettling) setBusy(false)
    setStatus(tr('status.canceling'))
  }, [cancelCommandExport, cancelPreview, cancelPrintWorkflow, tr])

  // 起始页不是文档页，不能把回退用的标签页当作当前文档使用。
  const activeTab = activeDocumentTab ?? tabs[0]
  const doc = !isStart && activeDocumentTab ? activeDocumentTab.doc : undefined
  const activeElementEditMode = !isStart && activeTab
    ? resolveTabElementEditMode(doc, activeTab.elementEditMode)
    : 'full'
  const elementRestricted = !isStart && Boolean(doc) && activeElementEditMode === 'restricted'
  const activeElementPolicy = useMemo(
    () => doc ? tabElementPolicy({ doc, elementEditMode: activeElementEditMode }) : { mode: 'full' as const, editableIds: null },
    [doc, activeElementEditMode]
  )
  const editableElementIds = activeElementPolicy.editableIds
  const isElementEditable = useCallback((id: string | null | undefined): boolean => {
    if (!elementRestricted) return true
    return Boolean(id && editableElementIds?.has(id))
  }, [elementRestricted, editableElementIds])
  const guardedElementEdit = useCallback((action: () => void): boolean => {
    if (elementRestricted) {
      setStatus(tr('status.elementEditRestricted'))
      return false
    }
    action()
    return true
  }, [elementRestricted, setStatus, tr])
  const selectedObj = !isStart && doc ? findObjectById(doc.objects, activeTab.selectedId) ?? null : null
  // 程序标题栏：产品名 + 激活状态 + 版本 + 登录状态 + 当前文档（帮助 interface_interface.html 元素 1）。
  useWindowTitle({
    activated: Boolean(licenseState?.active),
    signedIn: Boolean(mallMember) || cloudSignedIn || entitlement.source === 'member' || entitlement.source === 'member+dongle',
    donglePresent: entitlement.dongle.present,
    loginEmail: titleAccount(mallMember, cloudEmail),
    documentTitle: isStart || !activeDocumentTab ? null : activeDocumentTab.title,
    language: options.language
  })
  const defaultPrinter = useMemo(() => readDefaultPrinter(), [])
  const binding = activeDocumentTab?.localPrinter
  const local = binding && binding.original === doc?.printer ? binding : undefined
  const printer = local?.resolved ?? doc?.printer ?? defaultPrinter
  const queueNotice = local?.unavailable ? tr('print.temporaryPrinter', { name: local.unavailable }) : ''
  const printSelectionRef = useRef({ activeDocumentTab, printer })
  printSelectionRef.current = { activeDocumentTab, printer }
  // 「文件 → 打印」对话框里的「打印机 名称 / 位置」：真机显示的是**系统打印机名 + 它的端口**
  // （`parity/reference/labelshop/probe-63-30-print-dialog.png`：`Microsoft Print to PDF` / `PORTPROMPT:`）。
  // 端口来自主进程的 `Win32_Printer.PortName`（见 `printers:list`），不在这里编造。
  const [systemPrinters, setSystemPrinters] = useState<Array<{ name: string; displayName: string; port?: string; isDefault?: boolean }>>([])
  useEffect(() => onPrinterListChanged(setSystemPrinters), [])
  const refreshSystemPrinters = useCallback(() => {
    loadPrinterList(true)
      .then((result) => { setSystemPrinters(result.printers) })
      .catch(() => { /* 取不到就保留上一次的列表，不把已知设备名降级成占位词。 */ })
  }, [])
  useEffect(() => {
    let alive = true
    // 启动时预取并缓存：新建标签/打印面板打开时不再重复跑 PowerShell。
    loadPrinterList()
      .then((result) => { if (alive) setSystemPrinters(result.printers) })
      .catch(() => { if (alive) setSystemPrinters([]) })
    // 端口枚举（PowerShell）同样在启动时预取：新建标签/打印机设置/USB 解析复用缓存。
    void loadPorts()
    return () => { alive = false }
  }, [])
  const printPrinterInfo = useMemo(() => {
    const wanted = printer?.printerName?.trim() ?? ''
    const isDriverPort = printer?.port?.type === 'driver'
    const findByName = (name: string) => systemPrinters.find((item) => item.name.trim().toLowerCase() === name.toLowerCase())
    // 模板里选了系统打印机（驱动端口）：名称与位置都取这台打印机的真实信息。
    if (wanted && isDriverPort) {
      const match = findByName(wanted)
      if (match) return { label: match.displayName || match.name, position: match.port || printerPositionOf(printer, options.language) }
    }
    // 模板里没有指定打印机：与真机一样回退到**系统默认打印机**，而不是自造占位词。
    if (!wanted && isDriverPort) {
      const fallback = systemPrinters.find((item) => item.isDefault)
      if (fallback) return { label: fallback.displayName || fallback.name, position: fallback.port || '—' }
    }
    // 原版 内置打印机（自带端口配置）：沿用配置里的端口描述。
    return { label: wanted || tr('status.printer'), position: printerPositionOf(printer, options.language) }
  }, [printer, systemPrinters, options.language, tr])
  /** 「查看 → 标签旋转」只改编辑区查看角度，不写进模板、不影响打印/预览/标签设置。 */
  const [viewRotation, setViewRotation] = useState<0 | 90 | 180 | 270>(0)
  useEffect(() => { setViewRotation(0) }, [active])
  const labelRotation = viewRotation
  /** 编辑区上报的越界对象（按实际渲染包围盒）；切到其它标签时按 tab 隔离，避免误提醒。 */
  const [outOfBounds, setOutOfBounds] = useState<{ tab: string; ids: string[] }>({ tab: '', ids: [] })
  const handleOutOfBoundsChange = useCallback((boxes: Array<{ id: string }>) => {
    setOutOfBounds({ tab: active, ids: boxes.map((box) => box.id) })
  }, [active])
  const outOfBoundsCount = outOfBounds.tab === active ? outOfBounds.ids.length : 0
  const [printWarning, setPrintWarning] = useState<{ test: boolean; count?: number; values: Record<string, string>; selection?: PrintSelection } | null>(null)
  const {
    canUndo: canUndoBase,
    canRedo: canRedoBase,
    applyDocument: applyDocumentBase,
    resetMutationGrouping,
    forgetDocument,
    rebaseHistory,
    undo: undoBase,
    redo: redoBase
  } = useDocumentHistory(activeTab?.key ?? START, doc, setActiveDoc, setStatus, tr)
  const canUndo = entitlement.editable && canUndoBase
  const canRedo = entitlement.editable && canRedoBase
  const applyDocument = useCallback((mutation: DocumentMutation, options: DocumentMutationOptions = {}) => {
    if (!entitlement.editable) {
      setStatus(tr('entitlement.readOnly'))
      return
    }
    if (!options.bypassElementRestriction) {
      const tab = tabsRef.current.find((item) => item.key === active)
      if (tab) {
        const next = mutation(tab.doc)
        if (next !== tab.doc && !tabDocumentChangeAllowed(tab, next)) {
          setStatus(tr('status.elementEditRestricted'))
          return
        }
      }
    }
    applyDocumentBase(mutation, options)
  }, [active, applyDocumentBase, entitlement.editable, setStatus, tabsRef, tr])
  const activeCloudOrigin = !isStart && activeTab ? activeTab.cloudOrigin : undefined
  const selectedObjTopLevel = Boolean(doc && selectedObj && doc.objects.some((object) => object.id === selectedObj.id))
  const canConfigureOpenElement = entitlement.editable && selectedObjTopLevel && canConfigureOpenElements(activeCloudOrigin, elementRestricted)
  const selectedElementOpen = Boolean(doc && selectedObj && selectedObjTopLevel && Array.isArray(doc.openObjectIds) && doc.openObjectIds.includes(selectedObj.id))
  const toggleOpenElement = useCallback((id: string, open: boolean) => {
    if (!canConfigureOpenElements(tabsRef.current.find((item) => item.key === active)?.cloudOrigin, elementRestricted)) {
      setStatus(tr('status.elementEditRestricted'))
      return
    }
    applyDocument((current) => setOpenElement(current, id, open), { coalesceKey: `open-element:${id}` })
    setStatus(tr(open ? 'status.elementOpened' : 'status.elementClosed'))
  }, [active, applyDocument, elementRestricted, setStatus, tabsRef, tr])
  const toggleSelectedElementOpen = useCallback(() => {
    if (!selectedObj) return
    toggleOpenElement(selectedObj.id, !selectedElementOpen)
  }, [selectedElementOpen, selectedObj, toggleOpenElement])
  const setPrintAdvanced = useCallback((patch: Partial<PrintAdvancedOptions>) => {
    const next = { ...dbAdvRef.current, ...patch }
    dbAdvRef.current = next
    setDbAdv(next)
    savePrintAdvanced(next)
    applyDocument((current) => ({ ...current, printAdvanced: next }), { coalesceKey: 'print-advanced' })
  }, [applyDocument])
  const docPrintAdvanced = doc?.printAdvanced
  useEffect(() => {
    // 模板自带高级打印选项时以模板为准；老模板没有该字段时沿用本机默认。
    const next = docPrintAdvanced ?? loadPrintAdvanced()
    dbAdvRef.current = next
    setDbAdv(next)
  }, [active, docPrintAdvanced])
  const undo = useCallback(() => {
    if (!entitlement.editable) {
      setStatus(tr('entitlement.readOnly'))
      return
    }
    undoBase()
  }, [entitlement.editable, setStatus, tr, undoBase])
  const redo = useCallback(() => {
    if (!entitlement.editable) {
      setStatus(tr('entitlement.readOnly'))
      return
    }
    redoBase()
  }, [entitlement.editable, setStatus, tr, redoBase])
  const setLabelRotation = useCallback((rotation: 0 | 90 | 180 | 270) => {
    if (isStart) return
    setViewRotation(rotation)
  }, [isStart])
  /** 对齐栏标签旋转按钮：每次点击在当前角度上累加（270 = 左转 90°，90 = 右转 90°）。 */
  const rotateLabelBy = useCallback((delta: 90 | 180 | 270) => {
    if (isStart) return
    setViewRotation((prev) => ((prev + delta) % 360) as 0 | 90 | 180 | 270)
  }, [isStart])

  const { selectedIds, handleAlign, handleRotate, handleSame, handleCenter, handleDist, handleOrder, handleSnap, handleGroup, handleUngroup } = useEditorTransformCommands({
    active,
    activeTab,
    doc,
    canvasRef,
    patchTab,
    applyDocument,
    setStatus,
    tr,
    language: options.language,
    requestSelection
  })
  const selectedObjectIds = selectedIds()
  const selectionLocked = selectedObjectIds.length > 0 && selectedObjectIds.every((id) => {
    const object = doc ? findObjectById(doc.objects, id) : undefined
    return object?.locked === true
  })
  const baseEditorState = editorAvailability({
    isStart,
    editable: entitlement.editable,
    hasDatabase: Boolean(doc && Object.keys(doc.datasets ?? {}).length > 0),
    selectionCount: selectedObjectIds.length,
    selectedGroup: selectedObj?.type === 'group' && selectedObjectIds.length === 1
  })
  const editorState = elementRestricted
    ? { ...baseEditorState, canGroup: false, canUngroup: false }
    : baseEditorState
  const lockedElementIds = elementRestricted && doc
    ? doc.objects.filter((object) => !isElementEditable(object.id)).map((object) => object.id)
    : undefined

  const activeLayerId = activeDocumentTab?.activeLayerId ?? DEFAULT_LAYER_ID
  const setActiveLayer = useCallback((id: string | null) => {
    patchTab(active, (tab) => ({ ...tab, activeLayerId: id }))
  }, [active, patchTab])
  const openLayerDialog = useCallback((mode: 'rename' | 'properties') => {
    if (!doc) return
    const layers = normalizeLayers(doc.layers)
    const layer = layerById(layers, activeLayerId) ?? layers[0]
    if (layer) setLayerDialog({ mode, layer })
  }, [activeLayerId, doc])

  const {
    addImageFile,
    appendObject,
    updateObject,
    updateObjects,
    handleSync,
    deleteObject,
    deleteObjects,
    toggleVisible,
    reorderObject,
    copySelected,
    duplicateAt,
    pasteClipboard,
    handleCut,
    handleLockToggle,
    moveSelectedBy,
    canPaste,
    createLayer,
    renameLayerById,
    deleteLayerById,
    copyLayerById,
    moveLayerById,
    toggleLayerVisible,
    toggleLayerLock,
    moveObjectsToLayerById
  } = useDocumentCommands({
    active, doc, selectedObj, selectedIds, patchTab, applyDocument,
    activeLayerId, setActiveLayer, setStatus, tr, language: options.language,
    activeTab, keyboardValues, allowScript
  })

  // 帮助 config_general.html：「不选中非打印对象」开启时具有非打印输出属性的对象不能被选中，
  // 仅作为背景显示。返回值是最终生效的选中对象 id，供画布层决定是否继续（如双击开属性页）。
  const handleSelectObject = useCallback((id: string | null): string | null => {
    const candidate = id && doc ? findObjectById(doc.objects, id) : undefined
    if (id && elementRestricted && !isElementEditable(id)) {
      setStatus(tr('status.elementEditRestricted'))
      return null
    }
    const nextId = options.deselectNonPrintable && candidate?.suppressPrint ? null : id
    patchTab(active, (tab) => tab.selectedId === nextId ? tab : { ...tab, selectedId: nextId })
    setSelectionRequest((pending) => pending ? null : pending)
    return nextId
  }, [active, doc, elementRestricted, isElementEditable, options.deselectNonPrintable, patchTab, setStatus, tr])

  // ---------- 文档操作 ----------
  const handleTool = useCallback(
    (t: string) => {
      if (t !== 'select' && !entitlement.editable) {
        setStatus(tr('entitlement.readOnly'))
        return
      }
      if (t !== 'select' && elementRestricted) {
        setStatus(tr('status.elementEditRestricted'))
        return
      }
      if (t === 'data') {
        patchTab(active, (tab) => ({ ...tab, tool: 'data' }))
        setStatus(tr('status.dataTool'))
        return
      }
      if (t === 'image') {
        patchTab(active, (tab) => ({ ...tab, tool: 'image' }))
        setStatus(tr('status.dragImage'))
        return
      }
      patchTab(active, (tab) => ({ ...tab, tool: t }))
      setStatus(t === 'select' ? tr('status.selectTool') : tr('status.placeObject', { tool: t }))
    },
    [active, elementRestricted, entitlement.editable, patchTab, tr]
  )

  /** 图形面板选中某个形状后，切到图形工具并记住它。 */
  const handleShapeTool = useCallback((shape: RectShape) => {
    setShapeKind(shape)
    handleTool('rect')
  }, [handleTool])

  const handleCreateAt = useCallback(
    (type: string, mmX: number, mmY: number) => {
      if (!entitlement.editable) {
        setStatus(tr('entitlement.readOnly'))
        return
      }
      if (elementRestricted) {
        setStatus(tr('status.elementEditRestricted'))
        return
      }
      const created = createLabelObject(type as ObjType | 'diagonal', mmX, mmY, { tableKeepSize: options.tableKeepSizeOnResize })
      if (!created) return
      if (created.type === 'rect') created.shape = shapeKind
      const addObject = (obj: LabelObject) => {
        // 新建对象一律收进标签范围
        appendObject(doc ? clampObjectToLabel(obj, doc.widthMm, doc.heightMm) : obj)
        if (type === 'data') {
          setPropsTab('datasource')
          setModal('changedata')
        } else if (options.autoOpenObjectProps) {
          // 真机「系统设置 → 常规 → 新建对象后自动打开属性页」
          setModal('props')
        }
      }
      if (created.type === 'barcode') {
        // 先按默认框落对象：点击后要能立刻选中/编辑（测量 bwip 是异步的，等它回来再建
        // 会让人误以为没建出来，Alt+Enter/打印都可能扑空）。
        const placed = doc ? clampObjectToLabel(created, doc.widthMm, doc.heightMm) : created
        addObject(placed)
        // 实测条宽回来后再把默认框收正；只改「用户还没动过」的那一个对象。
        void measureBarcodeFrameMm(
          created,
          resolveObjectText(created),
          doc?.printer?.dpi && doc.printer.dpi > 0 ? doc.printer.dpi : 203
        ).then((size) => {
          if (!size) return
          const w = round2(size.widthMm)
          const h = round2(size.heightMm)
          if (Math.abs(w - placed.w) < 0.01 && Math.abs(h - placed.h) < 0.01) return
          applyDocument((current) => {
            const index = current.objects.findIndex((object) => object.id === created.id)
            if (index < 0) return current
            const object = current.objects[index]
            const untouched = Math.abs(object.w - placed.w) < 1e-6
              && Math.abs(object.h - placed.h) < 1e-6
              && Math.abs(object.x - placed.x) < 1e-6
              && Math.abs(object.y - placed.y) < 1e-6
            if (!untouched) return current
            const sized = clampObjectToLabel({ ...created, w, h }, current.widthMm, current.heightMm)
            const objects = current.objects.slice()
            objects[index] = { ...object, w: sized.w, h: sized.h, x: sized.x, y: sized.y }
            return { ...current, objects }
          }, { coalesceKey: `barcode-size-${created.id}` })
        })
        return
      }
      addObject(created)
    },
    [appendObject, applyDocument, elementRestricted, entitlement.editable, options.autoOpenObjectProps, options.tableKeepSizeOnResize, shapeKind, tr]
  )

  /** 拖拽绘制：以指定 mm 坐标和尺寸创建对象（dir 为拖拽方向，用于斜线的点对点语义） */
  const handleCreateRect = useCallback(
    (type: string, mmX: number, mmY: number, mmW: number, mmH: number, dir?: { fromLeft: boolean; fromTop: boolean }) => {
      if (!entitlement.editable) {
        setStatus(tr('entitlement.readOnly'))
        return
      }
      if (elementRestricted) {
        setStatus(tr('status.elementEditRestricted'))
        return
      }
      const obj = createLabelObject(type as ObjType | 'diagonal', mmX, mmY, { tableKeepSize: options.tableKeepSizeOnResize })
      if (obj) {
        obj.w = round2(mmW)
        obj.h = round2(mmH)
        if (obj.type === 'rect') obj.shape = shapeKind
        // 文字/条码最小高度约束
        if (obj.type === 'text' && obj.h < 3) obj.h = 3
        if (obj.type === 'barcode' && obj.h < 5) obj.h = 5
        // 帮助 label_object_create_drag.html：直线工具只能创建水平或垂直的线条，
        // 「通过向不同的方向拖动鼠标指针，可以创建水平或垂直的线条」——按拖动主轴吸附；
        // 斜线工具保留拖拽出的包围盒，渲染为任意角度斜线（label_object_line.html）。
        if (type === 'line') {
          if (mmH > mmW) obj.w = 0
          else obj.h = 0
        }
        // 斜线：沿拖拽方向绘制（一个点拉到另一个点）。模型只有包围盒，
        // 因此用 flipY 区分两条对角线：右下/左上为默认方向，右上/左下需要镜像。
        if (type === 'diagonal' && dir && dir.fromLeft !== dir.fromTop) obj.flipY = true
        // 拖拽出来的框同样收进标签范围，避免"拖到边界外"留下越界对象
        appendObject(doc ? clampObjectToLabel(obj, doc.widthMm, doc.heightMm) : obj)
        // 真机「系统设置 → 常规 → 新建对象后自动打开属性页」勾选时，新建对象后立即弹出属性对话框
        if (options.autoOpenObjectProps) setModal('props')
      }
    },
    [appendObject, elementRestricted, entitlement.editable, options.autoOpenObjectProps, options.tableKeepSizeOnResize, shapeKind, tr]
  )

  /** 画布右键菜单回调 */
  const handleContextMenu = useCallback(
    (x: number, y: number, hasSelection: boolean, selectionCount: number) => {
      setContextMenu({ visible: true, x, y, hasSelection, selectionCount })
    },
    []
  )

  /** 双击对象 → 打开与 Alt+Enter 共用的模态属性对话框 */
  const handleDoubleClick = useCallback(
    (objId: string) => {
      if (!entitlement.editable) {
        setStatus(tr('entitlement.readOnly'))
        return
      }
      if (elementRestricted && !isElementEditable(objId)) {
        setStatus(tr('status.elementEditRestricted'))
        return
      }
      patchTab(active, (t) => ({ ...t, selectedId: objId }))
      // 条码（含二维码）双击默认打开「条码」属性页；其他对象回到默认首屏。
      const target = doc ? findObjectById(doc.objects, objId) : undefined
      setPropsTab(target?.type === 'barcode' ? 'barcode' : '')
      setModal('props')
    },
    [active, doc, elementRestricted, entitlement.editable, isElementEditable, patchTab, setStatus, tr]
  )

  /** 双击画布空白区域 → 「标签格式设置」（系统设置可关闭；只读时提示）。 */
  const handleBlankDoubleClick = useCallback(() => {
    if (!entitlement.editable) {
      setStatus(tr('entitlement.readOnly'))
      return
    }
    if (elementRestricted) {
      setStatus(tr('status.elementEditRestricted'))
      return
    }
    setModal('labelFormat')
  }, [elementRestricted, entitlement.editable, setStatus, tr])

  const handleAddImage = useCallback(() => {
    if (!entitlement.editable) {
      setStatus(tr('entitlement.readOnly'))
      return
    }
    if (elementRestricted) {
      setStatus(tr('status.elementEditRestricted'))
      return
    }
    fileInputRef.current?.click()
  }, [elementRestricted, entitlement.editable, setStatus, tr])

  /** 选择 PDF 文件并把其中一页作为图片导入：先读原始字节，页码/预览在弹窗里确认。 */
  const handleImportPdf = useCallback(async () => {
    if (!entitlement.editable) {
      setStatus(tr('entitlement.readOnly'))
      return
    }
    if (elementRestricted) {
      setStatus(tr('status.elementEditRestricted'))
      return
    }
    if (!doc) {
      setStatus(tr('status.createOrOpenFirst'))
      return
    }
    try {
      const picked = await window.maxlabel.pickFile({ filters: [{ name: translate(options.language, 'dialog.filter.pdfFiles'), extensions: ['pdf'] }] })
      if (!picked.ok || !picked.path) {
        if (picked.message) {
          setStatus(localizeIpcMessage(options.language, { message: picked.message, messageKey: picked.messageKey }) || tr('error.fileAccess'))
        }
        return
      }
      const file = await window.maxlabel.readPdfFile(picked.path)
      if (!file.ok || !file.base64) {
        setStatus(tr('status.pdfImportFailed', { message: file.message ?? tr('common.unknownError') }))
        return
      }
      const binary = atob(file.base64)
      const bytes = new Uint8Array(binary.length)
      for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
      setPdfImport({ fileName: file.fileName ?? picked.path.split(/[\/]/).pop() ?? 'PDF', data: bytes })
    } catch (error) {
      setStatus(tr('status.pdfImportFailed', { message: localizedError(error) }))
    }
  }, [doc, elementRestricted, entitlement.editable, localizedError, options.language, setStatus, tr])

  const handlePdfImportConfirm = useCallback(({ pageNumber, rendered }: { pageNumber: number; rendered: { dataUrl: string; widthMm: number; heightMm: number } }) => {
    setPdfImport(null)
    if (!doc) return
    const box = fitPdfPageIntoLabel(
      { widthMm: rendered.widthMm, heightMm: rendered.heightMm },
      { widthMm: doc.widthMm, heightMm: doc.heightMm }
    )
    if (!box) {
      setStatus(tr('status.pdfImportFailed', { message: tr('error.invalidTemplate') }))
      return
    }
    appendObject({
      id: uid(),
      type: 'image',
      ...box,
      rotation: 0,
      src: rendered.dataUrl,
      imgType: 'embed',
      imageFit: 'fit',
      keepAspect: true,
      imageAlign: 'center',
      widthPercent: 100,
      heightPercent: 100,
      // PDF 页是文档：保留页面白底；打印按阈值转黑白，避免细线/小字被抖动打散。
      backgroundTransparent: false,
      monoMode: 'threshold'
    })
    setStatus(tr('status.pdfImported', { page: pageNumber }))
  }, [appendObject, doc, setStatus, tr])

  // 启动行为（帮助 config_general.html A-182/A-262）：「启动时打开新建标签」勾选时每次启动都
  // 直接进「选择标签格式」页（模板向导已于 015 下线）；未勾选时仅在首次启动打开一次「新手入门」引导。
  useEffect(() => {
    try {
      if (!normalStartup) return
      const firstRun = !localStorage.getItem('maxlabel.firstRun')
      if (firstRun) localStorage.setItem('maxlabel.firstRun', '1')
      if (options.startWithWizard) requestNew()
      else if (firstRun) setModal('getstarted')
    } catch {
      /* 忽略 */
    }
  }, [normalStartup, options.startWithWizard, requestNew])

  const selectAll = useCallback(() => {
    const fc = canvasRef.current
    if (!fc) return
    // 只选当前文档里可见、可选中的真实对象；辅助层（背景/网格/参考线/拖拽预览）一律排除。
    const objs = fc.getObjects().filter((x: any) => {
      const id = String(x.dataId ?? '')
      return id !== '' && !id.startsWith('__') && x.visible !== false && x.selectable !== false
    })
    if (!objs.length) return
    fc.discardActiveObject()
    fc.setActiveObject(new fabric.ActiveSelection(objs, { canvas: fc }))
    fc.requestRenderAll()
  }, [])

  // ---------- 数据库记录导航 ----------
  const dbRecordCount = useMemo(() => {
    const name = activeTab?.datasetName && doc?.datasets?.[activeTab.datasetName] ? activeTab.datasetName : Object.keys(doc?.datasets ?? {})[0]
    return name ? (doc?.datasets?.[name]?.rows.length ?? 0) : 0
  }, [activeTab?.datasetName, doc])

  const dbCols = useMemo(() => {
    const name = activeTab?.datasetName && doc?.datasets?.[activeTab.datasetName] ? activeTab.datasetName : Object.keys(doc?.datasets ?? {})[0]
    return name ? (doc?.datasets?.[name]?.columns ?? []) : []
  }, [activeTab?.datasetName, doc])
  const dbRows = useMemo(() => {
    const name = activeTab?.datasetName && doc?.datasets?.[activeTab.datasetName] ? activeTab.datasetName : Object.keys(doc?.datasets ?? {})[0]
    return name ? (doc?.datasets?.[name]?.rows ?? []) : []
  }, [activeTab?.datasetName, doc])

  const setRecord = useCallback(
    (idx: number) => {
      const n = Math.max(0, Math.min(dbRecordCount - 1, idx))
      patchTab(active, (t) => ({ ...t, recordIdx: n }))
      setStatus(tr('status.dbRecord', { current: dbRecordCount ? n + 1 : 0, total: dbRecordCount }))
    },
    [dbRecordCount, active, patchTab, tr]
  )

  /** 数据库内容更新后把当前标签序号/定位回到第一条（不改状态栏，避免覆盖更新提示）。 */
  const resetDbRecord = useCallback(() => {
    patchTab(active, (tab) => tab.recordIdx === 0 ? tab : { ...tab, recordIdx: 0 })
  }, [active, patchTab])

  // 定位记录与右侧快捷搜索框共用同一套查找条件；默认按字段内容查找。
  const [locateSearch, setLocateSearch] = useState<LocateSearchState>(DEFAULT_LOCATE_SEARCH)
  const updateLocateSearch = useCallback((patch: Partial<LocateSearchState>) => {
    setLocateSearch((prev) => ({ ...prev, ...patch }))
  }, [])
  const effectiveLocateSearch = useMemo<LocateSearchState>(() => ({
    ...locateSearch,
    field: locateSearch.field && dbCols.includes(locateSearch.field) ? locateSearch.field : (dbCols[0] ?? '')
  }), [locateSearch, dbCols])
  const quickLocateRecord = useCallback(() => {
    const result = locateRecordIndex(
      { ...effectiveLocateSearch, mode: 'field' },
      { total: dbRecordCount, cols: dbCols, rows: dbRows, currentIndex: activeTab?.recordIdx ?? 0 }
    )
    if (result.ok) setRecord(result.index)
    return result
  }, [effectiveLocateSearch, dbRecordCount, dbCols, dbRows, activeTab?.recordIdx, setRecord])

  // ---------- 显示 / 缩放 ----------
  const setZoomBy = useCallback(
    (z: number) => {
      patchTab(active, (t) => ({ ...t, zoom: Math.max(MIN_ZOOM, Math.min(4, z)), zoomMode: 'manual' }))
    },
    [active, patchTab]
  )
  const handleZoomIn = useCallback(() => {
    const z = activeTab?.zoom ?? 1
    const next = ZOOM_LEVELS.find((x) => x > z + 0.001) ?? ZOOM_LEVELS[ZOOM_LEVELS.length - 1]
    setZoomBy(next)
  }, [activeTab?.zoom, setZoomBy])
  const handleZoomOut = useCallback(() => {
    const z = activeTab?.zoom ?? 1
    const next = [...ZOOM_LEVELS].reverse().find((x) => x < z - 0.001) ?? MIN_ZOOM
    setZoomBy(next)
  }, [activeTab?.zoom, setZoomBy])
  const handleFit = useCallback(
    (mode: 'w' | 'h' | 'win') => {
      if (!doc) return
      patchTab(active, (t) => ({ ...t, zoomMode: mode }))
      setStatus(mode === 'win' ? tr('status.fitWindow') : mode === 'w' ? tr('status.fitWidth') : tr('status.fitHeight'))
    },
    [doc, active, patchTab, tr]
  )

  // ---------- 模板 ----------
  const saveDbSecret = useCallback(async (connection: DbConnectionConfig, password?: string, remove?: boolean) => {
    const { id } = connection
    const previous = dbSecretOperationsRef.current.get(id) ?? Promise.resolve()
    const operation = previous.catch(() => {}).then(async () => {
      try {
        const result = await window.maxlabel.db.saveSecret({ ...connection }, password, remove)
        if (!result?.ok) setStatus(tr('status.credentialFailed', { message: localizeIpcMessage(options.language, { message: result?.error ?? '', messageKey: result?.messageKey, messageParams: result?.messageParams }) || tr('status.secureStorageUnavailable') }))
      } catch (error) {
        setStatus(tr('status.credentialFailed', { message: localizedError(error) }))
      }
    })
    const settled: Promise<void> = operation.finally(() => {
      if (dbSecretOperationsRef.current.get(id) === settled) dbSecretOperationsRef.current.delete(id)
    })
    dbSecretOperationsRef.current.set(id, settled)
    await settled
  }, [options.language, tr])

  const openDoc = useCallback((d: LabelDoc, title?: string, path?: string, cloudOrigin?: CloudOrigin, diskVersion?: string) => {
    const pendingOwner = path && pendingSavePathsRef.current.get(canonicalDocumentPath(path))
    if (pendingOwner && tabsRef.current.some((tab) => tab.key === pendingOwner)) {
      setActive(pendingOwner)
      setStatus(tr('status.fileSaving'))
      return
    }
    const existing = path && tabsRef.current.find((tab) => tab.path && canonicalDocumentPath(tab.path) === canonicalDocumentPath(path))
    if (existing) {
      setActive(existing.key)
      addRecent(existing.title, existing.path!)
      setStatus(tr('status.switchedFile'))
      return
    }
    const marked = cloudOrigin
      ? withElementEditMarker(d, { cloudScope: cloudOrigin.scope, cloudCanEdit: cloudOrigin.canEdit })
      : d
    const safeDocument = redactDocumentSecrets(normalizeDocument(marked))
    const fallback = readDefaultPrinter()
    const resolved = pruneUnavailablePrinter(safeDocument, {
      builtInNames: installedBuiltInPrinters().map(entry => entry.name),
      systemPrinters: peekPrinterList()?.printers ?? [],
      defaultPrinter: fallback
    })
    const localPrinter = resolved === safeDocument ? undefined : {
      original: safeDocument.printer, resolved: resolved.printer,
      unavailable: resolved.printer === fallback ? safeDocument.printer?.printerName : undefined
    }
    const elementEditMode: ElementEditMode = elementEditModeOnOpen(safeDocument, {
      cloudScope: cloudOrigin?.scope,
      cloudCanEdit: cloudOrigin?.canEdit
    })
    const key = uid()
    const name = title ?? safeDocument.name ?? tr('common.untitledLabel')
    setTabs((ts) => [...ts, { key, title: name, doc: safeDocument, localPrinter, diskVersion, selectedId: null, count: 1, copies: 1, datasetName: '', zoom: 1, tool: 'select', recordIdx: 0, startLabel: 1, path, ...(cloudOrigin ? { cloudOrigin } : {}), elementEditMode, dirty: false, revision: 0 }])
    setActive(key)
    setSelectedIn(key, null)
    // 原版 的“最近的文件”只记录已打开/保存的文件；新建的未命名文档不进入该列表。
    if (path) addRecent(name, path)
  }, [addRecent, setActive, tabsRef, tr])

  function setSelectedIn(key: string, sel: string | null) {
    patchTab(key, (t) => t.selectedId === sel ? t : { ...t, selectedId: sel })
  }

  /** 云端内容（msdx / 原版 lsdx / 旧归档 JSON）统一入口：lsdx 走导入，归档 JSON 只提示另存。 */
  const loadCloudContent = useCallback(async (content: string, name?: string, cloudOrigin?: CloudOrigin) => {
    try {
      const kind = cloudContentKind(content, name)
      if (kind === 'lsdx') {
        const imported = await importLsdx(content, name ?? '导入模板.lsdx', {})
        const loaded = await prepareOpenedTemplate(imported.doc)
        openDoc(loaded, loaded.name, undefined, cloudOrigin)
        setModal(null)
        setStatus(tr('status.cloudTemplateLoaded', { name: loaded.name }))
        if (imported.warnings.length) { setImportWarnings(imported.warnings); setModal('importwarn') }
        return
      }
      if (kind === 'archive-json') {
        setStatus(tr('status.archiveNotEditable'))
        return
      }
      const loaded = await prepareOpenedTemplate(fromDocJson(content))
      openDoc(loaded, loaded.name, undefined, cloudOrigin)
      setModal(null)
      setStatus(tr('status.cloudTemplateLoaded', { name: loaded.name }))
    } catch (err) { setStatus(tr('status.cloudTemplateInvalid', { message: localizedError(err) })) }
  }, [localizedError, openDoc, tr])

  const handleNewFromDialog = (w: number, h: number, paper?: import('../../shared/domain/paper').PaperGeometry, printerName?: string, format?: LabelFormatSelection) => {
    if (!entitlement.editable) {
      setStatus(tr('entitlement.readOnly'))
      setModal(null)
      return
    }
    const b = blankTemplate()
    b.widthMm = w
    b.heightMm = h
    const basePrinter = readDefaultPrinter()
    const hasSavedPrinter = hasDefaultPrinterPreference()
    // 内置驱动打印机（软件自带条目）没有 Windows 队列，端口由它自己的配置（USB）决定。
    const chosenBuiltIn = printerName ? installedBuiltInPrinters().some((entry) => entry.name === printerName) : false
    const queuePort = printerName && !chosenBuiltIn
      ? systemPrinters.find((item) => item.name.trim().toLowerCase() === printerName.trim().toLowerCase())?.port
      : undefined
    b.printer = {
      ...basePrinter,
      driver: hasSavedPrinter ? basePrinter.driver : options.defaultCommandSet,
      dpi: hasSavedPrinter ? basePrinter.dpi : options.defaultDpi,
      port: defaultNewLabelPort(options.defaultPrintMode, basePrinter.port, {
        systemPrinterName: chosenBuiltIn ? undefined : printerName,
        queuePort
      }),
      ...(printerName ? { printerName } : {})
    }
    const formatted = applyLabelFormatToDoc(b, format, paper, {
      rows: options.labelRows,
      cols: options.labelCols,
      rowGapMm: options.rowGapMm,
      colGapMm: options.colGapMm,
      labelShape: options.labelShape
    })
    b.formatKind = formatted.formatKind
    b.layout = formatted.layout
    const n = tabs.length
    openDoc(b, tr('tab.newLabel', { n: n + 1 }))
    setModal(null)
    setStatus(tr('status.newLabel', { w, h }))
  }

  /** 「标签格式设置」：把新格式写到当前标签上，保留已有对象位置/尺寸（不新建文档）。 */
  const handleApplyLabelFormat = (w: number, h: number, paper?: import('../../shared/domain/paper').PaperGeometry, _printerName?: string, format?: LabelFormatSelection) => {
    if (!entitlement.editable) {
      setStatus(tr('entitlement.readOnly'))
      setModal(null)
      return
    }
    if (elementRestricted) {
      setStatus(tr('status.elementEditRestricted'))
      setModal(null)
      return
    }
    // 「标签格式设置」里选中的打印机同样落到当前文档（对话框已把完整配置写进共享偏好）。
    applyDocument((current) => {
      const layout = current.layout
      const next = applyLabelFormatToDoc(current, format, paper, {
        rows: layout?.rows ?? 1,
        cols: layout?.cols ?? 1,
        rowGapMm: layout?.rowGapMm ?? 0,
        colGapMm: layout?.colGapMm ?? 0,
        labelShape: layout?.shape ?? options.labelShape
      })
      // 只是改格式（例如打印位置微调）而打印机没换时，保留文档现有打印机配置，
      // 不要用全局默认偏好整份覆盖（默认偏好可能带内置 BTP 的 rotate180）。
      const selectedName = (_printerName ?? '').trim().toLowerCase()
      const currentName = (current.printer?.printerName ?? '').trim().toLowerCase()
      const formatPrinter = selectedName && selectedName !== currentName ? readDefaultPrinter() : undefined
      return {
        ...next,
        widthMm: w,
        heightMm: h,
        ...(formatPrinter ? { printer: formatPrinter } : {})
      }
    })
    setModal(null)
    setStatus(tr('status.formatApplied', { w, h }))
  }

  const showOpenError = (error: unknown, recent = false) => {
    const message = tr(recent ? 'status.recentOpenFailed' : 'status.openFailed', { message: localizedError(error) })
    setStatus(message)
    setOpenError(message)
  }

  const openLocalContent = async (filePath: string, content: string, recent = false, diskVersion?: string) => {
    const isLsdx = filePath.toLowerCase().endsWith('.lsdx') || looksLikeLsdx(content)
    let d: LabelDoc
    let warnings: string[] = []
    if (isLsdx) {
      const imp = await importLsdx(content, filePath.split(/[\\/]/).pop() ?? tr('common.labelFile'), { sourcePath: filePath })
      d = imp.doc
      warnings = imp.warnings
    } else {
      d = resolveDocumentImagePaths(fromDocJson(content), filePath)
    }
    if (!d || typeof d.widthMm !== 'number' || !Array.isArray(d.objects)) throw new Error(tr('error.invalidTemplate'))
    const ready = await prepareOpenedTemplate(d)
    // 文档里仍是默认「未命名标签」时，页签用本地文件的模板名。
    const title = storedTemplateName(ready.name, filePath, tr('common.untitledLabel'))
    openDoc(
      ready,
      title,
      isLsdx ? undefined : filePath, undefined, isLsdx ? undefined : diskVersion
    )
    if (isLsdx && filePath) addRecent(title, filePath)
    setStatus(tr(recent ? 'status.recentOpened' : 'status.opened', { path: filePath }) + (warnings.length ? tr(recent ? 'status.recentWarningsInline' : 'status.openWarningsInline', { count: warnings.length }) : ''))
    if (warnings.length) {
      setImportWarnings(warnings)
      setModal('importwarn')
    }
  }

  const handleOpenLocalFile = async () => {
    try {
      const r = await window.maxlabel.openTemplate(options.language)
      if (r.canceled) return
      if (!r.content) throw new Error(localizeIpcMessage(options.language, { message: r.message ?? '', messageKey: r.messageKey }) || tr('error.templateRead'))
      setOpeningFile(r.filePath ?? '')
      await openLocalContent(r.filePath ?? '', r.content, false, r.diskVersion)
    } catch (err) {
      showOpenError(err)
    } finally {
      setOpeningFile('')
    }
  }

  /** 文件/起始页「打开」：先进入统一打开页，由本机文件入口再调用原生选择器。 */
  const handleOpen = async () => { setModal('openTemplate') }

  /** 覆盖云端模板；原文件是 .lsdx 时按需求删除旧文件，新建同名 .msdx。 */
  const overwriteCloudTemplate = useCallback(async (tab: DocTab, origin: CloudOrigin): Promise<void> => {
    try {
      const { context } = origin
      const cloudName = /\.lsdx$/i.test(origin.name)
        ? `${origin.name.replace(/\.lsdx$/i, '')}.msdx`
        : origin.name
      // 云端模板名也写进文档，页签与后续打开都显示这个名字。
      const content = toMsdx({ ...tab.doc, name: cloudName })
      let nextOrigin = origin
      if (/\.lsdx$/i.test(origin.name)) {
        const name = cloudName
        const created = await window.maxlabel.share.content.create(context, {
          scope: origin.scope,
          folderId: origin.folderId ?? undefined,
          contentType: 1,
          name,
          content,
          widthMm: tab.doc.widthMm,
          heightMm: tab.doc.heightMm
        })
        if (!created.ok) {
          throw new Error(created.error || tr('templateLibrary.save.failed'))
        }
        const id = created.id
        if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0 || id === origin.id) {
          throw new Error(tr('status.cloudSaveMissingId'))
        }
        nextOrigin = { ...origin, id, name, pendingLsdxDeleteId: origin.id }
        // 新模板已保存。把待删除的旧文件 ID 和新保存目标一起留给后续重试。
        patchTab(tab.key, (latest) => ({ ...latest, title: name, doc: { ...latest.doc, name }, cloudOrigin: nextOrigin, dirty: true }))
      } else {
        const updated = await window.maxlabel.share.content.update(context, {
          id: origin.id,
          scope: origin.scope,
          contentType: 1,
          name: origin.name,
          content,
          widthMm: tab.doc.widthMm,
          heightMm: tab.doc.heightMm
        })
        if (!updated.ok) {
          throw new Error(updated.error || tr('templateLibrary.save.failed'))
        }
        patchTab(tab.key, (latest) => ({ ...latest, title: cloudName, doc: { ...latest.doc, name: cloudName } }))
      }
      const oldId = nextOrigin.pendingLsdxDeleteId
      if (oldId !== undefined) {
        let cleanupError: string | undefined
        try {
          const removed = await window.maxlabel.share.content.delete(context, oldId)
          if (!removed.ok) cleanupError = removed.error || ''
        } catch (error) {
          cleanupError = localizedError(error)
        }
        if (cleanupError !== undefined) {
          throw new Error(tr('status.cloudSaveCleanupPending', { name: nextOrigin.name, message: cleanupError }))
        }
        nextOrigin = { ...nextOrigin, pendingLsdxDeleteId: undefined }
      }
      patchTab(tab.key, (latest) => latest.revision === tab.revision
        ? { ...latest, cloudOrigin: nextOrigin, dirty: false }
        : { ...latest, cloudOrigin: nextOrigin })
      setStatus(tr('status.cloudSaved', { name: nextOrigin.name }))
    } catch (err) {
      const message = localizedError(err)
      setStatus(tr('status.cloudSaveFailed', { message }))
      throw new Error(message)
    }
  }, [localizedError, patchTab, tr])

  const saveTab = useCallback(async (tab: DocTab, saveAs = false): Promise<boolean> => {
    if (!entitlement.editable) {
      setStatus(tr('entitlement.readOnly'))
      return false
    }
    return saveQueuesRef.current.run(tab.key, () => saveQueuesRef.current.run('workspace-save-path', async () => {
      const initial = tabsRef.current.find((item) => item.key === tab.key)
      if (!initial) return false
      const unconfirmedCloudSaves = new Map<string, { content: string; revision: number }>()

      const commit = async (choice: TemplateSaveChoice): Promise<boolean> => {
        // Read the latest snapshot when confirming, including any pending legacy cloud cleanup.
        const current = tabsRef.current.find((item) => item.key === tab.key)
        if (!current) return false
        const restrictedSave = resolveTabElementEditMode(current.doc, current.elementEditMode) === 'restricted'
        if (restrictedSave && choice.kind !== 'local') {
          throw new Error(tr('status.elementEditRestricted'))
        }
        if (choice.kind === 'update-cloud') {
          if (saveAs || !current.cloudOrigin) return false
          await overwriteCloudTemplate(current, current.cloudOrigin)
          return true
        }
        if (choice.kind === 'new-cloud') {
          const { destination, name } = choice
          const { scope, folderId } = destination
          const context = shareContext(options)
          const key = JSON.stringify([scope, folderId, name])
          let pending = unconfirmedCloudSaves.get(key)
          let id: number | undefined
          if (!pending) {
            const overview = await fetchShareOverview(context)
            const invalid = validateTemplateDestination(destination, overview)
            if (invalid) throw new Error(tr(invalid))
            if (await findShareTemplateByName(context, scope, folderId, name)) {
              throw new Error(tr('templateLibrary.save.nameExists'))
            }
            pending = { content: toMsdx({ ...current.doc, name }), revision: current.revision }
            const created = await window.maxlabel.share.content.create(context, {
              scope,
              folderId: folderId ?? undefined,
              contentType: 1,
              name,
              content: pending.content,
              widthMm: current.doc.widthMm,
              heightMm: current.doc.heightMm
            })
            if (!created.ok) throw new Error(created.error || tr('templateLibrary.save.failed'))
            if (typeof created.id === 'number' && Number.isSafeInteger(created.id) && created.id > 0) id = created.id
            else unconfirmedCloudSaves.set(key, pending)
          }
          // A retry after an acknowledged create checks the existing copy without writing it again.
          id ??= await findCreatedShareTemplateId(context, scope, folderId, name, pending.content).catch(() => undefined)
          if (!id) throw new Error(tr('templateLibrary.save.missingId'))
          const cloudOrigin = { id, name, context, scope, folderId, canEdit: true }
          const savedRevision = pending.revision
          patchTab(current.key, (latest) => ({
            ...latest,
            title: name,
            doc: { ...latest.doc, name },
            path: undefined, cloudImageLinks: undefined, cloudOrigin,
            dirty: latest.revision === savedRevision ? false : latest.dirty
          }))
          setStatus(tr('templateLibrary.save.savedToCloud', { name }))
          return true
        }

        const chooseLocalPath = async () => savedTemplatePath(
          await window.maxlabel.selectTemplateSavePath(current.doc.name, options.language)
        )
        const target = choice.choosePath || saveAs || !current.path ? await chooseLocalPath() : current.path
        if (!target) return false
        const write = async (path: string, sameLocation: boolean) => {
          assertDocumentSavePathAvailable(tabsRef.current, current.key, path)
          pendingSavePathsRef.current.set(canonicalDocumentPath(path), current.key)
          let cloudImageLinks = sameLocation ? current.cloudImageLinks : undefined
          if (!sameLocation) {
            const cloudImages = collectCloudImages(current.doc.objects)
            if (cloudImages.length) {
              const exported = await window.maxlabel.exportImagesToDirectory({
                items: cloudImages.map(({ fileName, dataUrl }) => ({ fileName, dataUrl })),
                suggestedDir: suggestCloudImageDir(path)
              })
              if (exported.canceled) return false
              if (!exported.ok || !exported.files) throw new Error(exported.message || tr('status.cloudImageExportFailed'))
              cloudImageLinks = buildCloudImageLinks(cloudImages, exported.files, path)
            }
          }
          if (!tabsRef.current.some((item) => item.key === current.key)) return false
          // 本地模板名 = 保存的文件名（去掉 .msdx/.lsdx）。存盘时把名字写进文档，
          // 页签也同步显示，避免打开后仍叫「未命名标签」。
          const savedName = templateNameFromPath(path)
          const saveDoc = restrictedSave && !Array.isArray(current.doc.openObjectIds)
            ? { ...current.doc, openObjectIds: [] as string[] }
            : current.doc
          const result = await window.maxlabel.saveTemplateTo(path,
            toMsdxForLocalSave({ ...saveDoc, name: savedName }, { targetPath: path, cloudImageLinks }),
            sameLocation ? current.diskVersion : undefined)
          if (result.messageKey === 'error.templateConflict') throw new Error(tr('error.templateConflict'))
          if (result.messageKey === 'error.fileAccess' && sameLocation) return 'reauthorize'
          const fp = savedTemplatePath(result)
          if (!fp) return false
          addRecent(savedName, fp)
          patchTab(current.key, (latest) => ({
            ...latest,
            title: savedName,
            doc: { ...latest.doc, name: savedName },
            path: fp, diskVersion: result.diskVersion, cloudOrigin: undefined, cloudImageLinks,
            dirty: latest.revision === current.revision ? false : latest.dirty
          }))
          setStatus(tr('status.saved', { path: fp }))
          return true
        }
        try {
          const sameLocation = !choice.choosePath && !saveAs && target === current.path
          const result = await write(target, sameLocation)
          if (result !== 'reauthorize') return result
          // Older profiles may have recorded read access only for files opened from disk.
          const authorized = await chooseLocalPath()
          return authorized ? await write(authorized, false) === true : false
        } finally {
          for (const [path, owner] of pendingSavePathsRef.current) {
            if (owner === current.key) pendingSavePathsRef.current.delete(path)
          }
        }
      }

      return new Promise<boolean>((resolve) => {
        const finish = (saved: boolean) => {
          setSaveRequest(null)
          resolve(saved)
        }
        setSaveRequest({
          tab: initial,
          saveAs,
          cancel: () => finish(false),
          commit: async (choice) => {
            try {
              const saved = await commit(choice)
              if (saved) finish(true)
              return saved
            } catch (error) {
              throw new Error(localizedError(error))
            }
          }
        })
      })
    }))
  }, [addRecent, entitlement.editable, localizedError, options, overwriteCloudTemplate, patchTab, tabsRef, tr])

  const handleSave = async () => {
    if (activeTab) await saveTab(activeTab)
  }

  const handleSaveAs = async () => {
    if (activeTab) await saveTab(activeTab, true)
  }

  /** 打开最近的文件（按路径直接读取） */
  /** 标签页拖拽排序 */
  const handleReorderTabs = useCallback((newKeys: string[]) => {
    setTabs((ts) => {
      const byKey = new Map(ts.map((t) => [t.key, t]))
      return newKeys.map((k) => byKey.get(k)).filter((t): t is DocTab => !!t)
    })
  }, [])

  const handleOpenRecent = async (item: { name: string; path?: string }) => {
    if (!item.path) {
      // 旧版本写下的最近记录没有路径：点击时让用户重新定位文件，而不是静默无反应。
      setStatus(tr('status.noSavePath', { name: item.name }))
      await handleOpen()
      return
    }
    await openTemplatePath(item.path, true)
  }

  const openTemplatePath = async (path: string, recent: boolean) => {
    setOpeningFile(path)
    try {
      const r = await window.maxlabel.openTemplatePath(path)
      if (!r.ok || !r.content) {
        throw new Error(localizeIpcMessage(options.language, { message: r.message ?? '', messageKey: r.messageKey }) || tr('common.fileNotFound'))
      }
      await openLocalContent(r.filePath ?? path, r.content, recent, r.diskVersion)
    } catch (err) {
      showOpenError(err, recent)
    } finally {
      setOpeningFile('')
    }
  }

  useEffect(() => {
    // Explorer supplies a one-shot path. StrictMode must not consume it twice
    // or open the first-run wizard over the imported document.
    if (startupChecked.current) return
    startupChecked.current = true
    void window.maxlabel.takeStartupTemplatePath().then(path => {
      if (path) return openTemplatePath(path, false)
      setNormalStartup(true)
    }).catch(err => showOpenError(err))
  }, [])

  /** 打开模板库/开始页模板库卡片中的模板 */
  const openLibItem = useCallback(
    async (item: LibItem) => {
      try {
        const r = await window.maxlabel.openTemplatePath(item.path)
        if (!r.ok || !r.content) {
          setStatus(tr('status.templateOpenFailed', { message: localizeIpcMessage(options.language, { message: r.message ?? '', messageKey: r.messageKey }) || '' }))
          return
        }
        const d = resolveDocumentImagePaths(fromDocJson(r.content), item.path)
        if (!d || typeof d.widthMm !== 'number' || !Array.isArray(d.objects)) throw new Error(tr('error.invalidTemplate'))
        const ready = await prepareOpenedTemplate(d)
        const title = storedTemplateName(ready.name, item.path || item.name, tr('common.untitledLabel'))
        openDoc(
          ready,
          title,
          item.path, undefined, r.diskVersion
        )
        setModal(null)
        setStatus(tr('status.libraryOpened', { name: title }))
      } catch (err) {
        setStatus(tr('status.libraryInvalid', { message: localizedError(err) }))
      }
    },
    [openDoc, tr]
  )

  const mayCloseTab = useCallback(async (tab: DocTab): Promise<boolean> => {
    if (!tab.dirty) return true
    try {
      const choice = await window.maxlabel.confirmClose(tab.title || tab.doc.name, options.language)
      if (!shouldProceedClose(choice)) return false
      if (choice === 'save') {
        if (!(await saveTab(tab))) return false
        return !tabsRef.current.find((item) => item.key === tab.key)?.dirty
      }
      return tabsRef.current.find((item) => item.key === tab.key)?.revision === tab.revision
    } catch (error) {
      setStatus(tr('status.closeFailed', { message: localizedError(error) }))
      return false
    }
  }, [saveTab, tr])

  const closeTab = useCallback(async (key: string) => {
    const approved = await confirmDocumentClosures([key], () => tabsRef.current, mayCloseTab)
    if (!approved?.has(key)) return
    if (closingIncludesTrackedTab(activeOperationTabRef.current, [key])) {
      activeOperationTabRef.current = null
      cancelCurrentOperation()
    }
    forgetDocument(key)
    setTabs((latest) => latest.filter((tab) => tab.key !== key))
    setActive((a) => {
      return a === key ? (tabsRef.current.find((tab) => tab.key !== key)?.key ?? START) : a
    })
  }, [cancelCurrentOperation, forgetDocument, mayCloseTab])

  /** 关闭其他标签（保留 keep） */
  const closeOthers = useCallback(async (keep: string) => {
    const closingKeys = await confirmDocumentClosures(tabsRef.current.filter((tab) => tab.key !== keep).map((tab) => tab.key), () => tabsRef.current, mayCloseTab)
    if (!closingKeys) return
    if (closingIncludesTrackedTab(activeOperationTabRef.current, closingKeys)) {
      activeOperationTabRef.current = null
      cancelCurrentOperation()
    }
    for (const key of closingKeys) forgetDocument(key)
    setTabs((latest) => latest.filter((tab) => !closingKeys.has(tab.key)))
    setActive(tabsRef.current.some((tab) => tab.key === keep) ? keep : START)
  }, [cancelCurrentOperation, forgetDocument, mayCloseTab])

  /** 关闭所有标签（保留起始页） */
  const closeAll = useCallback(async (): Promise<boolean> => {
    if (saveRequest) return false
    const closingKeys = await confirmDocumentClosures(tabsRef.current.map((tab) => tab.key), () => tabsRef.current, mayCloseTab)
    if (!closingKeys) return false
    if (closingIncludesTrackedTab(activeOperationTabRef.current, closingKeys)) {
      activeOperationTabRef.current = null
      cancelCurrentOperation()
    }
    for (const key of closingKeys) forgetDocument(key)
    setTabs((latest) => latest.filter((tab) => !closingKeys.has(tab.key)))
    setActive(START)
    return tabsRef.current.length === 0
  }, [cancelCurrentOperation, forgetDocument, mayCloseTab, saveRequest])

  /** 更新下载完成后准备安装：先确认没有打印/预览/导出，再走现有未保存确认。 */
  const prepareUpdateInstall = useCallback(async (): Promise<boolean> => {
    if (hasRunningOperation()) {
      setStatus(tr('status.updateBusy'))
      return false
    }
    const closed = await closeAll()
    if (!closed) {
      setStatus(tr('status.updateDeferred'))
      return false
    }
    const result = await window.maxlabel.update.install()
    if (!result.ok) setStatus(result.error || tr('status.updateInstallFailed'))
    return result.ok
  }, [closeAll, hasRunningOperation, tr])

  // 下载完成自动准备安装；若用户取消保存/有任务在跑，保持 ready，由对话框的「立即重启」再次触发。
  const readyHandledRef = useRef(false)
  useEffect(() => {
    if (updateState?.state !== 'ready') {
      readyHandledRef.current = false
      return
    }
    if (readyHandledRef.current) return
    readyHandledRef.current = true
    void prepareUpdateInstall()
  }, [prepareUpdateInstall, updateState?.state])

  const closeAllRef = useRef(closeAll)
  closeAllRef.current = closeAll
  useEffect(() => {
    const unsubscribe = window.maxlabel.onCloseRequested(() => {
    void closeAllRef.current().then((closed) => {
      if (closed) void window.maxlabel.closeWindow()
    })
    })
    return unsubscribe
  }, [])

  // ---------- 打印 ----------
  /** @param countOverride 打印对话框「预览」传自己的打印数量；停靠面板「预览」不传，沿用面板的打印数量。 */
  const handlePreview = async (countOverride?: number, recordIndices?: number[]) => {
    if (!doc || !activeTab) return
    // 所有者拍板：内置驱动打印机也允许预览（原版是禁用的）；预览用同一套渲染链路，
    // 只是最终纸上效果仍以打印机固件为准。
    const previewTab: DocTab = countOverride === undefined ? activeTab : { ...activeTab, count: Math.max(1, countOverride) }
    if (hasRunningOperation()) {
      setStatus(tr('status.busy'))
      return
    }
    let firstCopies: number | undefined
    if (dbAdv.firstCopyAsk) {
      const value = await askFirstCopies(activeTab.copies)
      if (value === null) {
        setStatus(tr('status.previewCanceled'))
        return
      }
      firstCopies = value
    }
    const operation = runPreview({
      doc,
      tab: previewTab,
      printer,
      autoCount: dbAdv.autoCount,
      advanced: dbAdv,
      firstCopies,
      recordIndices,
      keyboardValues,
      allowScript,
      includeSuppressed: options.printNonPrintable,
      autoRotateOutput: options.autoRotateOutput,
      tabsRef,
      setPreviewUrl,
      setBusy,
      setStatus,
      refreshForPreview: signal => refreshAutoDb(doc, previewTab.key, previewTab.revision, signal, { previewOnly: true }),
      onPrintRequested: (previewDoc, previewDirectories) => printFromPreviewRef.current(previewTab, { firstCopies, recordIndices, previewDoc, previewDirectories }),
      language: options.language
    })
    activeOperationRef.current = operation
    activeOperationTabRef.current = previewTab.key
    if (!operation.isCurrent()) {
      activeOperationRef.current = null
      activeOperationTabRef.current = null
    }
    void operation.done.finally(() => {
      if (activeOperationRef.current === operation) activeOperationTabRef.current = null
    }).catch(() => undefined)
  }

  const bumpSerial = useCallback(
    async (tabKey: string, cnt: number | SerialAdvanceCounts, expectedRevision: number, savePath?: string): Promise<{ ok: boolean; message?: string }> => saveQueuesRef.current.run(tabKey, async () => {
      const target = tabsRef.current.find((tab) => tab.key === tabKey)
      if (!target || target.revision !== expectedRevision) {
        return { ok: false, message: tr('status.templateModified') }
      }
      const next = advanceDocumentSerials(target.doc, cnt, target.datasetName, printKeyboardValuesRef.current, options.printNonPrintable)
      const merge = serialWriteback(target.doc, next)
      if (!merge) return { ok: true }
      patchDocument(tabKey, () => next, { bypassElementRestriction: true })
      rebaseHistory(tabKey, serialProgressRebaser(next))
      // 序列号回写：模板已有保存路径时，打印后自动静默保存（不弹对话框）
      const path = target.path ?? savePath
      if (!path) return { ok: true }
      try {
        const conflict = { ok: false, message: tr('error.templateConflict') }
        if (!target.diskVersion || target.path !== path) return conflict
        const disk = await window.maxlabel.openTemplatePath(path)
        if (!disk.ok || !disk.content || disk.diskVersion !== target.diskVersion) return conflict
        const merged = merge(disk.content)
        if (!merged) return conflict
        const result = await window.maxlabel.saveTemplateTo(path, merged, target.diskVersion)
        if (!result.ok) return { ok: false, message: localizeIpcMessage(options.language, { message: result.message ?? '', messageKey: result.messageKey }) || tr('error.diskSave') }
        patchTab(tabKey, (tab) => tab.path !== path ? tab : {
          ...tab, diskVersion: result.diskVersion, dirty: tab.doc === next ? target.dirty : tab.dirty
        })
        return { ok: true }
      } catch (error) {
        return { ok: false, message: localizedError(error) }
      }
    }),
    [patchDocument, patchTab, rebaseHistory, tabsRef, tr, options.printNonPrintable, options.language]
  )

  /** 打印成功后推进数据库当前记录：只改标签页光标，画布随 recordIdx 重新渲染。 */
  const advanceRecord = useCallback(async (tabKey: string, nextRecordIndex: number, expectedRevision: number): Promise<void> => {
    patchTab(tabKey, (tab) => tab.revision !== expectedRevision ? tab : { ...tab, recordIdx: Math.max(0, nextRecordIndex) })
  }, [patchTab])

  const logPrint = useCallback<PrintExecutionDeps['logPrint']>(
    async (mode, test, dataSnapshot, targetDoc, summary) => {
      const result = await window.maxlabel.logPrint({
        time: new Date().toISOString(), title: targetDoc.name, mode,
        count: summary.logicalCount, copies: summary.copies,
        physicalCount: summary.physicalCount, status: summary.status,
        sentCount: summary.sentCount, test, printer: summary.resolvedPrinterName ?? printerNameOf(printer), labelHeightMm: targetDoc.heightMm, dataSnapshot,
        ...(summary.dataSnapshotTruncated ? { dataSnapshotTruncated: true } : {}),
        ...(options.mallBaseUrl
          ? { mall: { baseUrl: options.mallBaseUrl, tenantId: options.mallTenantId, enabled: true } }
          : {})
      })
      if (!result.ok) throw new Error(result.message)
    },
    [printer, options.mallBaseUrl, options.mallTenantId]
  )

  const logSnapshot = useCallback<NonNullable<PrintExecutionDeps['logSnapshot']>>(async (report) => {
    if (!options.mallBaseUrl || !mallMember) return
    const { snapshot, ...record } = report
    const result = await window.maxlabel.enqueuePrintSnapshot({
      memberId: mallMember.userId,
      record,
      snapshot,
      mall: { baseUrl: options.mallBaseUrl, tenantId: options.mallTenantId, enabled: true }
    })
    if (!result.ok || !result.queued) throw new Error(result.error || tr('print.status.snapshotNotQueued'))
  }, [options.mallBaseUrl, options.mallTenantId, tr, mallMember?.userId])

  const {
    refreshAutoDb,
    handleDbRefresh,
    handleDataImport,
    handleDataReplaceAll,
    handleDataDelete,
    handleImportReplace,
    handleConnectionSave,
    handleConnectionDelete,
    handleRenameField
  } = useDataManagement({
    doc,
    active,
    tabsRef,
    dbSecretOperationsRef,
    patchDocument,
    applyDocument,
    resetMutationGrouping,
    // 数据库内容更新后，标签序号/记录定位回到第一条（画布同步显示第一条记录）。
    resetRecord: resetDbRecord,
    saveDbSecret,
    setStatus,
    tr
  })

  const doPrint = async (test: boolean, kv: Record<string, string>, countOverride?: number, scaleValues?: Record<string, string[]>, singleLogicalLabel = false, selection?: PrintSelection): Promise<(AsyncOperation & { done: Promise<boolean> }) | undefined> => {
    if (!doc || !activeTab) return undefined
    if (checkingPrintRecovery || hasRunningOperation()) {
      setStatus(tr('status.busy'))
      return undefined
    }
    const printTab = countOverride === undefined ? activeTab : { ...activeTab, count: Math.max(1, countOverride) }
    printKeyboardValuesRef.current = kv
    const operation = runPrint(test, {
      sourceDoc: doc,
      printTab,
      printer,
      resolvePrinter: printer.port.type === 'usb' && !printer.port.usbPort?.trim() ? async (signal) => {
        const resolved = await withResolvedUsbPort(printer, () => loadPorts(), () => window.maxlabel.listPrinters(), signal)
        if (!signal?.aborted) {
          const current = tabsRef.current.find((tab) => tab.key === printTab.key)
          const selection = printSelectionRef.current
          if (!current || selection.activeDocumentTab?.key !== printTab.key || current.revision !== printTab.revision ||
            current.datasetName !== printTab.datasetName || current.recordIdx !== printTab.recordIdx ||
            current.copies !== printTab.copies || current.startLabel !== printTab.startLabel || current.count !== activeTab.count ||
            selection.printer !== printer) {
            throw new Error(tr('status.templateModified'))
          }
        }
        return resolved
      } : undefined,
      options: {
        allowScript,
        printNonPrintable: options.printNonPrintable,
        autoRotateOutput: options.autoRotateOutput,
        advanced: dbAdv,
        keyboardValues: kv,
        ...selection,
        ...(singleLogicalLabel ? { singleLogicalLabel: true } : {})
      },
      refreshAutoDb,
      confirmBarcodePreflight,
      askFirstCopies,
      // 只读状态允许打印，但不得推进序列号或触发自动保存。
      readOnly: !entitlement.editable,
      confirmPrintRisk: message => window.confirm(message),
      bumpSerial: serialBumpFor(entitlement, bumpSerial),
      advanceRecord,
      onPrinted: (physicalCount) => {
        // 「自动跟踪起始标签位置」对平张（驱动打印与命令输出）有效：
        // 打印完 N 枚后，下一次从本张纸的下一个位置（打满则回第 1 个）继续。
        if (!dbAdvRef.current.trackStartLabel) return
        const next = nextStartLabelAfterPrint(printer.port.type, printTab.doc.layout, printTab.startLabel, physicalCount)
        if (next === undefined) return
        patchTab(printTab.key, (tab) => tab.startLabel === next ? tab : { ...tab, startLabel: next })
      },
      logPrint,
      logSnapshot: options.syncPrintHistory !== false && options.mallBaseUrl && mallMember ? logSnapshot : undefined,
      refreshRecovery: refreshPrintRecovery,
      setBusy,
      setStatus,
      setPrintProgress,
      language: options.language
    }, kv, scaleValues)
    if (!operation) return undefined
    // 「打印标签边框」只用一次：本次打印已按当前勾选启动，随后恢复为默认不勾选，
    // 避免打印面板/电子秤等直接打印路径沿用上一次的边框设置。
    if (dbAdvRef.current.printBorder) {
      const next = { ...dbAdvRef.current, printBorder: false }
      dbAdvRef.current = next
      setDbAdv(next)
    }
    activeOperationRef.current = operation
    activeOperationTabRef.current = printTab.key
    // 正式打印成功后，把本次键盘输入值写回对应键盘数据源的「文字内容提示」；
    // 打印结束清空输入框后，占位提示、属性页文字内容提示和画布预览继续保持上次打印最后的值。
    if (!test) {
      void operation.done.then((ok) => {
        if (!ok) return
        applyDocument((current) => persistPrintedKeyboardHints(current, kv), { coalesceKey: 'keyboard-hints', bypassElementRestriction: true })
      }).catch(() => undefined)
    }
    void operation.done.finally(() => {
      if (activeOperationRef.current === operation) activeOperationTabRef.current = null
      // 键盘输入每次打印都要重新填写：本次作业结束后清空，下次打印重新输入/弹窗收集。
      setKeyboardValues({})
    }).catch(() => undefined)
    return operation
  }

  // 模板里的键盘输入项（电子秤来源自己读，不需要人填）；打印面板据此渲染输入框
  const keyboardInputLabels = useMemo(() => {
    if (!doc) return []
    return mergeKeyboardOrder(collectKeyboardLabels(doc, { includeSuppressed: options.printNonPrintable }), doc.keyboardOrder ?? [])
  }, [doc, options.printNonPrintable])
  /** 右侧输入框/弹窗输入框的占位提示用「文字内容提示」；字段标签与取值键仍是「提示」。 */
  const keyboardPlaceholders = useMemo(() => {
    if (!doc) return {}
    return collectKeyboardPlaceholders(doc, { includeSuppressed: options.printNonPrintable })
  }, [doc, options.printNonPrintable])
  /** 初始值来源=键盘输入的序列号字符集：用于输入框内实时校验/提醒。 */
  const keyboardSerialCharsets = useMemo(() => {
    if (!doc) return {}
    return collectKeyboardSerialCharsets(doc, { includeSuppressed: options.printNonPrintable })
  }, [doc, options.printNonPrintable])
  const keyboardInputErrors = useMemo(() => {
    const out: Record<string, string> = {}
    for (const [label, charset] of Object.entries(keyboardSerialCharsets)) {
      const value = keyboardValues[label] ?? ''
      if (!value.trim()) continue
      const parsed = parseSerialKeyboardInitial({ charset }, value)
      if (!parsed.ok && parsed.error) out[label] = parsed.error
    }
    return out
  }, [keyboardSerialCharsets, keyboardValues])

  /** 打印前统一入口：有元素越出标签时先提醒，确认后才真正开始打印。 */
  const requestPrint = (test: boolean, countOverride?: number, values: Record<string, string> = keyboardValues, selection?: PrintSelection) => {
    if (outOfBoundsCount > 0 && !options.skipOutOfBoundsWarning) {
      setPrintWarning({ test, count: countOverride, values, selection })
      return
    }
    void doPrint(test, values, countOverride, undefined, false, selection)
  }

  const confirmPrintWarning = (neverRemind: boolean) => {
    const pending = printWarning
    setPrintWarning(null)
    if (neverRemind) {
      setOptions((prev) => {
        if (prev.skipOutOfBoundsWarning) return prev
        const next = { ...prev, skipOutOfBoundsWarning: true }
        saveOptions(next)
        return next
      })
    }
    if (pending) void doPrint(pending.test, pending.values, pending.count, undefined, false, pending.selection)
  }

  const cancelPrintWarning = () => {
    setPrintWarning(null)
    setStatus(tr('print.status.canceled'))
  }

  const handlePrintNow = (test: boolean, countOverride?: number, selection?: PrintSelection) => {
    if (!doc || hasRunningOperation()) {
      if (hasRunningOperation()) setStatus(tr('status.busy'))
      return
    }
    // 面板里已经填好的直接用；还有空项时才弹输入框补齐（别拿着空值去打印）
    const missing = missingKeyboardLabels(keyboardInputFields(keyboardInputLabels, keyboardValues, keyboardPlaceholders, keyboardInputErrors))
    if (missing.length) {
      setKeyboardDraft({ labels: keyboardInputLabels, isTest: test, count: countOverride, selection })
      return
    }
    // 不符合字符集的输入：错误已显示在输入框内，不进入下方状态栏提醒也不开始打印。
    if (Object.keys(keyboardInputErrors).length) return
    requestPrint(test, countOverride, keyboardValues, selection)
  }

  printFromPreviewRef.current = (previewTab, selection) => {
    if (!doc || activeTab.key !== previewTab.key || activeTab.revision !== previewTab.revision ||
      activeTab.datasetName !== previewTab.datasetName || activeTab.recordIdx !== previewTab.recordIdx ||
      activeTab.copies !== previewTab.copies || activeTab.startLabel !== previewTab.startLabel) {
      setStatus(tr('print.preview.stale'))
      return
    }
    handlePrintNow(false, previewTab.count, selection)
  }

  const openPrintDialog = () => {
    if (!doc || hasRunningOperation()) {
      if (hasRunningOperation()) setStatus(tr('status.busy'))
      return
    }
    // 「打印标签边框」不记住上次的勾选：每次打开打印对话框都默认不勾选。
    // 其余高级打印选项仍按模板/本机偏好恢复；用户本次勾选后只对本次打印生效。
    if (dbAdvRef.current.printBorder) {
      const next = { ...dbAdvRef.current, printBorder: false }
      dbAdvRef.current = next
      setDbAdv(next)
    }
    // 打开对话框时**再取一次**打印机列表：真机这两行显示的是真实设备名与端口
    //（`parity/reference/labelshop/probe-63-30-print-dialog.png`：`Microsoft Print to PDF` / `PORTPROMPT:`），
    // 若启动时那次枚举还没回来（主进程要跑一次 Win32_Printer 查询），这里能立刻补上。
    refreshSystemPrinters()
    setModal('print')
  }

  // 菜单、工具栏和 Ctrl+P 对标原版进入打印对话框；停靠面板按钮保留直接打印。
  const handlePrint = (test: boolean) => {
    if (test) return handlePrintNow(true)
    openPrintDialog()
  }

  const handleKeyboardSubmit = (vals: Record<string, string>) => {
    const t = keyboardDraft?.isTest ?? false
    setKeyboardValues(vals)
    setKeyboardDraft(null)
    requestPrint(t, keyboardDraft?.count, vals, keyboardDraft?.selection)
  }

  // ---------- 电子称自动打印 ----------
  const weighingSources = useMemo(
    () => doc ? collectWeighSources(doc, options.printNonPrintable) : [],
    [doc, options.printNonPrintable]
  )
  const weighAutoPrint = weighingSources.some((entry) => entry.source.weighAutoPrint === true)
  const weighingConfiguration = weighAutoPrint ? JSON.stringify(weighingSources) : ''
  // The loop outlives this render; print through the latest document/tab state.
  const autoPrintPrintOneRef = useRef<(values: Record<string, string[]>) => Promise<boolean>>(async () => false)
  autoPrintPrintOneRef.current = async (values) => {
    if (!doc || !activeTab) return false
    if (hasRunningOperation()) throw new Error(tr('status.busy'))
    const operation = await doPrint(false, keyboardValues, 1, values, true)
    return operation ? operation.done : false
  }
  const autoPrint = useAutoPrint(() => {
    if (!doc || !weighAutoPrint) return null
    return {
      doc,
      language: options.language ?? 'zh-CN',
      includeSuppressed: options.printNonPrintable,
      printOne: (values) => autoPrintPrintOneRef.current(values),
      onStatus: setStatus
    }
  })
  // A weighing loop belongs to the template it was started on.
  useEffect(() => { autoPrint.stop() }, [active, weighingConfiguration, autoPrint.stop])

  // 020：「打开模板时自动连接」——每个标签页只探测一次，结果通过状态栏告知。
  // ⚠️ 我们的读取模型是「按需开端口、读完即关」，所以这里的"连接"是**一次可用性探测**，
  //    不是常驻连接；失败了也不拦着编辑。
  const scaleProbedTabs = useRef(new Set<string>())
  const autoConnectScale = useMemo(() => readScaleSettings(), [])
  useEffect(() => {
    if (!doc || !active) return
    if (!autoConnectScale.autoConnect || !autoConnectScale.port) return
    if (!hasWeighSources(doc, options.printNonPrintable) || scaleProbedTabs.current.has(active)) return
    scaleProbedTabs.current.add(active)
    setStatus(tr('scale.reading'))
    void window.maxlabel.scale.test({
      protocol: autoConnectScale.protocol,
      port: autoConnectScale.port,
      baud: autoConnectScale.baud,
      unit: 'kg',
      decimals: 2,
      timeoutMs: 5000
    }).then((result) => {
      setStatus(result.ok && result.stable
        ? tr('scale.portOpened')
        : localizeIpcMessage(options.language ?? 'zh-CN', { message: result.message ?? '', messageKey: result.messageKey ?? 'error.scaleFrame' }))
    }).catch((error) => setStatus(error instanceof Error ? error.message : String(error)))
  }, [active, doc, autoConnectScale, options.language, options.printNonPrintable, setStatus, tr])

  const handlePrinterSave = (p: PrinterConfig) => {
    applyDocument((d) => ({ ...d, printer: p }), { coalesceKey: 'printer' })
    setStatus(tr('status.printerSaved'))
  }

  /** 导出打印机指令文件（文件 → 导出打印机指令文件） */
  const handleExportCommand = async () => {
    if (!doc || !activeTab) return
    if (hasRunningOperation()) {
      setStatus(tr('status.busy'))
      return
    }
    const operation = runCommandExport({
      doc,
      tab: activeTab,
      printer,
      keyboardValues,
      allowScript,
      includeSuppressed: options.printNonPrintable,
      autoRotateOutput: options.autoRotateOutput,
      printBorder: dbAdv.printBorder === true, border: dbAdv.border,
      tabsRef,
      setBusy,
      setStatus,
      tr,
      language: options.language
    })
    activeOperationRef.current = operation
    activeOperationTabRef.current = activeTab.key
    void operation.done.finally(() => {
      if (activeOperationRef.current === operation) activeOperationTabRef.current = null
    }).catch(() => undefined)
  }

  /** 删除数据库（数据库 → 删除数据库） */
  const handleDeleteDb = () => {
    if (!entitlement.editable) {
      setStatus(tr('entitlement.readOnly'))
      return
    }
    if (elementRestricted) {
      setStatus(tr('status.elementEditRestricted'))
      return
    }
    if (!doc) return
    const names = Object.keys(doc.datasets ?? {})
    if (!names.length) {
      setStatus(tr('status.noTemplateDatabase'))
      return
    }
    applyDocument((d) => ({ ...d, datasets: {}, connections: {} }))
    setStatus(tr('status.databaseDeleted'))
  }

  /** 注销（账户 → 注销） */
  const handleLogout = async () => {
    let serverUrl = ''
    try { serverUrl = localStorage.getItem(serverUrlKey) ?? '' } catch { /* 本地存储不可用时仍清理默认离线会话。 */ }
    let cleanupError = ''
    try {
      const credential = await window.maxlabel.cloudCredentials.load(serverUrl)
      if (credential.ok && credential.token) await window.maxlabel.cloud.logout(serverUrl, credential.token)
    } catch {
      // 本地注销仍应完成；网络不可用时服务端 token 会自然过期。
    }
    try {
      const result = await window.maxlabel.cloudCredentials.clear(serverUrl)
      if (!result.ok) cleanupError = tr('status.logoutCleanupFailed', { message: result.error ?? tr('common.unknownError') })
    } catch (error) {
      cleanupError = tr('status.logoutCleanupFailed', { message: localizedError(error) })
    }
    localStorage.removeItem('maxlabel_cloud_token')
    localStorage.removeItem('maxlabel_cloud_email')
    localStorage.removeItem('maxlabel_cloud_server')
    setCloudSignedIn(false)
    setStatus(cleanupError || tr('status.loggedOut'))
  }

  // ---------- 菜单与右键命令模型 ----------
  const menuModel = useMemo(() => buildAppMenus({
    openHanxinKeys: () => setHanxinKeysOpen(true),
    language: options.language,
    isStart,
    active,
    startKey: START,
    activeTab,
    selectedObj: Boolean(selectedObj),
    selectionCount: selectedObjectIds.length,
    selectionLocked,
    selectedGroup: selectedObj?.type === 'group' && selectedObjectIds.length === 1,
    canUndo,
    canRedo,
    activeTool: isStart ? 'select' : (activeTab?.tool as EditorTool),
    canPaste,
    doc,
    busy,
    entitlement,
    restricted: elementRestricted,
    canConfigureOpenElement,
    selectedElementOpen,
    onToggleOpenElement: toggleSelectedElementOpen,
    onUpgrade: buyMallMembership,
    onReadOnlyHelp: loginMallMember,
    tabs,
    recents,
    dbRecordCount,
    labelRotation,
    appTheme,
    showToolbar,
    showFormatBar,
    showAlignBar,
    showStatusBar,
    showPrintPanel,
    showLayerPanel,
    showObjectInfo,
    contextMenu,
    setModal,
    checkUpdate: handleCheckUpdate,
    requestNew,
    setActive,
    setStatus,
    setLabelRotation,
    toggleToolbar: () => setShowToolbar((value) => !value),
    toggleFormatBar: () => setShowFormatBar((value) => !value),
    toggleAlignBar: () => setShowAlignBar((value) => !value),
    toggleStatusBar: () => setShowStatusBar((value) => !value),
    togglePrintPanel: () => setShowPrintPanel((value) => !value),
    toggleLayerPanel: () => setShowLayerPanel((value) => !value),
    toggleObjectInfo: () => setShowObjectInfo((value) => !value),
    setAppTheme,
    handleAlign,
    handleCenter,
    handleSnap,
    handleSame,
    handleDist,
    handleRotate,
    handleOrder,
    handleTool: (tool) => handleTool(tool as EditorTool),
    handleOpen,
    handleOpenRecent,
    handleSave,
    handleSaveAs,
    handlePreview,
    handlePrint,
    handleExportCommand,
    handleDeleteDb,
    handleLogout,
    handleDbRefresh,
    closeTab,
    closeOthers,
    closeAll,
    setRecord,
    undo,
    redo,
    handleCut,
    copySelected,
    pasteClipboard,
    selectAll,
    deleteSelected: () => {
      guardedElementEdit(() => {
        const ids = selectedIds()
        if (ids.length) deleteObjects(ids)
      })
    },
    handleGroup,
    handleUngroup,
    handleLockToggle,
    zoomIn: handleZoomIn,
    zoomOut: handleZoomOut,
    fit: handleFit,
    // 账户(A)→登录... / 云服务(C)→首页 走同一个打开云服务窗口的实现。
    // 原版这两处会弹出应用内的「登录」窗口（帮助 menu_help.html「登录 显示 登录窗口」+
    // 安装包字符串资源 `登录`/`请使用原厂账号登录服务器`/`请输密码`）；复刻版改为打开云服务窗口，
    // 因此**没有服务器或地址不可达时必须给出可见反馈**，不能静默无响应（DIFF-82）。
    openCloud: () => openCloud(options.language, setStatus),
    cloudSignedIn
  }), [
    isStart, active, activeTab, selectedObj, selectedObjectIds, selectionLocked, canUndo, canRedo, canPaste, doc, busy, entitlement, elementRestricted, canConfigureOpenElement, selectedElementOpen, toggleSelectedElementOpen, guardedElementEdit, buyMallMembership, loginMallMember, tabs, recents, dbRecordCount,
    labelRotation, appTheme, showToolbar, showFormatBar, showAlignBar, showStatusBar,
    options.mallBaseUrl, options.mallTenantId,
    showPrintPanel, showLayerPanel, showObjectInfo, contextMenu, setModal, setActive, setStatus,
    setLabelRotation, setShowToolbar, setShowFormatBar, setShowAlignBar, setShowStatusBar,
    setShowPrintPanel, setShowLayerPanel, setShowObjectInfo, setAppTheme, handleAlign,
    handleCenter, handleSnap, handleSame, handleDist, handleRotate, handleOrder, handleTool,
    handleOpen, handleOpenRecent, handleSave, handleSaveAs, handlePreview, handlePrint,
    handleExportCommand, handleDeleteDb, handleLogout, handleDbRefresh,
    closeTab, closeOthers, closeAll, setRecord, undo, redo, handleCut, copySelected,
    pasteClipboard, selectAll, selectedIds, deleteObjects, handleGroup, handleUngroup,
    handleLockToggle, handleZoomIn, handleZoomOut, handleFit, requestNew, cloudSignedIn, options.language
  ])
  const menuSections = menuModel.sections
  const contextMenuItems = menuModel.contextItems

  const selectNextObject = useCallback(() => {
    if (!activeTab?.doc) return
    const objects = activeTab.doc.objects.filter((object) =>
      object.visible !== false && (!elementRestricted || isElementEditable(object.id)))
    if (!objects.length) return
    const index = selectedObj ? objects.findIndex((object) => object.id === selectedObj.id) : -1
    patchTab(active, (tab) => ({ ...tab, selectedId: objects[(index + 1) % objects.length].id }))
  }, [active, activeTab?.doc, elementRestricted, isElementEditable, patchTab, selectedObj])

  const guardDocEdit = (action: () => void) =>
    guardEdit(entitlement, tr, setStatus, () => { guardedElementEdit(action) })

  useAppShortcuts({
    hasDocument: !isStart,
    hasSelection: !!selectedObj,
    canvasActive: !isStart && !modal,
    save: () => { void handleSave() },
    saveAs: () => { void handleSaveAs() },
    create: requestNew,
    open: () => { void handleOpen() },
    print: () => openPrintDialog(),
    locate: () => setModal('locate'),
    help: () => setModal('help'),
    undo,
    redo,
    cut: () => guardDocEdit(handleCut),
    copy: copySelected,
    paste: () => guardDocEdit(pasteClipboard),
    selectAll,
    remove: () => guardDocEdit(() => { const ids = selectedIds(); if (ids.length) deleteObjects(ids) }),
    close: () => { void closeTab(active) },
    group: () => guardDocEdit(handleGroup),
    ungroup: () => guardDocEdit(handleUngroup),
    lock: () => guardEdit(entitlement, tr, setStatus, handleLockToggle),
    sendBack: () => guardDocEdit(() => handleOrder('back')),
    zoomIn: handleZoomIn,
    zoomOut: handleZoomOut,
    fitWindow: () => handleFit('win'),
    toggleObjectInfo: () => setShowObjectInfo((visible) => !visible),
    // Modal dialogs own Escape. Do not let the global editor shortcut clear
    // the selected object before the modal closes; the original app keeps the object
    // selected after cancelling/closing its property dialog.
    clearSelection: () => { if (!isStart && modal === null) patchTab(active, (tab) => ({ ...tab, selectedId: null })) },
    properties: () => guardEdit(entitlement, tr, setStatus, () => selectedObj ? setModal('props') : setStatus(tr('status.selectObjectFirst'))),
    exportImage: () => setModal('export'),
    selectNext: selectNextObject,
    tool: handleTool,
    move: (dx, dy) => guardEdit(entitlement, tr, setStatus, () => moveSelectedBy(dx, dy))
  }, Boolean(saveRequest || promptDialog))

  // ---------- 渲染 ----------
  const startHint = () => setStatus(translate(options.language, 'status.createOrOpenFirst'))
  const tabInfos: TabInfo[] = [{ key: START, title: translate(options.language, 'tab.start'), isStart: true }, ...tabs.map((tab) => ({ key: tab.key, title: tab.dirty ? `${tab.title} *` : tab.title }))]
  const activeDoc = !isStart && activeTab ? activeTab.doc : undefined
  const datasetNames = activeDoc ? Object.keys(activeDoc.datasets ?? {}) : []
  const datasetName = activeTab?.datasetName && activeDoc?.datasets?.[activeTab.datasetName] ? activeTab.datasetName : (datasetNames[0] ?? '')
  const currentDbRecord = dbRecordCount > 0
    ? Math.min(Math.max(activeTab?.recordIdx ?? 0, 0), dbRecordCount - 1) + 1
    : 0
  const currentDbCopies = Math.max(1, activeTab?.copies ?? 1)
  const dbStatus = activeDoc && datasetNames.length
    ? `${currentDbRecord}/${dbRecordCount}（${currentDbCopies}）`
    : translate(options.language, 'status.noDatabase')
  const objectInfo = selectedObj
    ? `X: ${selectedObj.x.toFixed(2)}, Y: ${selectedObj.y.toFixed(2)}, W: ${selectedObj.w.toFixed(2)}, H: ${selectedObj.h.toFixed(2)} ${options.unit === 'inch' ? 'in' : translate(options.language, 'unit.mm')}`
    : ''

  return (
    <I18nProvider language={options.language}>
    <div style={{ display: 'flex', flexDirection: 'column', height: '100vh', overflow: 'hidden', fontFamily: "'Segoe UI','Microsoft YaHei',sans-serif", ...themeVars } as React.CSSProperties}>
      <MenuBar sections={menuSections} />

      {showToolbar && (
        <Toolbar
          busy={busy}
          canDelete={!!selectedObj}
          canUndo={canUndo}
          canRedo={canRedo}
          canCopy={!!selectedObj}
          canGroup={editorState.canGroup}
          canUngroup={editorState.canUngroup}
          canDatabaseNavigate={editorState.canDatabaseNavigate}
          canOpenDatabaseConfig={editorState.canOpenDatabaseConfig}
          canPaste={canPaste}
          entitlement={entitlement}
          restricted={elementRestricted}
          onUpgrade={buyMallMembership}
          onReadOnlyHelp={loginMallMember}
          tool={isStart ? 'select' : activeTab.tool}
          shape={shapeKind}
          onTool={isStart ? startHint : handleTool}
          onShapeTool={isStart ? startHint : handleShapeTool}
          onNew={requestNew}
          onOpen={() => void handleOpen()}
          onSave={isStart ? startHint : () => void handleSave()}
          onCut={isStart ? startHint : () => guardDocEdit(handleCut)}
          onCopy={isStart ? startHint : copySelected}
          onPaste={isStart ? startHint : () => guardDocEdit(pasteClipboard)}
          onDelete={() => guardDocEdit(() => { const ids = selectedIds(); if (ids.length) deleteObjects(ids) })}
          onUndo={isStart ? startHint : undo}
          onRedo={isStart ? startHint : redo}
          onLabelFormat={isStart ? startHint : () => { guardedElementEdit(() => setModal('labelFormat')) }}
          onPreview={isStart ? startHint : () => void handlePreview()}
          onPrint={isStart ? startHint : () => handlePrint(false)}
          onAddImage={isStart ? startHint : handleAddImage}
          onImportPdf={isStart ? startHint : () => void handleImportPdf()}
          onData={isStart ? startHint : () => handleTool('data')}
          onDbConfig={isStart ? startHint : () => { guardedElementEdit(() => setModal('data')) }}
          onDbLocate={isStart ? startHint : () => setModal('locate')}
          onDbRefresh={isStart ? startHint : () => { guardDocEdit(() => { void handleDbRefresh() }) }}
          onDbFirst={isStart ? startHint : () => setRecord(0)}
          onDbPrev={isStart ? startHint : () => setRecord(activeTab.recordIdx - 1)}
          onDbNext={isStart ? startHint : () => setRecord(activeTab.recordIdx + 1)}
          onDbLast={isStart ? startHint : () => setRecord(dbRecordCount - 1)}
          onZoomIn={isStart ? startHint : handleZoomIn}
          onZoomOut={isStart ? startHint : handleZoomOut}
          onFitWidth={isStart ? startHint : () => handleFit('w')}
          onFitHeight={isStart ? startHint : () => handleFit('h')}
          onFitWindow={isStart ? startHint : () => handleFit('win')}
          onHelp={() => setModal('help')}
          groups={options.toolbarGroups}
          onToggleGroup={handleToggleToolbarGroup}
          layout={options.toolbarLayout}
          onCustomize={() => setModal('customizeToolbar')}
        />
      )}
      {showFormatBar && (
        <FormatBar
          obj={isStart || !entitlement.editable || (selectedObj ? !isElementEditable(selectedObj.id) : false) ? null : selectedObj}
          onPatch={(p) => {
            // 多选时格式栏的修改要落到所有选中的文字对象，而不是只有第一个。
            // 条码的人读文字与文字对象共用字体/字号/粗斜体等字段，同样接受格式栏补丁。
            const live = selectedIds()
            // 单选的「居左/居中/居右」是文字在对象框内对齐；多选时现场期望它对齐
            // **选中对象的边缘**（否则只改文字对齐，对象框仍各在各位，看起来没对齐）。
            const requestedAlign = (p as { align?: string }).align
              ?? (p as { barcodeOptions?: { humanAlign?: string } }).barcodeOptions?.humanAlign
            if (requestedAlign && live.length > 1) {
              const mode = requestedAlign === 'left' ? 'left' : requestedAlign === 'right' ? 'right' : requestedAlign === 'center' ? 'midH' : null
              if (mode) {
                handleAlign(mode)
                return
              }
            }
            const ids = (live.length ? live : selectedObj ? [selectedObj.id] : [])
              .filter((id) => {
                const type = findObjectById(doc?.objects ?? [], id)?.type
                return type === 'text' || type === 'barcode'
              })
            if (!ids.length) return
            const barcodeOptions = (p as { barcodeOptions?: { humanAlign?: 'left' | 'center' | 'right' | 'justify' } }).barcodeOptions
            if (barcodeOptions) {
              // 对齐补丁嵌在 barcodeOptions 里，按每个对象各自合并，避免覆盖各码的其余选项；
              // 同一次多选里若混有文字对象，对齐值改写到它的 align 字段。
              const key = `objects:${[...ids].sort().join(',')}`
              applyDocument((current) => ({
                ...current,
                objects: ids.reduce((objects, id) => {
                  const target = findObjectById(objects, id)
                  if (target?.type === 'barcode') {
                    return updateObjectById(objects, id, { barcodeOptions: { ...target.barcodeOptions, ...barcodeOptions } })
                  }
                  if (target?.type === 'text' && barcodeOptions.humanAlign) {
                    return updateObjectById(objects, id, { align: barcodeOptions.humanAlign })
                  }
                  return objects
                }, current.objects)
              }), { coalesceKey: key })
              return
            }
            // 背景色只有文字对象有对应字段，条码不接收这条补丁。
            const backgroundColor = (p as { backgroundColor?: string }).backgroundColor
            const targets = backgroundColor !== undefined ? ids.filter((id) => findObjectById(doc?.objects ?? [], id)?.type === 'text') : ids
            if (targets.length) updateObjects(targets, p)
          }}
          onGroup={isStart ? startHint : () => guardDocEdit(handleGroup)}
          onUngroup={isStart ? startHint : () => guardDocEdit(handleUngroup)}
          onProps={isStart ? startHint : () => (selectedObj ? setModal('props') : setStatus(tr('status.selectObjectFirst')))}
          canGroup={editorState.canGroup}
          canUngroup={editorState.canUngroup}
          printerDriver={printer.driver}
          printerBrand={printerBrandOf(printer)}
          lockControl={{
            locked: selectionLocked,
            disabled: isStart || !entitlement.editable || (!selectedObj && selectedObjectIds.length === 0),
            onToggle: () => guardEdit(entitlement, tr, setStatus, handleLockToggle)
          }}
        />
      )}
      {showAlignBar && (
        <AlignBar
          disabled={isStart || !entitlement.editable || !selectedObj}
          // 三组阈值与排列菜单、右键菜单共用 editorAvailability 单一来源（见 DIFF-24 口径）。
          disabledAlign={!editorState.canAlignObjects}
          disabledSize={!editorState.canSizeObjects}
          disabledDist={!editorState.canDistribute}
          disabledLabel={isStart}
          onAlign={handleAlign}
          onRotate={handleRotate}
          onRotateLabel={rotateLabelBy}
          onSame={handleSame}
          onCenter={handleCenter}
          onDist={handleDist}
          onOrder={elementRestricted ? () => setStatus(tr('status.elementEditRestricted')) : handleOrder}
          onSnap={handleSnap}
        />
      )}

      {/*
        标签页条横跨整个窗口宽度，位于工具栏/对齐栏之下、左栏（起始页帐户栏 / 图层窗体）之上。
        出处：真机截图 parity/reference/labelshop/92-00-startup.png——`起始页` 页签条从窗口左边缘
        一直延伸到右边缘，起始页的 `未登录 / 开始 / 最近` 左栏**在其下方**开始。
        修复前：页签条分别渲染在起始页右区与编辑区内部，于是左栏顶到了页签条同一行的左侧。
      */}
      <TabStrip tabs={tabInfos} active={active} onSelect={setActive} onClose={closeTab} onReorder={handleReorderTabs} onNew={requestNew} onCloseOthers={closeOthers} onCloseAll={closeAll} />

      {!entitlement.editable && (
        <ReadOnlyNotice
          signedIn={mallMember !== null}
          onLogin={loginMallMember}
          onRenew={() => openMallStore(options, setStatus)}
          onDongle={() => setStatus(tr('entitlement.insertDongle'))}
        />
      )}
      {elementRestricted && (
        <div
          data-testid="element-restricted-notice"
          role="status"
          style={{ padding: '6px 12px', borderBottom: '1px solid #F0D6A8', background: '#FFF8E6', color: '#7A5200', fontSize: 12.5 }}
        >
          {tr('status.elementEditRestricted')}
        </div>
      )}

      {isStart || !activeDoc ? (
        <>
          <div style={{ flex: 1, minHeight: 0 }}>
            <StartPage
              options={options}
              member={mallMember}
              entitlement={entitlement}
              recentTemplates={recents}
              onLogin={loginMallMember}
              onBuy={buyMallMembership}
              onRefreshSubscription={refreshMallSubscription}
              refreshingSubscription={refreshingSubscription}
              onMall={() => openMallStore(options, setStatus)}
              onNew={requestNew}
              onOpen={() => void handleOpen()}
              onOpenRecent={(item) => void handleOpenRecent(item)}
              onLoadTemplate={loadCloudContent}
            />
          </div>
        </>
      ) : (
        <>
          <div style={{ display: 'flex', flex: 1, minHeight: 0 }}>
            {showLayerPanel && (
              <LayerPanel
                doc={activeDoc}
                activeLayerId={activeLayerId}
                selectedId={activeTab.selectedId}
                onSelectObject={handleSelectObject}
                onDeleteObject={deleteObject}
                onToggleObjectVisible={toggleVisible}
                onReorderObject={reorderObject}
                onSelectLayer={setActiveLayer}
                onCreateLayer={createLayer}
                onCopyLayer={() => activeLayerId && copyLayerById(activeLayerId)}
                onDeleteLayer={() => {
                  if (!doc || activeLayerId === DEFAULT_LAYER_ID) return
                  const layer = layerById(normalizeLayers(doc.layers), activeLayerId)
                  if (!layer) return
                  const count = objectCountOfLayer(doc, layer.id)
                  if (count > 0 && !window.confirm(tr('layer.deleteConfirm', { name: layer.name, count }))) return
                  deleteLayerById(layer.id)
                }}
                onRenameLayer={() => openLayerDialog('rename')}
                onLayerProperties={() => openLayerDialog('properties')}
                onToggleLayerVisible={toggleLayerVisible}
                onToggleLayerLock={toggleLayerLock}
                onMoveLayer={moveLayerById}
                onClose={() => setShowLayerPanel(false)}
                onHide={() => setShowLayerPanel(false)}
                restricted={elementRestricted}
                editableIds={editableElementIds}
                onRowContextMenu={(objId, x, y) => {
                  if (elementRestricted && !isElementEditable(objId)) {
                    setStatus(tr('status.elementEditRestricted'))
                    return
                  }
                  patchTab(active, (t) => ({ ...t, selectedId: objId }))
                  handleContextMenu(x, y, true, 1)
                }}
              />
            )}
            <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0, position: 'relative' }}>
              <div style={{ display: 'flex', flex: 1, minHeight: 0 }}>
                <WorkArea
                  doc={activeDoc}
                  docKey={active}
                  selectedId={activeTab.selectedId}
                   onSelect={handleSelectObject}
                  onSync={handleSync}
                  zoom={activeTab.zoom}
                  zoomMode={activeTab.zoomMode ?? 'win'}
                  setZoom={(z, automatic) => patchTab(active, (t) => ({ ...t, zoom: Math.max(MIN_ZOOM, Math.min(4, z)), zoomMode: automatic ? t.zoomMode : 'manual' }))}
                  recordIndex={activeTab.recordIdx}
                  datasetName={datasetName}
                  keyboardValues={keyboardValues}
                  onMouseMove={(x, y) => {
                    if (options.unit === 'inch') setCursor(`${(x / 25.4).toFixed(3)}, ${(y / 25.4).toFixed(3)} in`)
                    else setCursor(`${x.toFixed(2)}, ${y.toFixed(2)} ${translate(options.language, 'unit.mm')}`)
                  }}
                  onMouseLeave={() => setCursor('')}
                  showRulers={options.showRulers}
                   showGrid={options.showGrid}
                   showOutsideLabel={options.showOutsideLabel}
                   allowScript={allowScript}
                  workspaceBg={options.workspaceBg}
                  unit={options.unit}
                  onCanvasReady={(c) => (canvasRef.current = c)}
                  tool={activeTab.tool}
                  createShape={shapeKind}
                  onCreateAt={handleCreateAt}
                  onCreateRect={handleCreateRect}
                  onContextMenu={handleContextMenu}
                  onDoubleClick={handleDoubleClick}
                  onBlankDoubleClick={options.dblClickBlankOpensLabelFormat ? handleBlankDoubleClick : undefined}
                  onToolObjClick={(id) => {
                    if (elementRestricted && !isElementEditable(id)) {
                      setStatus(tr('status.elementEditRestricted'))
                      return
                    }
                    patchTab(active, (tab) => ({ ...tab, selectedId: id, tool: 'select' }))
                    // 没有数据源的对象不弹「修改数据」框，直接在状态栏提示一句。
                    const target = activeDoc ? findObjectById(activeDoc.objects, id) : undefined
                    const hasSource = Boolean(target && 'source' in target && (target as { source?: unknown }).source)
                    const subs = (target as { subSources?: unknown[] } | undefined)?.subSources ?? []
                    if (!hasSource && subs.length === 0) {
                      setStatus(tr('status.objectHasNoData'))
                      return
                    }
                    setModal('changedata')
                  }}
                  onCtrlDragDuplicate={elementRestricted ? undefined : duplicateAt}
                  onOutOfBoundsChange={handleOutOfBoundsChange}
                  selectionRequest={selectionRequest}
                  lockedObjectIds={lockedElementIds}
                  labelRotation={labelRotation}
                  onRotate={() => setLabelRotation(((labelRotation + 90) % 360) as 0 | 90 | 180 | 270)}
                />
                {showPrintPanel && (
                  <div style={{ display: 'flex', flexDirection: 'column', height: '100%', flexShrink: 0, overflow: 'hidden' }}>
                    <div style={{ flex: 1, minHeight: 0, display: 'flex' }}>
                      <PrintDock
                        doc={activeDoc}
                        busy={busy}
                        count={activeTab.count}
                        setCount={(n) => patchTab(active, (t) => ({ ...t, count: n }))}
                        copies={activeTab.copies}
                        setCopies={(n) => patchTab(active, (t) => ({ ...t, copies: n }))}
                        recordIndex={activeTab.recordIdx}
                        recordTotal={dbRecordCount}
                        onRecordChange={setRecord}
                        locateField={effectiveLocateSearch.field}
                        locateContent={effectiveLocateSearch.content}
                        onLocateContentChange={(value) => updateLocateSearch({ content: value })}
                        onLocateSearch={quickLocateRecord}
                        onPrinterSettings={() => setModal('printer')}
                        onPrinterChange={(next) => {
                          // 右侧面板的打印机与「标签格式设置」/新建标签共用同一份偏好。
                          writeDefaultPrinter(next)
                          applyDocument((d) => ({ ...d, printer: next }), { coalesceKey: 'printer' })
                        }}
                        effectivePrinter={printer}
                        queueNotice={queueNotice}
                        onData={elementRestricted ? () => setStatus(tr('status.elementEditRestricted')) : () => setModal('data')}
                        onOpenLocate={() => setModal('locate')}
                        onOpenPrintDialog={openPrintDialog}
                        keyboardInputs={keyboardInputFields(keyboardInputLabels, keyboardValues, keyboardPlaceholders, keyboardInputErrors)}
                        onKeyboardValueChange={(label, value) => setKeyboardValues((prev) => ({ ...prev, [label]: value }))}
                        onPrint={() => handlePrintNow(false)}
                        onCancel={cancelCurrentOperation}
                        autoPrintAvailable={weighAutoPrint}
                        autoPrinting={autoPrint.active}
                        onToggleAutoPrint={autoPrint.active ? autoPrint.stop : autoPrint.start}
                        onHide={() => setShowPrintPanel(false)}
                      />
                    </div>
                  </div>
                )}
              </div>
              <PrintProgressOverlay progress={printProgress} status={status} />
            </div>
          </div>
        </>
      )}

      {showStatusBar && (
        <StatusBar
          status={syncNotice ? [status, syncNotice].filter(Boolean).join(' · ') : status}
          printerLabel={isStart ? tr('status.printer') : printPrinterInfo.label}
          labelSpec={isStart || !activeDoc ? tr('status.paper') : labelSpecOf(activeDoc, options.language)}
          dbStatus={isStart ? tr('status.database') : dbStatus}
          cursor={cursor}
          objectInfo={isStart ? '' : objectInfo}
          zoom={isStart ? 1 : activeTab.zoom}
          onZoom={(z) => !isStart && setZoomBy(z)}
          onLabelSpec={isStart || !activeDoc || elementRestricted ? undefined : () => setModal('labelFormat')}
          unit={options.unit}
        />
      )}

      {/* 显示对象信息浮窗（查看 → 显示对象信息 / Ctrl+R） */}
      {showObjectInfo && !isStart && selectedObj && <ObjectInfoPopup obj={selectedObj} onClose={() => setShowObjectInfo(false)} />}

      <input ref={fileInputRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={addImageFile} />
      {pdfImport && activeDoc && (
        <PdfImportDialog
          fileName={pdfImport.fileName}
          data={pdfImport.data}
          labelWidthMm={activeDoc.widthMm}
          labelHeightMm={activeDoc.heightMm}
          printerDpi={activeDoc.printer?.dpi && activeDoc.printer.dpi > 0 ? activeDoc.printer.dpi : 300}
          onCancel={() => setPdfImport(null)}
          onImport={handlePdfImportConfirm}
        />
      )}
      {previewUrl && <PreviewModal url={previewUrl} label={`${activeDoc?.widthMm ?? 0} × ${activeDoc?.heightMm ?? 0} mm`} onClose={() => setPreviewUrl(null)} />}
      {hanxinKeysOpen && <HanxinKeys onClose={() => setHanxinKeysOpen(false)} />}
      {modal === 'share' && activeDoc && <ShareTemplateDialog doc={activeDoc} context={shareContext(options)} onClose={() => setModal(null)} />}
      {keyboardDraft && <KeyboardInputModal labels={keyboardDraft.labels} placeholders={keyboardPlaceholders} serialCharsets={keyboardSerialCharsets} initial={keyboardValues} isTest={keyboardDraft.isTest} onClose={() => setKeyboardDraft(null)} onSubmit={handleKeyboardSubmit} onHelp={() => setContextHelp('source')} />}
      {renewNotice && <EnterpriseRenewNotice onClose={() => setRenewNotice(false)} />}
      {printWarning && (
        <PrintOutOfBoundsNotice
          count={outOfBoundsCount}
          onCancel={cancelPrintWarning}
          onContinue={confirmPrintWarning}
        />
      )}
      {contextHelp && <HelpDialog initialTopic={contextHelp} onClose={() => setContextHelp(null)} />}
      {openingFile && (
        <div role="status" data-testid="template-opening" style={{ position: 'fixed', top: 68, left: '50%', transform: 'translateX(-50%)', zIndex: 210, maxWidth: '85vw', overflowWrap: 'anywhere', padding: '12px 20px', background: '#123e65', color: 'white', borderRadius: 8 }}>
          {tr('common.loading')} {openingFile.split(/[\\/]/).pop()}
        </div>
      )}
      {openError && (
        <Modal title={tr('dialog.openTemplate.title')} testId="template-open-error" trapFocus width={450}
          onClose={() => setOpenError('')}
          footer={<button type="button" onClick={() => setOpenError('')}>{tr('common.ok')}</button>}>
          <div role="alert" style={{ overflowWrap: 'anywhere' }}>{openError}</div>
        </Modal>
      )}
      <ModalHost
        onHelp={setContextHelp}
        modal={modal}
        setModal={setModal}
        activeDoc={activeDoc}
        selectedObj={selectedObj}
        propsTab={propsTab}
        options={options}
        printer={printer}
        serverUrl={options.serverUrl}
        onMallMember={setMallMember}
        onMallLogin={handleMallLogin}
        elementRestricted={elementRestricted}
        canConfigureOpenElement={canConfigureOpenElement}
        selectedElementOpen={selectedElementOpen}
        onToggleOpenElement={(open) => { if (selectedObj) toggleOpenElement(selectedObj.id, open) }}
        importWarnings={importWarnings}
        dbRecordCount={dbRecordCount}
        dbCols={dbCols}
        dbRows={dbRows}
        dbCurrentIndex={activeTab?.recordIdx ?? 0}
        printRange={activeTab?.printRange ?? 'all'}
        setPrintRange={(value) => { if (activeTab) patchTab(active, (tab) => ({ ...tab, printRange: value })) }}
        printSelectedRecords={activeTab?.printSelectedRecords ?? ''}
        setPrintSelectedRecords={(value) => { if (activeTab) patchTab(active, (tab) => ({ ...tab, printSelectedRecords: value })) }}
        locateSearch={effectiveLocateSearch}
        onLocateSearchChange={updateLocateSearch}
        tabs={tabs}
        active={active}
        startKey={START}
        onNew={handleNewFromDialog}
        onApplyLabelFormat={handleApplyLabelFormat}
        onRequestNew={requestNew}
        onPrinterSave={handlePrinterSave}
        onPrinterPreferenceSave={(printer) => {
          writeDefaultPrinter(printer)
          setStatus(tr('status.printerSaved'))
        }}
        onPrinterInstall={(installed) => {
          // 「安装 内置驱动打印机」装出来的是一台软件打印机（走指令文件端口），随模板保存。
          writeDefaultPrinter(installed)
          if (!isStart) applyDocument((d) => ({ ...d, printer: installed }), { coalesceKey: 'printer' })
          setStatus(tr('status.printerInstalled', { name: installed.printerName ?? '' }) + tr('status.savedWithTemplate'))
        }}
        onPrinterRemove={(removedValue) => {
          // 真机的「移除」是卸载这台软件打印机：全局偏好与当前模板的绑定都要清掉，
          // 否则 readDefaultPrinter() 的回退会让它“删不掉”。
          const saved = readDefaultPrinter()
          if (removedValue && builtInPrinterValue(saved.printerName ?? '') === removedValue) {
            writeDefaultPrinter(defaultPrinterConfig())
          }
          applyDocument((d) => ({ ...d, printer: undefined }), { coalesceKey: 'printer' })
          setStatus(tr('status.printerRemoved'))
        }}
        onDataImport={handleDataImport}
        onImportReplace={handleImportReplace}
        onImportReplaceAll={handleDataReplaceAll}
        onDataDelete={handleDataDelete}
        onConnectionSave={handleConnectionSave}
        onConnectionDelete={handleConnectionDelete}
        onRenameField={handleRenameField}
        onCloudLoad={loadCloudContent}
        onOpenLib={openLibItem}
        onOpenJson={async (json, name) => {
          try {
            const d = await prepareOpenedTemplate(fromDocJson(json))
            const title = storedTemplateName(d.name, name, tr('common.untitledLabel'))
            openDoc(d, title)
            setModal(null)
            setStatus(tr('status.sharedTemplateLoaded', { name: title }))
          } catch { setStatus(tr('status.sharedTemplateInvalid')) }
        }}
        onSaveCurrent={async () => {
          if (!entitlement.features.cloudTemplates) {
            setStatus(tr(entitlement.editable ? 'entitlement.featureLocked' : 'entitlement.readOnly'))
            return { ok: false, message: tr('entitlement.featureLocked') }
          }
          if (!activeDoc || !activeTab) return { ok: false, message: tr('status.noTemplate') }
          let thumb = ''
          try { thumb = await renderLabelDataUrl(activeDoc, { dpi: 60, ctx: createPrintContext({ doc: activeDoc, printer, copies: activeTab.copies, count: activeTab.count, keyboardValues, recordIndex: activeTab.recordIdx, datasetName: activeTab.datasetName }) }) } catch { /* 缩略图失败不阻塞保存 */ }
           const r = await window.maxlabel.saveTemplateToLib(activeDoc.name, JSON.stringify(redactDocumentSecrets({ ...activeDoc, thumb }), null, 2))
           return r
        }}
        onMsg={setStatus}
        onOptionsSave={setOptions}
        onPatchDoc={(patch) => applyDocument((doc) => ({ ...doc, ...patch }), { coalesceKey: 'document-properties' })}
        onUpdateObject={(patch) => {
          if (!selectedObj) return
          // 019：「图层」下拉是一次整组换层 —— 走图层命令，分组子对象跟随父组（T023）
          if (typeof patch.layerId === 'string' && Object.keys(patch).length === 1) {
            moveObjectsToLayerById([selectedObj.id], patch.layerId)
            return
          }
          updateObject(selectedObj.id, patch)
        }}
        onKeyOrderSave={(order) => applyDocument((doc) => ({ ...doc, keyboardOrder: order }), { coalesceKey: 'keyboard-order' })}
        onLocate={setRecord}
        onPreview={(indices) => { if (!isStart && activeTab) void handlePreview(indices?.length ?? activeTab.count, indices) }}
        onTestPrint={() => { if (!isStart && activeTab) handlePrintNow(true) }}
        printTitle={activeTab?.title ?? activeDoc?.name ?? tr('common.untitledLabel')}
        printPrinterLabel={isStart ? tr('status.printer') : [printPrinterInfo.label, queueNotice].filter(Boolean).join(' · ')}
        printPrinterPosition={isStart ? '—' : printPrinterInfo.position}
        printCount={isStart ? 1 : Math.max(1, activeTab?.count ?? 1)}
        setPrintCount={(value) => { if (activeTab) patchTab(active, (tab) => ({ ...tab, count: value })) }}
        printCopies={activeTab?.copies ?? 1}
        setPrintCopies={(value) => { if (activeTab) patchTab(active, (tab) => ({ ...tab, copies: value })) }}
        printStartRecord={(activeTab?.recordIdx ?? 0) + 1}
        setPrintStartRecord={(value) => { if (activeTab) setRecord(value - 1) }}
        printStartLabel={activeTab?.startLabel ?? 1}
        setPrintStartLabel={(value) => { if (activeTab) patchTab(active, (tab) => ({ ...tab, startLabel: Math.max(1, value) })) }}
        printAdvanced={dbAdv}
        setPrintAdvanced={setPrintAdvanced}
        onPrint={(count, recordIndices) => { setModal(null); handlePrintNow(false, count, { recordIndices }) }}
        onSetActive={setActive}
        onRefreshLibrary={() => {}}
      />

      {modal === 'update' && (
        <UpdateDialog
          result={updateResult}
          state={updateState}
          onClose={() => setModal(null)}
          onRetry={handleCheckUpdate}
          onDownload={handleDownloadUpdate}
          onCancel={handleCancelUpdate}
          onInstall={() => { void prepareUpdateInstall() }}
        />
      )}

      {layerDialog && (
        <LayerPropsDialog
          layer={layerDialog.layer}
          mode={layerDialog.mode}
          onClose={() => setLayerDialog(null)}
          onSave={(patch) => {
            const target = layerDialog.layer
            renameLayerById(target.id, patch.name)
            if (patch.visible !== (target.visible !== false)) toggleLayerVisible(target.id)
            if (patch.locked !== (target.locked === true)) toggleLayerLock(target.id)
            setLayerDialog(null)
          }}
        />
      )}

      {modal === 'openTemplate' && (
        <OpenTemplateDialog
          options={options}
          member={mallMember}
          recents={recents}
          onClose={() => setModal(null)}
          onOpenLocal={() => { setModal(null); void handleOpenLocalFile() }}
          onOpenRecent={(item) => { setModal(null); void handleOpenRecent(item) }}
          onOpenCloud={(content, name, origin) => { setModal(null); void loadCloudContent(content, name, origin) }}
          onSourceChange={(source) => {
            const next = { ...options, lastOpenTemplateSource: source }
            setOptions(next)
            saveOptions(next)
          }}
          onLogin={() => setModal('mallLogin')}
        />
      )}

      {saveRequest && (() => {
        const saveOrigin = tabs.find((tab) => tab.key === saveRequest.tab.key)?.cloudOrigin
        const restrictedSave = resolveTabElementEditMode(saveRequest.tab.doc, saveRequest.tab.elementEditMode) === 'restricted'
        return (
          <TemplateSaveDialog
            key={saveRequest.tab.key}
            options={options}
            member={mallMember}
            name={cloudTemplateName(saveRequest.tab.doc.name, saveRequest.tab.path ?? saveOrigin?.name)}
            localPath={saveRequest.saveAs ? undefined : saveRequest.tab.path}
            origin={restrictedSave ? undefined : saveOrigin}
            startInCloud={restrictedSave ? false : Boolean(saveOrigin && !saveRequest.tab.path)}
            localOnly={restrictedSave}
            saveAs={saveRequest.saveAs}
            onCommit={saveRequest.commit}
            onClose={saveRequest.cancel}
            onLogin={() => setModal('mallLogin')}
            loginOpen={modal === 'mallLogin'}
          />
        )
      })()}

      {barcodePreflightDialog}
      {promptDialog}

      {(recoveryJobs.length > 0 || unreadableReceipts > 0) && (
        <Modal
          title={tr('print.recovery.title')}
          onClose={() => { setRecoveryJobs([]); setUnreadableReceipts(0) }}
          width={460}
          testId="print-recovery"
          footer={(
            <>
              <button type="button" onClick={() => { setRecoveryJobs([]); setUnreadableReceipts(0) }}>{tr('print.recovery.later')}</button>
              {recoveryJobs.length > 0 && <button type="button" onClick={async () => {
                const ids = recoveryJobs.map((job) => job.jobId)
                try {
                  await window.maxlabel.printRecovery(ids)
                  if (!printJobJournal.acknowledge(ids)) throw new Error()
                  setRecoveryJobs((jobs) => jobs.filter((job) => !ids.includes(job.jobId)))
                } catch {
                  setStatus(tr('print.recovery.saveFailed'))
                }
              }}>{tr('print.recovery.acknowledge')}</button>}
            </>
          )}
        >
          {unreadableReceipts > 0 && <p role="alert">{tr('print.recovery.unreadable', { count: unreadableReceipts })}</p>}
          {recoveryJobs.length > 0 && <p>{tr('status.pendingJobs', { count: recoveryJobs.length })}</p>}
          <ul style={{ maxHeight: 180, overflow: 'auto' }}>
            {recoveryJobs.map((job) => (
              <li key={job.jobId}>
                {tr('print.recovery.job', { title: job.title, sent: job.sentPhysicalCount, total: job.physicalCount })}
                {job.template && <div title={job.template} style={{ overflowWrap: 'anywhere' }}>{job.template}</div>}
                {(job.printer || job.submittedAt) && <div>{[job.printer, job.submittedAt && new Date(job.submittedAt).toLocaleString(options.language)].filter(Boolean).join(' · ')}</div>}
                {job.uncertain && <div>{tr('print.recovery.range', { first: job.uncertain.first, last: job.uncertain.last })}</div>}
                {job.uncertain?.records?.length ? <div>{tr('print.recovery.records', {
                  dataset: job.uncertain.dataset ?? '',
                  records: job.uncertain.records.join(', ') + (job.uncertain.recordsTruncated ? '…' : '')
                })}</div> : null}
              </li>
            ))}
          </ul>
        </Modal>
      )}

      {/* 画布右键上下文菜单 */}
      {contextMenu?.visible && (
        <ContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          items={contextMenuItems}
          onClose={() => setContextMenu(null)}
        />
      )}
    </div>
    </I18nProvider>
  )
}

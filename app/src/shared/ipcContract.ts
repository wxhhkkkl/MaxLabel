import type { PortConfig } from './domain/printer'
import type { Edition, EntitlementState } from './domain/entitlement'
import type { IpcErrorFields } from './i18n/types'
import type { ScaleReadRequest, ScaleReadResult, ScaleTestRequest, ScaleTestResult } from './scale/types'
import type { NativeTextLayout, NativeTextRequest } from './print/nativeText'
import type { GdiPrintJob, GdiPrintResult } from './print/gdiPrint'
import type { PrintSnapshotPackage, PrintSnapshotReport } from './print/printSnapshot'

export type { DongleState, Edition, EntitlementState, FeatureKey, FeatureSet } from './domain/entitlement'

/** Single source of truth for privileged IPC channel names. Keep channel
 * naming out of feature code so preload and main cannot silently drift. */
export const IPC_CHANNELS = Object.freeze({
  printLabel: 'print-label', previewOpen: 'preview:open', previewPageRequest: 'preview:page-request', previewPageResponse: 'preview:page-response', printCommand: 'print:command', printCommandFile: 'command:send-file', printGdi: 'print:gdi', printerQuery: 'printer:query', printerDriverSettings: 'printer:driver-settings', printableArea: 'printers:printableArea', printCancel: 'print:cancel', printStage: 'print:stage', printRecovery: 'print:recovery',
  nativeTextRasterize: 'native-text:rasterize',
  exportBarcodes: 'export:barcodes', barcodeCopy: 'barcode:copy', portsList: 'ports:list', printersList: 'printers:list', printersEnsureQueue: 'printers:ensure-queue', fontsList: 'fonts:list',
  cloudRegister: 'cloud:register', cloudLogin: 'cloud:login', cloudLogout: 'cloud:logout', cloudSave: 'cloud:save', cloudList: 'cloud:list', cloudLoad: 'cloud:load', cloudDelete: 'cloud:delete', cloudOpen: 'cloud:open', cloudDatabases: 'cloud:databases', cloudDatabaseTables: 'cloud:database-tables', cloudDatabaseRows: 'cloud:database-rows',
  cloudCredentialLoad: 'cloud-credentials:load', cloudCredentialSave: 'cloud-credentials:save', cloudCredentialClear: 'cloud-credentials:clear',
  licenseStatus: 'license:status', licenseActivate: 'license:activate', licenseCheck: 'license:check',
  entitlementStatus: 'entitlement:status', entitlementChanged: 'entitlement:changed',
  updateCheck: 'update:check', updateDownload: 'update:download', updateCancel: 'update:cancel', updateInstall: 'update:install', updateState: 'update:state', updateChanged: 'update:changed',
  dbTest: 'db:test', dbQuery: 'db:query', dbCancel: 'db:cancel', dbSaveSecret: 'db:save-secret',
  scaleRead: 'scale:read', scaleTest: 'scale:test', scaleCancel: 'scale:cancel', scaleListPorts: 'scale:list-ports',
  sharedTemplatesList: 'sharedTemplates:list', sharedTemplatesPublish: 'sharedTemplates:publish', sharedTemplatesLoad: 'sharedTemplates:load', sharedTemplatesDelete: 'sharedTemplates:delete',
  logPrint: 'log:print', logList: 'log:list', hanxin: 'hanxin:request', imageRead: 'image:read', imageListDirectory: 'image:listDirectory', pdfRead: 'pdf:read', imageFetchCloud: 'image:fetchCloud', imageExportToDirectory: 'image:exportToDirectory', pickFile: 'dialog:pickFile', pickFiles: 'dialog:pickFiles', pickDir: 'dialog:pickDir', confirmClose: 'dialog:confirmClose',
  printSnapshotStatus: 'print:snapshotStatus',
  printSnapshotEnqueue: 'print:snapshotEnqueue',
  datasetOpenSource: 'dataset:openSource', datasetReadSource: 'dataset:readSource',
  closeRequested: 'app:close-requested', closeWindow: 'app:close-window', appConfigLoad: 'app:config-load', appConfigSave: 'app:config-save', logExport: 'log:export', logClear: 'log:clear', logOpen: 'log:open', logDelete: 'log:delete',
  appVersion: 'app:version', appWindowTitle: 'app:window-title',
  templateSave: 'template:save', templateOpen: 'template:open', templateOpenPath: 'template:openPath', templateTakeStartupPath: 'template:takeStartupPath', templateSaveTo: 'template:saveTo', templateList: 'template:list', templateSaveToLib: 'template:saveToLib', templateDelete: 'template:delete',
  mallLogin: 'mall:login', mallLogout: 'mall:logout', mallSession: 'mall:session', mallOpen: 'mall:open', mallPlans: 'mall:plans',
  mallKicked: 'mall:kicked',
  mallEnterpriseRole: 'mall:enterprise-role',
  mallSmsSend: 'mall:sms-send', mallCaptchaEnabled: 'mall:captcha-enabled', mallCaptchaGet: 'mall:captcha-get', mallCaptchaCheck: 'mall:captcha-check',
  mallWechatCreate: 'mall:wechat-create', mallWechatQuery: 'mall:wechat-query', mallWechatComplete: 'mall:wechat-complete', mallWechatAbandon: 'mall:wechat-abandon',
  mallTemplateList: 'mall:template-list', mallTemplateLoad: 'mall:template-load', mallTemplateSave: 'mall:template-save', mallTemplateDelete: 'mall:template-delete', mallTemplateShare: 'mall:template-share',
  mallPurchasedLabels: 'mall:purchased-labels', mallOpenProduct: 'mall:open-product',
  mallSaveTextFile: 'mall:save-text-file',
  mallSharedList: 'mall:shared-list', mallSharedLoad: 'mall:shared-load',
  shareOverview: 'share:overview',
  shareFileDownload: 'share:file-download',
  shareContentPage: 'share:content-page', shareContentGet: 'share:content-get',
  shareContentCreate: 'share:content-create', shareContentUpload: 'share:content-upload',
  shareContentUpdate: 'share:content-update', shareContentDelete: 'share:content-delete', shareContentMine: 'share:content-mine',
  shareFolderList: 'share:folder-list', shareFolderCreate: 'share:folder-create',
  shareFolderUpdate: 'share:folder-update', shareFolderDelete: 'share:folder-delete',
  shareFolderMembers: 'share:folder-members', shareFolderUpdateMembers: 'share:folder-update-members',
  sharePersonalFolderList: 'share:personal-folder-list',
  sharePersonalFolderCreate: 'share:personal-folder-create',
  sharePersonalFolderUpdate: 'share:personal-folder-update',
  sharePersonalFolderMove: 'share:personal-folder-move',
  sharePersonalFolderDelete: 'share:personal-folder-delete',
  sharePlatformPage: 'share:platform-page', sharePlatformGet: 'share:platform-get'
} as const)

/** 商城调用上下文：地址与租户由渲染层从系统设置传入，主进程逐次校验。 */
export interface MallContext {
  baseUrl: string
  tenantId: number
}

/** 软件内登录：手机号密码 / 短信验证码。微信扫码走单独的轮询通道。 */
export type MallLoginPayload =
  | { method: 'password'; mobile: string; password: string }
  | { method: 'sms'; mobile: string; code: string }

/** 滑块验证码发给渲染层的部分；secretKey 只保留在主进程。 */
export interface MallCaptchaChallenge {
  token: string
  originalImageBase64: string
  jigsawImageBase64: string
}

export interface MallWechatScan {
  ticket: string
  qrContent: string
  expiresIn: number
}

export type MallWechatQueryState =
  | { status: 'completed'; member: MallMember }
  | { status: 'need-profile'; nickname?: string }
  | { status: 'expired' }
  | { status: 'pending' }

/** MaxLabelMall 会员快照（桌面端只保存脱敏身份与订阅状态）。 */
export interface MallMember {
  userId: number
  mobileMasked: string
  nickname?: string
  /** 会员资料中的公司名称；缺失时界面显示“未填写”。 */
  companyName?: string
  /** 会员头像地址（仅 http/https）。 */
  avatarUrl?: string
  /** 当前有效版本中的最高档；未订阅时为 none。 */
  edition?: Edition
  /** 账号当前持有的有效版本（用于取最高档）。 */
  activeEditions?: Edition[]
  subscriptionActive: boolean
  /** 权益来源：个人订阅 / 企业席位 */
  subscriptionSource?: 'personal' | 'enterprise'
  /** 企业来源时的企业 ID / 企业名称 */
  orgId?: number
  orgName?: string
  subscriptionEndDate?: string | null
  subscriptionEndTime?: string | null
  remainingDays?: number
  periodMonths?: number | null
  sourceOrderNo?: string | null
}

/** 商城订单里解析出的已购买标签纸规格（按尺寸去重）。 */
export interface PurchasedLabelSpec {
  widthMm: number
  heightMm: number
  /** 列表展示名（商品名 + 规格）。 */
  name: string
  productName: string
  orderId?: number
  orderNo?: string
  createTime?: number | string
}

/** 打印快照入队：主进程落本地待传队列并异步上传。 */
export interface PrintSnapshotEnqueuePayload {
  record: Omit<PrintSnapshotReport, 'snapshot'>
  snapshot: PrintSnapshotPackage
  memberId: number
  mall?: { baseUrl: string; tenantId: number; enabled: boolean }
}

/** 私有云端模板元数据。 */
export interface MallTemplateMetadata {
  id: number
  name: string
  sizeBytes: number
  widthMm?: number
  heightMm?: number
  category?: string
  keywords?: string
  shareStatus?: number | null
  createTime?: string
  updateTime?: string
  /** 示意图（SVG data URL，由商城后端从正文生成）。 */
  thumb?: string
}

export interface MallTemplateContent extends MallTemplateMetadata {
  content: string
}

/** 平台共享模板元数据（发布者只展示脱敏昵称）。 */
export interface MallSharedTemplate {
  id: number
  name: string
  widthMm?: number
  heightMm?: number
  category?: string
  keywords?: string
  publisherNickname?: string
  publishedTime?: string
  /** 示意图（SVG data URL，由商城后端从正文生成）。 */
  thumb?: string
}

export interface MallSharedTemplateContent extends MallSharedTemplate {
  content: string
}

/** 共享空间概览（个人 / 企业）。 */
export interface ShareSpaceOverview {
  personal: {
    edition: string
    quotaBytes: number
    usedBytes: number
    remainingBytes: number
    canUpload: boolean
  }
  enterprise: {
    orgId: number
    orgName: string
    edition: string
    seatActive: boolean
    licenseActive: boolean
    isAdmin: boolean
    quotaBytes: number
    usedBytes: number
    remainingBytes: number
    canUpload: boolean
    readOnly: boolean
  } | null
}

export interface ShareContentItem {
  id: number
  scope: number
  folderId?: number | null
  contentType: number
  name: string
  sizeBytes: number
  widthMm?: number
  heightMm?: number
  category?: string
  keywords?: string
  uploaderMemberId?: number
  uploaderNickname?: string
  createTime?: string
  canDelete?: boolean
  /** 当前会员是否有该内容的编辑权限（企业模板：上传者/管理员/文件夹逐人可编辑）。 */
  canEdit?: boolean
  /** 后端生成的预览图（data URL）；没有时前端按内容类型显示图标。 */
  thumb?: string | null
}

export interface ShareContentDetail extends ShareContentItem {
  storageType: number
  content?: string | null
  downloadUrl?: string | null
  mimeType?: string
}

export interface ShareFolderItem {
  id: number
  name: string
  /** 父文件夹；空 = 根目录（个人空间多层，企业空间单层） */
  parentId?: number | null
  memberCount: number
  contentCount?: number | null
  usedBytes?: number | null
  canManage?: boolean
}

export interface ShareFolderMember {
  memberId: number
  nickname?: string
  mobile?: string
  role?: number
  /** 显式配置后表示是否可访问；未配置时前端按“全部可访问、只读”展示。 */
  visible?: boolean
  /** 企业文件夹逐人权限：可编辑；未设置默认 false。 */
  canEdit?: boolean
  /** 企业文件夹逐人权限：可删除；未设置默认 false。 */
  canDelete?: boolean
}

/** 保存企业文件夹成员权限时的载荷；visible=false 表示移出可访问名单。 */
export interface ShareFolderMemberPermission {
  memberId: number
  visible: boolean
  canEdit: boolean
  canDelete: boolean
}

export interface PlatformContentItem {
  id: number
  contentType: number
  name: string
  sizeBytes: number
  widthMm?: number
  heightMm?: number
  category?: string
  keywords?: string
  publishedTime?: string
  thumb?: string | null
}

export interface PlatformContentDetail extends PlatformContentItem {
  storageType: number
  content?: string | null
  downloadUrl?: string | null
  mimeType?: string
}

export interface ShareContentQuery {
  scope: number
  folderId?: number | null
  contentType?: number
  keyword?: string
  pageNo?: number
  pageSize?: number
}

/** 会员授权周期（商城返回，桌面端只展示）。 */
export interface MallPlan {
  spuId: number
  skuId: number
  name: string
  /** 套餐所属会员版本；后端未返回时不可作为版本套餐购买。 */
  edition?: Edition
  periodMonths: number
  price: number
  picUrl?: string
  stock?: number
  sort?: number
}

/** 原版 云模板的保存/分享元数据。保持在共享契约中，避免 renderer 自行拼接远程载荷。 */
export interface CloudTemplateMetadata {
  keywords: string
  description: string
  category: string
  scope: 'user' | 'group'
  shared: boolean
}

export interface CloudDatabaseSummary {
  id: string
  name: string
  updatedAt?: string
}

export interface CloudDatabaseTable {
  name: string
  columns: string[]
  rowCount?: number
}

export interface LicenseStateDto {
  active: boolean
  machineId: string
  holder: string | null
  key?: string | null
  expiresAt?: string | null
  lastCheckAt?: string | null
}

/** 版本检查结果（帮助 install_upgrade.html：启动自动检查 + 帮助菜单手工检查共用）。 */
export interface UpdateCheckResultDto {
  /** update=有新版本；latest=已是最新；unavailable=取不到清单（启动路径静默忽略）。 */
  status: 'update' | 'latest' | 'unavailable'
  current: string
  latest?: string
  notes?: string
  releaseDate?: string
  message?: string
  messageKey?: string
  messageParams?: Record<string, string | number>
}

export interface UpdateProgressDto {
  percent: number
  transferred: number
  total: number
  bytesPerSecond: number
}

export type UpdateStateName =
  | 'idle' | 'checking' | 'available' | 'latest' | 'downloading' | 'ready' | 'installing' | 'error'

export interface UpdateStateDto {
  state: UpdateStateName
  current: string
  latest?: string
  notes?: string
  releaseDate?: string
  progress?: UpdateProgressDto
  error?: string
  messageKey?: string
  messageParams?: Record<string, string | number>
}

export interface UpdateActionResult {
  ok: boolean
  error?: string
  messageKey?: string
  messageParams?: Record<string, string | number>
}

export type CommandPayload = {
  /** UI language for the save dialog when printing commands to a file. */
  language?: 'zh-CN' | 'en-US'
  segments?: Array<{ type: 'text'; str: string } | { type: 'bin'; data: Uint8Array }>
  text?: string
  encoding: 'utf8' | 'gbk'
  port: PortConfig
}

/** 打印机双向查询（计数器/状态）：只对 TCP / COM / USB 原生直连有意义。 */
export type PrinterQueryPayload = {
  text: string
  encoding: 'utf8' | 'gbk'
  port: PortConfig
  timeoutMs?: number
}

export interface PrinterQueryResponse extends IpcErrorFields {
  ok: boolean
  canceled?: boolean
  /** 打印机原始响应（ASCII/Latin-1）。 */
  text?: string
  message?: string
}

export type PrintTransportStatus = 'accepted' | 'failed' | 'unknown' | 'canceled'

export interface PrintTransportResult extends IpcErrorFields {
  ok: boolean
  canceled?: boolean
  status?: PrintTransportStatus
  bytesWritten?: number
  message?: string
}

export interface PrintBatchReceipt {
  title: string
  total: number
  index: number
  first: number
  last: number
  staged?: boolean
  template?: string
  printer?: string
  dataset?: string
  records?: number[]
  recordsTruncated?: boolean
}

export interface RecoverablePrintJob {
  jobId: string
  title: string
  physicalCount: number
  sentPhysicalCount: number
  template?: string
  printer?: string
  submittedAt?: string
  uncertain?: { first: number; last: number; dataset?: string; records?: number[]; recordsTruncated?: boolean }
}

export interface PrintRecoveryResult {
  jobs: RecoverablePrintJob[]
  unreadableCount: number
}

export type DriverPrintPage =
  | { dataUrl: string; svg?: never; copies?: number }
  | { svg: string; dataUrl?: never; copies?: number }

export interface DriverPrintPayload {
  pages: DriverPrintPage[]
  widthMm: number
  heightMm: number
  printerName?: string
}

/** 打印用 GDI 文本位图：1-bit 墨迹位图（base64），由渲染层着色后贴进打印页。 */
export interface NativeTextRasterResult extends IpcErrorFields {
  ok: boolean
  width?: number
  height?: number
  bytesPerRow?: number
  lines?: number
  bytes?: string
  /** GDI 排版（折行后的行与像素宽度），编辑器用它复刻同一版式。 */
  layout?: NativeTextLayout
  message?: string
}

/** Renderer 与 preload 共享的唯一 IPC 门面契约。 */
export interface TemplateShareCreatePayload {
  title: string
  /** 有效期天数：1 天 / 7 天(1 周) / 30 天(1 个月)。 */
  expiresInDays?: number
  content: string
  previewImage?: string
  widthMm?: number
  heightMm?: number
}

export interface MaxLabelAPI {
  hanxin(request: import('./hanxin').HanxinRequest): Promise<import('./hanxin').HanxinResult>
  printLabel(payload: DriverPrintPayload, jobId?: string, receipt?: PrintBatchReceipt): Promise<PrintTransportResult>
  /** 打印用 GDI 文本光栅化（Windows）；失败时渲染层回退浏览器渲染。 */
  nativeTextRasterize(payload: NativeTextRequest): Promise<NativeTextRasterResult>
  previewOpen(payload: { dataUrl?: string; pages?: string[]; pageCount?: number; widthMm: number; heightMm: number; truncated?: boolean; language?: 'zh-CN' | 'en-US' }): Promise<{ ok: boolean; message?: string; printRequested?: boolean }>
  /** 预览窗口按需取页：主进程发出页面请求，渲染层通过 respondPreviewPage 返回图片。 */
  onPreviewPageRequest(callback: (request: { id: string; index: number }) => void): () => void
  respondPreviewPage(requestId: string, ok: boolean, value: string): void
  printCommand(payload: CommandPayload, jobId?: string, receipt?: PrintBatchReceipt): Promise<PrintTransportResult>
  /** Windows 原生 GDI 打印：直接画到打印机 DC，不经过 Chromium 图片页。 */
  printableArea(name: string, width: number, height: number): Promise<{ x: number; y: number; w: number; h: number } | null>
  printGdiNative(payload: GdiPrintJob, jobId?: string, receipt?: PrintBatchReceipt): Promise<GdiPrintResult>
  stagePrintCommand(jobId: string, batch?: { index: number; final: boolean; payload: CommandPayload }): Promise<void>
  printRecovery(action?: string[] | { jobId: string; discard: boolean }): Promise<PrintRecoveryResult>
  /** 打印机「工具」页：把磁盘上的文件（指令/固件）原样发给打印机。 */
  printCommandFile(payload: { filePath: string; port: CommandPayload['port'] }, jobId?: string): Promise<PrintTransportResult>
  queryPrinter(payload: PrinterQueryPayload): Promise<PrinterQueryResponse>
  openPrinterDriverSettings(payload: { printerName: string; mode?: 'preferences' | 'properties' }): Promise<{ ok: boolean; message?: string }>
  cancelPrint(jobId: string): Promise<{ ok: boolean; canceled?: boolean; message?: string }>
  exportBarcodes(payload: { items: Array<{ name: string; dataUrl: string }>; dir?: string; language?: 'zh-CN' | 'en-US' }): Promise<{ canceled?: boolean; ok?: boolean; dir?: string; count?: number; message?: string } & IpcErrorFields>
  copyBarcodeImage(dataUrl: string): Promise<{ ok: boolean; message?: string }>
  listPorts(): Promise<{ comPorts: string[]; usbPrinterPorts?: string[]; ok: boolean; message?: string }>
  /** `port` = Windows 打印队列的端口名（真机「打印」对话框的「位置」列）；`isDefault` = Windows 默认打印机。 */
  listPrinters(mode?: 'default'): Promise<{ ok: boolean; printers?: Array<{ name: string; displayName: string; status: number; port?: string; isDefault?: boolean; hasQueue?: boolean; internal?: boolean }>; message?: string }>
  /** 确保 USB 端口存在 Windows 打印队列；已有则复用，没有则用 Generic / Text Only 创建。 */
  ensurePrinterQueue(portName: string, queueHint: string): Promise<{ ok: boolean; queueName?: string; created?: boolean; message?: string } & IpcErrorFields>
  /** 本机安装的字体族名（GDI 枚举；字体下拉用）。 */
  listFonts(): Promise<{ ok: boolean; fonts?: string[]; message?: string }>
  cloud: {
    register(serverUrl: string, email: string, password: string): Promise<{ ok: boolean; error?: string; data?: { token: string; email: string } } & IpcErrorFields>
    login(serverUrl: string, email: string, password: string): Promise<{ ok: boolean; error?: string; data?: { token: string; email: string } } & IpcErrorFields>
    logout(serverUrl: string, token: string): Promise<{ ok: boolean; error?: string; data?: { ok: boolean } } & IpcErrorFields>
    save(serverUrl: string, token: string, name: string, json: string, metadata?: CloudTemplateMetadata): Promise<{ ok: boolean; error?: string; data?: { id: string; name: string; metadata?: CloudTemplateMetadata } } & IpcErrorFields>
    list(serverUrl: string, token: string): Promise<{ ok: boolean; error?: string; data?: Array<{ id: string; name: string; updatedAt: string; metadata?: CloudTemplateMetadata }> } & IpcErrorFields>
    load(serverUrl: string, token: string, id: string): Promise<{ ok: boolean; error?: string; data?: { name: string; json: string; metadata?: CloudTemplateMetadata } } & IpcErrorFields>
    delete(serverUrl: string, token: string, id: string): Promise<{ ok: boolean; error?: string; data?: { ok: boolean } } & IpcErrorFields>
    databases(serverUrl: string, token: string): Promise<{ ok: boolean; error?: string; data?: CloudDatabaseSummary[] } & IpcErrorFields>
    databaseTables(serverUrl: string, token: string, databaseId: string): Promise<{ ok: boolean; error?: string; data?: CloudDatabaseTable[] } & IpcErrorFields>
    databaseRows(serverUrl: string, token: string, databaseId: string, table: string, fields: string[]): Promise<{ ok: boolean; error?: string; data?: Array<Record<string, string | number | boolean | null>> } & IpcErrorFields>
  }
  cloudService: { open(serverUrl?: string, language?: 'zh-CN' | 'en-US'): Promise<{ ok: boolean; url?: string; error?: string } & IpcErrorFields> }
  cloudCredentials: {
    load(serverUrl: string): Promise<{ ok: boolean; token?: string; email?: string; error?: string } & IpcErrorFields>
    save(serverUrl: string, token: string, email: string): Promise<{ ok: boolean; error?: string } & IpcErrorFields>
    clear(serverUrl: string): Promise<{ ok: boolean; error?: string } & IpcErrorFields>
  }
  license: {
    status(): Promise<{ ok: boolean; state: LicenseStateDto; error?: string } & IpcErrorFields>
    activate(key: string, serverUrl: string): Promise<{ ok: boolean; error?: string; state?: LicenseStateDto } & IpcErrorFields>
    check(serverUrl: string): Promise<{ ok: boolean; error?: string } & IpcErrorFields>
  }
  /** 会员版本 + 加密狗的授权状态；主进程计算，渲染层只读消费。 */
  entitlement: {
    status(): Promise<{ ok: boolean; state?: EntitlementState; error?: string } & IpcErrorFields>
    onChanged(callback: (state: EntitlementState) => void): () => void
  }
  /** 启动自动检查更新 / 帮助菜单「查找更新版本」共用（帮助 install_upgrade.html）。 */
  update: {
    check(): Promise<UpdateCheckResultDto>
    download(): Promise<UpdateActionResult>
    cancel(): Promise<{ ok: boolean; canceled: boolean }>
    install(): Promise<UpdateActionResult>
    state(): Promise<UpdateStateDto>
    onChanged(callback: (state: UpdateStateDto) => void): () => void
  }
  scale: {
    read(payload: ScaleReadRequest): Promise<ScaleReadResult>
    test(payload: ScaleTestRequest): Promise<ScaleTestResult>
    cancel(requestId: string): Promise<{ ok: boolean; canceled: boolean }>
    /** 枚举本机串口（020）；失败时 `ports` 为空并带 `messageKey` */
    listPorts(): Promise<{ ok: boolean; ports: Array<{ path: string; manufacturer?: string }>; message?: string; messageKey?: string }>
  }
  db: {
    test(conn: Record<string, unknown>, requestId?: string): Promise<{ ok: boolean; error?: string; message?: string } & IpcErrorFields>
    query(conn: Record<string, unknown>, sql: string, requestId?: string, automatic?: boolean): Promise<{ ok: boolean; rows: Array<Record<string, string | null>>; error?: string } & IpcErrorFields>
    cancel(requestId: string): Promise<{ ok: boolean; canceled?: boolean }>
    saveSecret(connection: Record<string, unknown>, password?: string, remove?: boolean): Promise<{ ok: boolean; error?: string } & IpcErrorFields>
  }
  sharedTemplates: {
    list(): Promise<{ ok: boolean; templates: Array<{ id: string; name: string; json: string; updatedAt: string; author: string }>; error?: string }>
    publish(name: string, json: string, author: string): Promise<{ ok: boolean; error?: string; id?: string }>
    load(id: string): Promise<{ ok: boolean; error?: string; data?: { name: string; json: string } }>
    delete(id: string): Promise<{ ok: boolean; error?: string }>
  }
  logPrint(payload: { time: string; title: string; mode: string; count: number; copies: number; physicalCount?: number; status?: 'completed' | 'submitted' | 'partial' | 'failed' | 'canceled' | 'unknown'; sentCount?: number; test: boolean; printer: string; labelHeightMm?: number; dataSnapshot?: string[]; dataSnapshotTruncated?: boolean; mall?: { baseUrl: string; tenantId: number; enabled: boolean } }): Promise<{ ok: boolean; path?: string; message?: string } & IpcErrorFields>
  printSnapshotStatus(context: { baseUrl: string; tenantId: number }): Promise<{ pending: number; failed: number }>
  enqueuePrintSnapshot(payload: PrintSnapshotEnqueuePayload): Promise<{ ok: boolean; queued?: boolean; error?: string } & IpcErrorFields>
  listPrintLogs(): Promise<{ ok: boolean; logs?: Array<Record<string, unknown>>; message?: string }>
  listDirectoryImages(directory: string, versioned?: boolean): Promise<{ ok: boolean; paths: string[]; versions?: string[]; message?: string }>
  readImage(filePath: string): Promise<{ ok: boolean; dataUrl?: string; path?: string; message?: string } & IpcErrorFields>
  /** 「更新数据库」重新读取 CSV/TXT/Excel 数据集的源文件。 */
  readDatasetSource(filePath: string): Promise<{ ok: boolean; base64?: string; fileName?: string; path?: string; message?: string } & IpcErrorFields>
  /** 读取 PDF 原始字节（导入时在渲染层用 pdf.js 渲染选定页）。 */
  readPdfFile(filePath: string): Promise<{ ok: boolean; base64?: string; fileName?: string; path?: string; message?: string } & IpcErrorFields>
  /** 下载原版 LabelShop 模板里的 `labelshop:` 云图片（OSS 直连，失败回退 i.codingv.com）。 */
  fetchCloudImage(reference: string): Promise<{ ok: boolean; dataUrl?: string; fileName?: string; url?: string; message?: string } & IpcErrorFields>
  /** 另存为时把云图片写进用户选择的本地目录。 */
  exportImagesToDirectory(payload: { items: Array<{ fileName: string; dataUrl: string }>; suggestedDir?: string }): Promise<{ ok: boolean; canceled?: boolean; dir?: string; files?: Array<{ fileName: string; path: string }>; message?: string } & IpcErrorFields>
  pickFile(opts?: { filters?: Array<{ name: string; extensions: string[] }> }): Promise<{ ok: boolean; path?: string; message?: string } & IpcErrorFields>
  pickFiles(opts?: { filters?: Array<{ name: string; extensions: string[] }> }): Promise<{
    ok: boolean
    paths?: string[]
    failures?: Array<{ path: string; message: string; messageKey?: string }>
    message?: string
    messageKey?: string
  } & IpcErrorFields>
  /** 数据集「查看文件」：用系统默认程序打开导入时的源文件（CSV/TXT/Excel）。 */
  openDatasetSource(filePath: string): Promise<{ ok: boolean; message?: string } & IpcErrorFields>
  /** Electron 44 不再暴露 `File.path`，导入时通过 webUtils 取真实路径。 */
  getPathForFile(file: File): string
  pickDir(): Promise<{ ok: boolean; path?: string; message?: string } & IpcErrorFields>
  /** 把文本内容另存为本地文件（导入的 .lsdx / 归档 JSON）。 */
  saveTextFile(payload: { name: string; content: string }): Promise<{ ok: boolean; canceled?: boolean; path?: string; message?: string } & IpcErrorFields>
  confirmClose(name: string, language?: 'zh-CN' | 'en-US'): Promise<'save' | 'discard' | 'cancel'>
  onCloseRequested(callback: () => void): () => void
  closeWindow(): Promise<void>
  /** 程序标题栏所需的版本号（帮助 interface_interface.html 元素 1）。 */
  appVersion(): Promise<{ ok: boolean; version: string }>
  /** 更新主窗口标题栏；文案由 `src/shared/appTitle.ts` 的 `composeWindowTitle` 统一生成。 */
  setWindowTitle(title: string): Promise<{ ok: boolean }>
  appConfig: {
    load(): Promise<{ ok: boolean; skipNewWizard?: boolean; message?: string } & IpcErrorFields>
    save(patch: { skipNewWizard?: boolean }): Promise<{ ok: boolean; skipNewWizard?: boolean; message?: string } & IpcErrorFields>
  }
  mall: {
    login(context: MallContext, payload: MallLoginPayload): Promise<{ ok: boolean; member?: MallMember; error?: string } & IpcErrorFields>
    logout(context: MallContext): Promise<{ ok: boolean; error?: string } & IpcErrorFields>
    session(context: MallContext): Promise<{ ok: boolean; member?: MallMember; error?: string } & IpcErrorFields>
    /** 账号已在另一台电脑登录，本机会话已被服务端注销。 */
    onKicked(callback: () => void): () => void
    open(context: MallContext, path?: string): Promise<{ ok: boolean; url?: string; error?: string } & IpcErrorFields>
    plans(context: MallContext): Promise<{ ok: boolean; plans?: MallPlan[]; error?: string } & IpcErrorFields>
    /** 当前账号的企业角色：1=所有者、2=管理员；用于决定续费入口。 */
    enterpriseRole(context: MallContext): Promise<{ ok: boolean; role?: number; isAdmin?: boolean; error?: string } & IpcErrorFields>
    sms: {
      send(context: MallContext, mobile: string, captchaVerification?: string): Promise<{ ok: boolean; error?: string } & IpcErrorFields>
    }
    captcha: {
      enabled(context: MallContext): Promise<{ ok: boolean; enabled?: boolean; error?: string } & IpcErrorFields>
      get(context: MallContext): Promise<{ ok: boolean; captcha?: MallCaptchaChallenge; error?: string } & IpcErrorFields>
      check(context: MallContext, token: string, x: number): Promise<{ ok: boolean; captchaVerification?: string; error?: string } & IpcErrorFields>
    }
    wechat: {
      create(context: MallContext): Promise<{ ok: boolean; scan?: MallWechatScan; error?: string } & IpcErrorFields>
      query(context: MallContext, ticket: string): Promise<{ ok: boolean; state?: MallWechatQueryState; error?: string } & IpcErrorFields>
      complete(context: MallContext, payload: { ticket: string; mobile: string; code: string; company?: string }): Promise<{ ok: boolean; member?: MallMember; pending?: boolean; error?: string } & IpcErrorFields>
      abandon(context: MallContext, ticket: string): Promise<{ ok: boolean } & IpcErrorFields>
    }
    templates: {
      list(context: MallContext, keyword?: string): Promise<{ ok: boolean; items?: MallTemplateMetadata[]; error?: string } & IpcErrorFields>
      load(context: MallContext, id: number): Promise<{ ok: boolean; item?: MallTemplateContent; error?: string } & IpcErrorFields>
      save(context: MallContext, payload: { id?: number; name: string; content: string; widthMm?: number; heightMm?: number; category?: string; keywords?: string }): Promise<{ ok: boolean; id?: number; error?: string } & IpcErrorFields>
      delete(context: MallContext, id: number): Promise<{ ok: boolean; error?: string } & IpcErrorFields>
      createShare(context: MallContext, payload: TemplateShareCreatePayload): Promise<{ ok: boolean; url?: string; token?: string; error?: string } & IpcErrorFields>
    }
    shared: {
      list(context: MallContext, keyword?: string, category?: string): Promise<{ ok: boolean; items?: MallSharedTemplate[]; error?: string } & IpcErrorFields>
      load(context: MallContext, id: number): Promise<{ ok: boolean; item?: MallSharedTemplateContent; error?: string } & IpcErrorFields>
    }
    /** 「选择规格 → 已购买标签」：商城订单里的标签纸规格。 */
    purchasedLabels(context: MallContext): Promise<{ ok: boolean; items?: PurchasedLabelSpec[]; error?: string } & IpcErrorFields>
    /** 「去购买」：按关键字搜索商品并打开详情页（无匹配则打开商城搜索页）。 */
    openProduct(context: MallContext, keyword: string): Promise<{ ok: boolean; url?: string; productId?: number; error?: string } & IpcErrorFields>
  }
  /** 下载商城共享内容里的数据文件（Excel/CSV 等对象存储直链）。 */
  downloadShareFile(url: string): Promise<{ ok: boolean; base64?: string; contentType?: string; error?: string } & IpcErrorFields>
  share: {
    overview(context: MallContext): Promise<{ ok: boolean; overview?: ShareSpaceOverview; error?: string } & IpcErrorFields>
    content: {
      page(context: MallContext, query: ShareContentQuery): Promise<{ ok: boolean; items?: ShareContentItem[]; total?: number; error?: string } & IpcErrorFields>
      get(context: MallContext, id: number): Promise<{ ok: boolean; item?: ShareContentDetail; error?: string } & IpcErrorFields>
      create(context: MallContext, payload: { scope: number; folderId?: number | null; contentType: number; name: string; content: string; widthMm?: number; heightMm?: number; category?: string; keywords?: string }): Promise<{ ok: boolean; id?: number; error?: string } & IpcErrorFields>
      upload(context: MallContext, payload: { scope: number; folderId?: number | null; contentType: number; name: string; widthMm?: number; heightMm?: number; category?: string; keywords?: string }, filePath: string): Promise<{ ok: boolean; id?: number; error?: string } & IpcErrorFields>
      update(context: MallContext, payload: { id: number; scope: number; contentType: number; name: string; content?: string; widthMm?: number; heightMm?: number; category?: string; keywords?: string }): Promise<{ ok: boolean; error?: string } & IpcErrorFields>
      delete(context: MallContext, id: number): Promise<{ ok: boolean; error?: string } & IpcErrorFields>
      mine(context: MallContext, pageNo?: number, pageSize?: number): Promise<{ ok: boolean; items?: ShareContentItem[]; total?: number; error?: string } & IpcErrorFields>
    }
    folders: {
      list(context: MallContext): Promise<{ ok: boolean; items?: ShareFolderItem[]; error?: string } & IpcErrorFields>
      create(context: MallContext, name: string): Promise<{ ok: boolean; id?: number; error?: string } & IpcErrorFields>
      update(context: MallContext, id: number, name: string): Promise<{ ok: boolean; error?: string } & IpcErrorFields>
      delete(context: MallContext, id: number): Promise<{ ok: boolean; error?: string } & IpcErrorFields>
      members(context: MallContext, folderId: number): Promise<{ ok: boolean; members?: ShareFolderMember[]; error?: string } & IpcErrorFields>
      updateMembers(context: MallContext, id: number, members: ShareFolderMemberPermission[]): Promise<{ ok: boolean; error?: string } & IpcErrorFields>
    }
    personalFolders: {
      list(context: MallContext): Promise<{ ok: boolean; items?: ShareFolderItem[]; error?: string } & IpcErrorFields>
      create(context: MallContext, name: string, parentId?: number | null): Promise<{ ok: boolean; id?: number; error?: string } & IpcErrorFields>
      update(context: MallContext, id: number, name: string): Promise<{ ok: boolean; error?: string } & IpcErrorFields>
      move(context: MallContext, id: number, parentId?: number | null): Promise<{ ok: boolean; error?: string } & IpcErrorFields>
      delete(context: MallContext, id: number): Promise<{ ok: boolean; error?: string } & IpcErrorFields>
    }
    platform: {
      page(context: MallContext, query: { keyword?: string; contentType?: number; category?: string; pageNo?: number; pageSize?: number }): Promise<{ ok: boolean; items?: PlatformContentItem[]; total?: number; error?: string } & IpcErrorFields>
      get(context: MallContext, id: number): Promise<{ ok: boolean; item?: PlatformContentDetail; error?: string } & IpcErrorFields>
    }
  }
  exportPrintLogs(language?: 'zh-CN' | 'en-US'): Promise<{ ok: boolean; path?: string; message?: string }>
  clearPrintLogs(): Promise<{ ok: boolean; message?: string }>
  openPrintLog(): Promise<{ ok: boolean; path?: string; message?: string }>
  deletePrintLog(time: string): Promise<{ ok: boolean; message?: string }>
  saveTemplate(json: string, suggestedName: string): Promise<{ canceled: boolean; filePath?: string; message?: string } & IpcErrorFields>
  selectTemplateSavePath(suggestedName: string, language?: 'zh-CN' | 'en-US'): Promise<{ canceled: boolean; filePath?: string; message?: string }>
  openTemplate(language?: 'zh-CN' | 'en-US'): Promise<{ canceled: boolean; filePath?: string; diskVersion?: string; content?: string; message?: string } & IpcErrorFields>
  takeStartupTemplatePath(): Promise<string | null>
  openTemplatePath(filePath: string): Promise<{ ok: boolean; filePath?: string; diskVersion?: string; content?: string; message?: string } & IpcErrorFields>
  saveTemplateTo(filePath: string, json: string, expectedVersion?: string): Promise<{ ok: boolean; filePath?: string; diskVersion?: string; message?: string } & IpcErrorFields>
  listTemplates(): Promise<{ ok: boolean; dir?: string; items?: Array<{ name: string; path: string; mtime: number; size: number; widthMm?: number; heightMm?: number; remark?: string; thumb?: string; customFormat?: boolean; formatKind?: string; objectCount?: number }>; message?: string }>
  saveTemplateToLib(name: string, json: string): Promise<{ ok: boolean; path?: string; message?: string } & IpcErrorFields>
  deleteTemplate(filePath: string): Promise<{ ok: boolean; message?: string } & IpcErrorFields>
}

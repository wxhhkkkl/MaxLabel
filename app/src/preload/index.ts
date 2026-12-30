import { contextBridge, ipcRenderer, webUtils } from 'electron'
import { IPC_CHANNELS, type CommandPayload, type MallLoginPayload, type MaxLabelAPI, type PrinterQueryPayload, type ShareFolderMemberPermission } from '../shared/ipcContract'

let previewPageListener: ((request: { id: string; index: number }) => void) | undefined
ipcRenderer.on(IPC_CHANNELS.previewPageRequest, (_event, raw: unknown) => {
  if (!raw || typeof raw !== 'object') return
  const request = raw as { id?: unknown; index?: unknown }
  if (typeof request.id !== 'string' || !request.id || typeof request.index !== 'number' || !Number.isInteger(request.index) || request.index < 0) return
  previewPageListener?.({ id: request.id, index: request.index })
})

// 主进程可能在页面脚本挂载监听前就推送被顶号通知（例如启动校验时发现）。
// 先缓存一次，等渲染层订阅后再交付，避免启动时的提示丢失。
let mallKickedListener: (() => void) | undefined
let mallKickedPending = false
ipcRenderer.on(IPC_CHANNELS.mallKicked, () => {
  if (mallKickedListener) mallKickedListener()
  else mallKickedPending = true
})

const api: MaxLabelAPI = {
  hanxin: request => ipcRenderer.invoke(IPC_CHANNELS.hanxin, request),
  printLabel: (payload, jobId, receipt) =>
    ipcRenderer.invoke(IPC_CHANNELS.printLabel, payload, jobId, receipt),
  nativeTextRasterize: (payload) => ipcRenderer.invoke(IPC_CHANNELS.nativeTextRasterize, payload),
  previewOpen: (payload: { dataUrl?: string; pages?: string[]; pageCount?: number; widthMm: number; heightMm: number; truncated?: boolean; language?: 'zh-CN' | 'en-US' }) =>
    ipcRenderer.invoke(IPC_CHANNELS.previewOpen, payload),
  onPreviewPageRequest: (callback) => {
    previewPageListener = callback
    return () => { if (previewPageListener === callback) previewPageListener = undefined }
  },
  respondPreviewPage: (requestId, ok, value) => {
    if (typeof requestId === 'string' && requestId && typeof ok === 'boolean' && typeof value === 'string') {
      ipcRenderer.send(IPC_CHANNELS.previewPageResponse, { id: requestId, ok, value })
    }
  },
  printCommand: (payload, jobId, receipt) => ipcRenderer.invoke(IPC_CHANNELS.printCommand, payload, jobId, receipt),
  printableArea: (name, width, height) => ipcRenderer.invoke(IPC_CHANNELS.printableArea, name, width, height),
  printGdiNative: (payload, jobId, receipt) => ipcRenderer.invoke(IPC_CHANNELS.printGdi, payload, jobId, receipt),
  stagePrintCommand: (jobId, batch) => ipcRenderer.invoke(IPC_CHANNELS.printStage, jobId, batch),
  printRecovery: (reviewedIds) => ipcRenderer.invoke(IPC_CHANNELS.printRecovery, reviewedIds),
  queryPrinter: (payload: PrinterQueryPayload) => ipcRenderer.invoke(IPC_CHANNELS.printerQuery, payload),
  openPrinterDriverSettings: (payload: { printerName: string; mode?: 'preferences' | 'properties' }) => ipcRenderer.invoke(IPC_CHANNELS.printerDriverSettings, payload),
  printCommandFile: (payload: { filePath: string; port: CommandPayload['port'] }, jobId?: string) => ipcRenderer.invoke(IPC_CHANNELS.printCommandFile, payload, jobId),
  cancelPrint: (jobId: string) => ipcRenderer.invoke(IPC_CHANNELS.printCancel, jobId),
  exportBarcodes: (payload: { items: Array<{ name: string; dataUrl: string }>; dir?: string; language?: 'zh-CN' | 'en-US' }) =>
    ipcRenderer.invoke(IPC_CHANNELS.exportBarcodes, payload),
  copyBarcodeImage: (dataUrl: string) => ipcRenderer.invoke(IPC_CHANNELS.barcodeCopy, dataUrl),
  listPorts: () => ipcRenderer.invoke(IPC_CHANNELS.portsList),
  listPrinters: (mode) => ipcRenderer.invoke(IPC_CHANNELS.printersList, mode),
  ensurePrinterQueue: (portName: string, queueHint: string) => ipcRenderer.invoke(IPC_CHANNELS.printersEnsureQueue, portName, queueHint),
  listFonts: () => ipcRenderer.invoke(IPC_CHANNELS.fontsList),
  cloud: {
    register: (serverUrl: string, email: string, password: string) => ipcRenderer.invoke(IPC_CHANNELS.cloudRegister, serverUrl, email, password),
    login: (serverUrl: string, email: string, password: string) => ipcRenderer.invoke(IPC_CHANNELS.cloudLogin, serverUrl, email, password),
    logout: (serverUrl: string, token: string) => ipcRenderer.invoke(IPC_CHANNELS.cloudLogout, serverUrl, token),
    save: (serverUrl: string, token: string, name: string, json: string, metadata) => ipcRenderer.invoke(IPC_CHANNELS.cloudSave, serverUrl, token, name, json, metadata),
    list: (serverUrl: string, token: string) => ipcRenderer.invoke(IPC_CHANNELS.cloudList, serverUrl, token),
    load: (serverUrl: string, token: string, id: string) => ipcRenderer.invoke(IPC_CHANNELS.cloudLoad, serverUrl, token, id),
    delete: (serverUrl: string, token: string, id: string) => ipcRenderer.invoke(IPC_CHANNELS.cloudDelete, serverUrl, token, id),
    databases: (serverUrl: string, token: string) => ipcRenderer.invoke(IPC_CHANNELS.cloudDatabases, serverUrl, token),
    databaseTables: (serverUrl: string, token: string, databaseId: string) => ipcRenderer.invoke(IPC_CHANNELS.cloudDatabaseTables, serverUrl, token, databaseId),
    databaseRows: (serverUrl: string, token: string, databaseId: string, table: string, fields: string[]) => ipcRenderer.invoke(IPC_CHANNELS.cloudDatabaseRows, serverUrl, token, databaseId, table, fields)
  },
  cloudService: {
    open: (serverUrl?: string, language?: 'zh-CN' | 'en-US') => ipcRenderer.invoke(IPC_CHANNELS.cloudOpen, serverUrl, language)
  },
  cloudCredentials: {
    load: (serverUrl: string) => ipcRenderer.invoke(IPC_CHANNELS.cloudCredentialLoad, serverUrl),
    save: (serverUrl: string, token: string, email: string) => ipcRenderer.invoke(IPC_CHANNELS.cloudCredentialSave, serverUrl, token, email),
    clear: (serverUrl: string) => ipcRenderer.invoke(IPC_CHANNELS.cloudCredentialClear, serverUrl)
  },
  license: {
    status: () => ipcRenderer.invoke(IPC_CHANNELS.licenseStatus),
    activate: (key: string, serverUrl: string) => ipcRenderer.invoke(IPC_CHANNELS.licenseActivate, key, serverUrl),
    check: (serverUrl: string) => ipcRenderer.invoke(IPC_CHANNELS.licenseCheck, serverUrl)
  },
  entitlement: {
    status: () => ipcRenderer.invoke(IPC_CHANNELS.entitlementStatus),
    onChanged: (callback) => {
      const listener = (_event: unknown, state: Parameters<typeof callback>[0]) => callback(state)
      ipcRenderer.on(IPC_CHANNELS.entitlementChanged, listener)
      return () => ipcRenderer.removeListener(IPC_CHANNELS.entitlementChanged, listener)
    }
  },
  update: {
    check: () => ipcRenderer.invoke(IPC_CHANNELS.updateCheck),
    download: () => ipcRenderer.invoke(IPC_CHANNELS.updateDownload),
    cancel: () => ipcRenderer.invoke(IPC_CHANNELS.updateCancel),
    install: () => ipcRenderer.invoke(IPC_CHANNELS.updateInstall),
    state: () => ipcRenderer.invoke(IPC_CHANNELS.updateState),
    onChanged: (callback) => {
      const listener = (_event: unknown, state: Parameters<typeof callback>[0]) => callback(state)
      ipcRenderer.on(IPC_CHANNELS.updateChanged, listener)
      return () => ipcRenderer.removeListener(IPC_CHANNELS.updateChanged, listener)
    }
  },
  scale: {
    read: (payload) => ipcRenderer.invoke(IPC_CHANNELS.scaleRead, payload),
    test: (payload) => ipcRenderer.invoke(IPC_CHANNELS.scaleTest, payload),
    cancel: (requestId: string) => ipcRenderer.invoke(IPC_CHANNELS.scaleCancel, requestId),
    listPorts: () => ipcRenderer.invoke(IPC_CHANNELS.scaleListPorts)
  },
  db: {
    test: (conn: unknown, requestId?: string) => ipcRenderer.invoke(IPC_CHANNELS.dbTest, conn, requestId),
    query: (conn: unknown, sql: string, requestId?: string, automatic?: boolean) => ipcRenderer.invoke(IPC_CHANNELS.dbQuery, conn, sql, requestId, automatic),
    cancel: (requestId: string) => ipcRenderer.invoke(IPC_CHANNELS.dbCancel, requestId),
    saveSecret: (connection: unknown, password?: string, remove?: boolean) => ipcRenderer.invoke(IPC_CHANNELS.dbSaveSecret, connection, password, remove)
  },
  sharedTemplates: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.sharedTemplatesList),
    publish: (name: string, json: string, author: string) => ipcRenderer.invoke(IPC_CHANNELS.sharedTemplatesPublish, name, json, author),
    load: (id: string) => ipcRenderer.invoke(IPC_CHANNELS.sharedTemplatesLoad, id),
    delete: (id: string) => ipcRenderer.invoke(IPC_CHANNELS.sharedTemplatesDelete, id)
  },
  logPrint: (payload: Parameters<MaxLabelAPI['logPrint']>[0]) =>
    ipcRenderer.invoke(IPC_CHANNELS.logPrint, payload),
  printSnapshotStatus: (context) => ipcRenderer.invoke(IPC_CHANNELS.printSnapshotStatus, context),
  enqueuePrintSnapshot: (payload: Parameters<MaxLabelAPI['enqueuePrintSnapshot']>[0]) =>
    ipcRenderer.invoke(IPC_CHANNELS.printSnapshotEnqueue, payload),
  listPrintLogs: () => ipcRenderer.invoke(IPC_CHANNELS.logList),
  listDirectoryImages: (directory: string, versioned?: boolean) => ipcRenderer.invoke(IPC_CHANNELS.imageListDirectory, directory, versioned),
  readImage: (filePath: string) => ipcRenderer.invoke(IPC_CHANNELS.imageRead, filePath),
  readPdfFile: (filePath: string) => ipcRenderer.invoke(IPC_CHANNELS.pdfRead, filePath),
  readDatasetSource: (filePath: string) => ipcRenderer.invoke(IPC_CHANNELS.datasetReadSource, filePath),
  fetchCloudImage: (reference: string) => ipcRenderer.invoke(IPC_CHANNELS.imageFetchCloud, reference),
  exportImagesToDirectory: (payload: Parameters<MaxLabelAPI['exportImagesToDirectory']>[0]) => ipcRenderer.invoke(IPC_CHANNELS.imageExportToDirectory, payload),
  pickFile: (opts?: { filters?: Array<{ name: string; extensions: string[] }> }) => ipcRenderer.invoke(IPC_CHANNELS.pickFile, opts),
  pickFiles: (opts?: { filters?: Array<{ name: string; extensions: string[] }> }) => ipcRenderer.invoke(IPC_CHANNELS.pickFiles, opts),
  openDatasetSource: (filePath: string) => ipcRenderer.invoke(IPC_CHANNELS.datasetOpenSource, filePath),
  // Electron 44 起 File.path 被移除；导入数据时用这个拿到真实路径（无路径的虚拟文件返回空串）。
  getPathForFile: (file: File) => { try { return webUtils.getPathForFile(file) } catch { return '' } },
  pickDir: () => ipcRenderer.invoke(IPC_CHANNELS.pickDir),
  saveTextFile: (payload: { name: string; content: string }) => ipcRenderer.invoke(IPC_CHANNELS.mallSaveTextFile, payload),
  confirmClose: (name: string, language?: 'zh-CN' | 'en-US') => ipcRenderer.invoke(IPC_CHANNELS.confirmClose, name, language),
  onCloseRequested: (callback: () => void) => {
    const listener = () => callback()
    ipcRenderer.on(IPC_CHANNELS.closeRequested, listener)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.closeRequested, listener)
  },
  closeWindow: () => ipcRenderer.invoke(IPC_CHANNELS.closeWindow),
  appVersion: () => ipcRenderer.invoke(IPC_CHANNELS.appVersion),
  setWindowTitle: (title: string) => ipcRenderer.invoke(IPC_CHANNELS.appWindowTitle, title),
  appConfig: {
    load: () => ipcRenderer.invoke(IPC_CHANNELS.appConfigLoad),
    save: (patch: { skipNewWizard?: boolean }) => ipcRenderer.invoke(IPC_CHANNELS.appConfigSave, patch)
  },
  mall: {
    login: (context: { baseUrl: string; tenantId: number }, payload: MallLoginPayload) =>
      ipcRenderer.invoke(IPC_CHANNELS.mallLogin, context, payload),
    logout: (context: { baseUrl: string; tenantId: number }) => ipcRenderer.invoke(IPC_CHANNELS.mallLogout, context),
    session: (context: { baseUrl: string; tenantId: number }) => ipcRenderer.invoke(IPC_CHANNELS.mallSession, context),
    onKicked: (callback) => {
      mallKickedListener = callback
      if (mallKickedPending) {
        mallKickedPending = false
        queueMicrotask(callback)
      }
      return () => { if (mallKickedListener === callback) mallKickedListener = undefined }
    },
    open: (context: { baseUrl: string; tenantId: number }, path?: string) => ipcRenderer.invoke(IPC_CHANNELS.mallOpen, context, path),
    plans: (context: { baseUrl: string; tenantId: number }) => ipcRenderer.invoke(IPC_CHANNELS.mallPlans, context),
    enterpriseRole: (context: { baseUrl: string; tenantId: number }) => ipcRenderer.invoke(IPC_CHANNELS.mallEnterpriseRole, context),
    sms: {
      send: (context: { baseUrl: string; tenantId: number }, mobile: string, captchaVerification?: string) =>
        ipcRenderer.invoke(IPC_CHANNELS.mallSmsSend, context, mobile, captchaVerification)
    },
    captcha: {
      enabled: (context: { baseUrl: string; tenantId: number }) => ipcRenderer.invoke(IPC_CHANNELS.mallCaptchaEnabled, context),
      get: (context: { baseUrl: string; tenantId: number }) => ipcRenderer.invoke(IPC_CHANNELS.mallCaptchaGet, context),
      check: (context: { baseUrl: string; tenantId: number }, token: string, x: number) =>
        ipcRenderer.invoke(IPC_CHANNELS.mallCaptchaCheck, context, token, x)
    },
    wechat: {
      create: (context: { baseUrl: string; tenantId: number }) => ipcRenderer.invoke(IPC_CHANNELS.mallWechatCreate, context),
      query: (context: { baseUrl: string; tenantId: number }, ticket: string) =>
        ipcRenderer.invoke(IPC_CHANNELS.mallWechatQuery, context, ticket),
      complete: (context: { baseUrl: string; tenantId: number }, payload: { ticket: string; mobile: string; code: string; company?: string }) =>
        ipcRenderer.invoke(IPC_CHANNELS.mallWechatComplete, context, payload),
      abandon: (context: { baseUrl: string; tenantId: number }, ticket: string) =>
        ipcRenderer.invoke(IPC_CHANNELS.mallWechatAbandon, context, ticket)
    },
    templates: {
      list: (context: { baseUrl: string; tenantId: number }, keyword?: string) => ipcRenderer.invoke(IPC_CHANNELS.mallTemplateList, context, keyword),
      load: (context: { baseUrl: string; tenantId: number }, id: number) => ipcRenderer.invoke(IPC_CHANNELS.mallTemplateLoad, context, id),
      save: (context: { baseUrl: string; tenantId: number }, payload: { id?: number; name: string; content: string; widthMm?: number; heightMm?: number; category?: string; keywords?: string }) =>
        ipcRenderer.invoke(IPC_CHANNELS.mallTemplateSave, context, payload),
      delete: (context: { baseUrl: string; tenantId: number }, id: number) => ipcRenderer.invoke(IPC_CHANNELS.mallTemplateDelete, context, id),
      createShare: (context: { baseUrl: string; tenantId: number }, payload: unknown) => ipcRenderer.invoke(IPC_CHANNELS.mallTemplateShare, context, payload)
    },
    shared: {
      list: (context: { baseUrl: string; tenantId: number }, keyword?: string, category?: string) => ipcRenderer.invoke(IPC_CHANNELS.mallSharedList, context, keyword, category),
      load: (context: { baseUrl: string; tenantId: number }, id: number) => ipcRenderer.invoke(IPC_CHANNELS.mallSharedLoad, context, id)
    },
    purchasedLabels: (context: { baseUrl: string; tenantId: number }) => ipcRenderer.invoke(IPC_CHANNELS.mallPurchasedLabels, context),
    openProduct: (context: { baseUrl: string; tenantId: number }, keyword: string) => ipcRenderer.invoke(IPC_CHANNELS.mallOpenProduct, context, keyword)
  },
  downloadShareFile: (url: string) => ipcRenderer.invoke(IPC_CHANNELS.shareFileDownload, url),
  share: {
    overview: (context: { baseUrl: string; tenantId: number }) => ipcRenderer.invoke(IPC_CHANNELS.shareOverview, context),
    content: {
      page: (context: { baseUrl: string; tenantId: number }, query: unknown) => ipcRenderer.invoke(IPC_CHANNELS.shareContentPage, context, query),
      get: (context: { baseUrl: string; tenantId: number }, id: number) => ipcRenderer.invoke(IPC_CHANNELS.shareContentGet, context, id),
      create: (context: { baseUrl: string; tenantId: number }, payload: unknown) => ipcRenderer.invoke(IPC_CHANNELS.shareContentCreate, context, payload),
      upload: (context: { baseUrl: string; tenantId: number }, payload: unknown, filePath: string) => ipcRenderer.invoke(IPC_CHANNELS.shareContentUpload, context, payload, filePath),
      update: (context: { baseUrl: string; tenantId: number }, payload: unknown) => ipcRenderer.invoke(IPC_CHANNELS.shareContentUpdate, context, payload),
      delete: (context: { baseUrl: string; tenantId: number }, id: number) => ipcRenderer.invoke(IPC_CHANNELS.shareContentDelete, context, id),
      mine: (context: { baseUrl: string; tenantId: number }, pageNo?: number, pageSize?: number) => ipcRenderer.invoke(IPC_CHANNELS.shareContentMine, context, pageNo, pageSize)
    },
    folders: {
      list: (context: { baseUrl: string; tenantId: number }) => ipcRenderer.invoke(IPC_CHANNELS.shareFolderList, context),
      create: (context: { baseUrl: string; tenantId: number }, name: string) => ipcRenderer.invoke(IPC_CHANNELS.shareFolderCreate, context, name),
      update: (context: { baseUrl: string; tenantId: number }, id: number, name: string) => ipcRenderer.invoke(IPC_CHANNELS.shareFolderUpdate, context, id, name),
      delete: (context: { baseUrl: string; tenantId: number }, id: number) => ipcRenderer.invoke(IPC_CHANNELS.shareFolderDelete, context, id),
      members: (context: { baseUrl: string; tenantId: number }, folderId: number) => ipcRenderer.invoke(IPC_CHANNELS.shareFolderMembers, context, folderId),
      updateMembers: (context: { baseUrl: string; tenantId: number }, id: number, members: ShareFolderMemberPermission[]) =>
        ipcRenderer.invoke(IPC_CHANNELS.shareFolderUpdateMembers, context, id, members)
    },
    personalFolders: {
      list: (context: { baseUrl: string; tenantId: number }) => ipcRenderer.invoke(IPC_CHANNELS.sharePersonalFolderList, context),
      create: (context: { baseUrl: string; tenantId: number }, name: string, parentId?: number | null) =>
        ipcRenderer.invoke(IPC_CHANNELS.sharePersonalFolderCreate, context, name, parentId),
      update: (context: { baseUrl: string; tenantId: number }, id: number, name: string) =>
        ipcRenderer.invoke(IPC_CHANNELS.sharePersonalFolderUpdate, context, id, name),
      move: (context: { baseUrl: string; tenantId: number }, id: number, parentId?: number | null) =>
        ipcRenderer.invoke(IPC_CHANNELS.sharePersonalFolderMove, context, id, parentId),
      delete: (context: { baseUrl: string; tenantId: number }, id: number) =>
        ipcRenderer.invoke(IPC_CHANNELS.sharePersonalFolderDelete, context, id)
    },
    platform: {
      page: (context: { baseUrl: string; tenantId: number }, query: unknown) => ipcRenderer.invoke(IPC_CHANNELS.sharePlatformPage, context, query),
      get: (context: { baseUrl: string; tenantId: number }, id: number) => ipcRenderer.invoke(IPC_CHANNELS.sharePlatformGet, context, id)
    }
  },
  exportPrintLogs: (language?: 'zh-CN' | 'en-US') => ipcRenderer.invoke(IPC_CHANNELS.logExport, language),
  clearPrintLogs: () => ipcRenderer.invoke(IPC_CHANNELS.logClear),
  openPrintLog: () => ipcRenderer.invoke(IPC_CHANNELS.logOpen),
  deletePrintLog: (time: string) => ipcRenderer.invoke(IPC_CHANNELS.logDelete, time),
  saveTemplate: (json: string, suggestedName: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.templateSave, json, suggestedName),
  openTemplate: (language?: 'zh-CN' | 'en-US') => ipcRenderer.invoke(IPC_CHANNELS.templateOpen, language),
  takeStartupTemplatePath: () => ipcRenderer.invoke(IPC_CHANNELS.templateTakeStartupPath),
  openTemplatePath: (filePath: string) => ipcRenderer.invoke(IPC_CHANNELS.templateOpenPath, filePath),
  selectTemplateSavePath: (suggestedName: string, language?: 'zh-CN' | 'en-US') => ipcRenderer.invoke(IPC_CHANNELS.templateSave, '', suggestedName, true, language),
  saveTemplateTo: (filePath, json, expectedVersion) => ipcRenderer.invoke(IPC_CHANNELS.templateSaveTo, filePath, json, expectedVersion),
  listTemplates: () => ipcRenderer.invoke(IPC_CHANNELS.templateList),
  saveTemplateToLib: (name: string, json: string) => ipcRenderer.invoke(IPC_CHANNELS.templateSaveToLib, name, json),
  deleteTemplate: (filePath: string) => ipcRenderer.invoke(IPC_CHANNELS.templateDelete, filePath)
}

contextBridge.exposeInMainWorld('maxlabel', api)

export type { MaxLabelAPI } from '../shared/ipcContract'

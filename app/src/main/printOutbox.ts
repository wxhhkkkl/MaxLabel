import { app } from 'electron'
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, extname, isAbsolute, join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { gzip } from 'node:zlib'
import type { PrintSnapshotEnqueuePayload } from '../shared/ipcContract'
import type { PrintSnapshotPackage, PrintSnapshotTemplatePayload } from '../shared/print/printSnapshot'
import { readMallCredential, readMallDeviceId } from './mallCredentials'
import { withMallToken } from './mallAuth'
import { uploadMallPrintSnapshot, validateMallContext } from './mallRepository'

const gzipAsync = promisify(gzip)

const OUTBOX_DIR_NAME = 'print-outbox'
const MAX_OUTBOX_ITEMS = 5000
const MAX_ASSET_BYTES = 16 * 1024 * 1024
const RETRY_BASE_MS = 30_000
const RETRY_MAX_MS = 30 * 60_000
const FLUSH_INTERVAL_MS = 15_000

interface OutboxServerMeta {
  recordUid: string
  deviceId: string
  printTime: string
  orgId?: number
  orgName?: string
  snapshotVersion: number
  labelCount: number
  templateSha256: string
  templateSizeBytes: number
  dataSha256: string
  dataSizeBytes: number
  dataUncompressedBytes: number
}

interface OutboxMeta {
  recordUid: string
  memberId: number
  baseUrl: string
  tenantId: number
  record: Omit<PrintSnapshotEnqueuePayload['record'], 'snapshot'>
  server: OutboxServerMeta
  attempts: number
  nextAttemptAt: number
  createdAt: number
}

let outboxRoot = ''
let flushPromise: Promise<void> | null = null
let flushTimer: ReturnType<typeof setInterval> | null = null

function outboxDir(): string {
  if (!outboxRoot) outboxRoot = join(app.getPath('userData'), OUTBOX_DIR_NAME)
  return outboxRoot
}

/** 仅测试：把队列目录切到临时目录。 */
export function setPrintOutboxDirForTests(dir: string | undefined): void {
  outboxRoot = dir ?? ''
}

function localDateTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return new Date().toISOString().slice(0, 19)
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

function sha256(data: Buffer | string): string {
  return createHash('sha256').update(data).digest('hex')
}

function mimeOf(filePath: string): string {
  const ext = extname(filePath).toLowerCase()
  if (ext === '.png') return 'image/png'
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg'
  if (ext === '.gif') return 'image/gif'
  if (ext === '.bmp') return 'image/bmp'
  if (ext === '.webp') return 'image/webp'
  if (ext === '.svg') return 'image/svg+xml'
  return 'application/octet-stream'
}

function resolveLocalImagePath(linkPath: string | undefined, sourcePath: string | undefined, value: string): string | undefined {
  const raw = value.trim()
  if (raw && isAbsolute(raw)) return raw
  const base = (linkPath ?? '').trim()
  if (base && isAbsolute(base)) {
    return raw && !base.toLowerCase().endsWith(extname(base).toLowerCase()) && extname(base) === ''
      ? resolve(base, raw)
      : base
  }
  if (base) {
    const basePath = sourcePath ? resolve(dirname(sourcePath), base) : resolve(base)
    return raw ? resolve(basePath, raw) : basePath
  }
  return sourcePath && raw ? resolve(dirname(sourcePath), raw) : undefined
}

async function readDataUrl(path: string, cache: Map<string, string | undefined>): Promise<string | undefined> {
  if (cache.has(path)) return cache.get(path)
  let value: string | undefined
  try {
    const bytes = await readFile(path)
    if (bytes.length <= MAX_ASSET_BYTES) value = `data:${mimeOf(path)};base64,${bytes.toString('base64')}`
  } catch {
    value = undefined
  }
  cache.set(path, value)
  return value
}

/**
 * 把模板引用的链接/数据源/云图片读成 data URL 一并存入模板快照。
 * 只在主进程离线入队阶段执行，不参与打印发送；读取失败保留对象引用，网页显示占位。
 */
export async function collectSnapshotAssets(
  snapshot: PrintSnapshotPackage,
  sourcePath?: string
): Promise<PrintSnapshotTemplatePayload> {
  const assets: Record<string, string> = { ...(snapshot.template.assets ?? {}) }
  const cache = new Map<string, string | undefined>()
  const images: Array<{ id: string; imgType?: string; src?: string; linkPath?: string }> = []
  const visit = (object: unknown): void => {
    if (!object || typeof object !== 'object') return
    const record = object as { type?: string; children?: unknown[]; id?: string; imgType?: string; src?: string; linkPath?: string }
    if (record.type === 'image' && record.id) images.push({ id: record.id, imgType: record.imgType, src: record.src, linkPath: record.linkPath })
    if (Array.isArray(record.children)) record.children.forEach(visit)
  }
  snapshot.template.renderObjects.forEach(visit)
  for (const image of images) {
    if (image.imgType === 'directory') continue // Per-label paths are recorded below.
    if (image.src && image.src.startsWith('data:image/')) {
      assets[`obj:${image.id}`] = image.src
      continue
    }
    if (image.imgType && image.imgType !== 'embed') {
      const path = resolveLocalImagePath(image.linkPath, sourcePath, '')
      if (path) {
        const dataUrl = await readDataUrl(path, cache)
        if (dataUrl) assets[`obj:${image.id}`] = dataUrl
      }
    }
  }
  for (const page of snapshot.data.pages) {
    for (const label of page.labels) {
      for (const primitive of label.primitives) {
        if (primitive.kind !== 'image' || !primitive.sourceValue) continue
        const image = images.find((item) => item.id === primitive.objectId)
        if (primitive.sourceValue.startsWith('data:image/')) {
          assets[`obj:${primitive.objectId}:${label.labelIndex}`] = primitive.sourceValue
          continue
        }
        const path = resolveLocalImagePath(image?.linkPath, sourcePath, primitive.sourceValue)
        if (!path) continue
        const dataUrl = await readDataUrl(path, cache)
        if (dataUrl) assets[`obj:${primitive.objectId}:${label.labelIndex}`] = dataUrl
      }
    }
  }
  return { ...snapshot.template, ...(Object.keys(assets).length ? { assets } : {}) }
}

async function writeAtomic(path: string, data: Buffer | string): Promise<void> {
  const temp = `${path}.${randomUUID()}.tmp`
  await writeFile(temp, data)
  await rename(temp, path)
}

/** 入队一条打印快照；只接收已登录账号的正式打印。 */
export async function enqueuePrintSnapshot(payload: unknown): Promise<{ ok: boolean; queued?: boolean; error?: string }> {
  const input = payload as PrintSnapshotEnqueuePayload | null
  if (!input || typeof input !== 'object' || !input.record || !input.snapshot) return { ok: false, error: '打印快照参数无效' }
  const mall = input.mall
  if (!mall || mall.enabled !== true) return { ok: true, queued: false }
  let context: { baseUrl: string; tenantId: number }
  try {
    context = validateMallContext({ baseUrl: mall.baseUrl, tenantId: mall.tenantId })
  } catch {
    return { ok: true, queued: false }
  }
  // 仅已登录账号的记录进入云端待传队列（未登录打印只保留本地日志）。
  const credential = await readMallCredential(context.baseUrl).catch(() => null)
  const member = credential?.member
  if (!member || !Number.isSafeInteger(member.userId) || member.userId <= 0) return { ok: true, queued: false }

  const dir = outboxDir()
  await mkdir(dir, { recursive: true })
  const existing = await readdir(dir).catch(() => [])
  if (existing.length >= MAX_OUTBOX_ITEMS) return { ok: false, error: '本地待传打印记录过多，请先保持网络畅通以便上传' }

  const recordUid = randomUUID()
  const template = await collectSnapshotAssets(input.snapshot, input.snapshot.sourcePath)
  const templateText = JSON.stringify(template)
  const dataText = JSON.stringify(input.snapshot.data)
  const [templateGz, dataGz] = await Promise.all([
    gzipAsync(Buffer.from(templateText, 'utf8')),
    gzipAsync(Buffer.from(dataText, 'utf8'))
  ])
  const deviceId = await readMallDeviceId(context.baseUrl)
  const labelCount = input.snapshot.data.pages.reduce((sum, page) => sum + page.labels.length, 0)
  const meta: OutboxMeta = {
    recordUid,
    memberId: member.userId,
    baseUrl: context.baseUrl,
    tenantId: context.tenantId,
    record: input.record,
    server: {
      recordUid,
      deviceId,
      printTime: localDateTime(input.record.time),
      ...(member.orgId && Number.isInteger(member.orgId) ? { orgId: member.orgId } : {}),
      ...(member.orgName ? { orgName: member.orgName } : {}),
      snapshotVersion: input.snapshot.version,
      labelCount,
      templateSha256: sha256(templateGz),
      templateSizeBytes: templateGz.length,
      dataSha256: sha256(dataGz),
      dataSizeBytes: dataGz.length,
      dataUncompressedBytes: Buffer.byteLength(dataText, 'utf8')
    },
    attempts: 0,
    nextAttemptAt: 0,
    createdAt: Date.now()
  }
  const itemDir = join(dir, recordUid)
  const stagingDir = `${itemDir}.tmp-${randomUUID()}`
  await mkdir(stagingDir, { recursive: true })
  try {
    await writeAtomic(join(stagingDir, 'template.json.gz'), templateGz)
    await writeAtomic(join(stagingDir, 'data.json.gz'), dataGz)
    await writeAtomic(join(stagingDir, 'meta.json'), JSON.stringify(meta))
    await rename(stagingDir, itemDir)
  } catch (error) {
    await rm(stagingDir, { recursive: true, force: true }).catch(() => undefined)
    throw error
  }
  void flushPrintOutbox()
  return { ok: true, queued: true }
}

async function uploadMeta(meta: OutboxMeta): Promise<Record<string, unknown>> {
  const server = meta.server
  return {
    recordUid: server.recordUid,
    deviceId: server.deviceId,
    printTime: server.printTime,
    templateTitle: meta.record.title,
    mode: meta.record.mode,
    count: meta.record.count,
    copies: meta.record.copies,
    ...(meta.record.physicalCount === undefined ? {} : { physicalCount: meta.record.physicalCount }),
    ...(meta.record.sentCount === undefined ? {} : { sentCount: meta.record.sentCount }),
    status: meta.record.status,
    printer: meta.record.printer,
    ...(server.orgId === undefined ? {} : { orgId: server.orgId }),
    ...(server.orgName ? { orgName: server.orgName } : {}),
    snapshotVersion: server.snapshotVersion,
    labelCount: server.labelCount,
    templateSha256: server.templateSha256,
    templateSizeBytes: server.templateSizeBytes,
    dataSha256: server.dataSha256,
    dataSizeBytes: server.dataSizeBytes,
    dataUncompressedBytes: server.dataUncompressedBytes
  }
}

async function uploadAndClean(itemDir: string, meta: OutboxMeta): Promise<boolean> {
  try {
    const [templateGz, dataGz] = await Promise.all([
      readFile(join(itemDir, 'template.json.gz')),
      readFile(join(itemDir, 'data.json.gz'))
    ])
    const context = { baseUrl: meta.baseUrl, tenantId: meta.tenantId }
    const fullMeta = await uploadMeta(meta)
    await withMallToken(context, (token) => uploadMallPrintSnapshot(context, token, {
      meta: fullMeta,
      templateGz,
      dataGz
    }))
    await rm(itemDir, { recursive: true, force: true }).catch(() => undefined)
    return true
  } catch {
    return false
  }
}

/** 扫描本地待传队列并上传当前登录账号的记录（同一时间只跑一轮）。 */
export function flushPrintOutbox(): Promise<void> {
  if (flushPromise) return flushPromise
  flushPromise = (async () => {
    const dir = outboxDir()
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.includes('.tmp-')) continue
      const itemDir = join(dir, entry.name)
      const metaPath = join(itemDir, 'meta.json')
      let meta: OutboxMeta
      try {
        meta = JSON.parse(await readFile(metaPath, 'utf8')) as OutboxMeta
      } catch {
        continue
      }
      if (meta.nextAttemptAt && Date.now() < meta.nextAttemptAt) continue
      const credential = await readMallCredential(meta.baseUrl).catch(() => null)
      const currentMember = credential?.member
      if (!currentMember || currentMember.userId !== meta.memberId) continue
      const ok = await uploadAndClean(itemDir, meta)
      if (ok) continue
      meta.attempts = (meta.attempts ?? 0) + 1
      const delay = Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** Math.min(8, meta.attempts - 1))
      meta.nextAttemptAt = Date.now() + delay
      await writeAtomic(metaPath, JSON.stringify(meta)).catch(() => undefined)
    }
  })().catch(() => undefined).finally(() => {
    flushPromise = null
  })
  return flushPromise
}

export function startPrintOutbox(): void {
  if (flushTimer) return
  void flushPrintOutbox()
  flushTimer = setInterval(() => { void flushPrintOutbox() }, FLUSH_INTERVAL_MS)
  flushTimer.unref?.()
}

export function stopPrintOutbox(): void {
  if (flushTimer) clearInterval(flushTimer)
  flushTimer = null
}

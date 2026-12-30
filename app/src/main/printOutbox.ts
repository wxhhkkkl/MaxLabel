import { MALL_TENANT_ID } from '../shared/config'
import { app } from 'electron'
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, extname, isAbsolute, join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { readBoundedFile } from './ipc/validation'
import { Readable } from 'node:stream'
import { createGzip, gzip, gunzip } from 'node:zlib'
import type { PrintSnapshotEnqueuePayload } from '../shared/ipcContract'
import { stripSnapshotInputs } from '../shared/print/printSnapshot'
import type { PrintSnapshotPackage, PrintSnapshotTemplatePayload } from '../shared/print/printSnapshot'
import { readMallCredential, readMallDeviceId } from './mallCredentials'
import { withMallToken } from './mallAuth'
import { uploadMallPrintSnapshot, validateMallContext } from './mallRepository'

const gzipAsync = promisify(gzip)
const gunzipAsync = promisify(gunzip)

const OUTBOX_DIR_NAME = 'print-outbox'
const MAX_OUTBOX_ITEMS = 5000
const MAX_UNIQUE_BYTES = 24 * 1024 * 1024
const MAX_TEMPLATE_BYTES = 64 * 1024 * 1024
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
  sanitized?: boolean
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

type QueueStatus = { pending: number; failed: number }
let queueCounts = new Map<string, QueueStatus>()
function queueKey({ baseUrl, tenantId, memberId }: Pick<OutboxMeta, 'baseUrl' | 'tenantId' | 'memberId'>) {
  return JSON.stringify([baseUrl, tenantId, memberId])
}

export async function printOutboxStatus(input: { baseUrl: string; tenantId: number }): Promise<QueueStatus> {
  const context = validateMallContext(input)
  const credential = await readMallCredential(context.baseUrl)
  const memberId = (credential?.tenantId ?? MALL_TENANT_ID) === context.tenantId ? credential?.member?.userId : undefined
  return (memberId && queueCounts.get(queueKey({ ...context, memberId }))) || { pending: 0, failed: 0 }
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
  queueCounts.clear()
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
    return raw ? resolve(base, raw) : base
  }
  if (base) {
    const basePath = sourcePath ? resolve(dirname(sourcePath), base) : resolve(base)
    return raw ? resolve(basePath, raw) : basePath
  }
  return sourcePath && raw ? resolve(dirname(sourcePath), raw) : undefined
}

// Keep a single copy per asset during capture. Only the wire encoder needs
// to know the legacy per-label key convention.
type CapturedTemplate = PrintSnapshotTemplatePayload & { assetRefs?: Record<string, string> }

/**
 * 把模板引用的链接/数据源/云图片读成 data URL 一并存入模板快照。
 * 只在主进程离线入队阶段执行，不参与打印发送；读取失败保留对象引用，网页显示占位。
 */
export async function collectSnapshotAssets(
  snapshot: PrintSnapshotPackage,
  sourcePath?: string
): Promise<CapturedTemplate> {
  const assets: Record<string, string> = {}
  const refs: Record<string, string> = {}
  const byPath = new Map<string, string>()
  const byContent = new Map<string, string>()
  let bytes = 0
  function add(key: string, url: string) {
    const hash = sha256(url)
    const prior = byContent.get(hash)
    if (prior) {
      if (prior !== key) refs[key] = prior
      return prior
    }
    bytes += Buffer.byteLength(url)
    if (bytes > MAX_UNIQUE_BYTES) throw new Error('打印历史图片总量超过 24 MB')
    byContent.set(hash, key)
    assets[key] = url
    return key
  }
  async function capture(key: string, path: string) {
    const prior = byPath.get(path)
    if (prior) {
      if (prior !== key) refs[key] = prior
      return
    }
    if (path.startsWith('data:image/')) {
      byPath.set(path, add(key, path))
      return
    }
    let buf: Buffer
    try { buf = await readBoundedFile(path, MAX_ASSET_BYTES) }
    catch { return } // Missing link: preserve the original placeholder.
    byPath.set(path, add(key, 'data:' + mimeOf(path) + ';base64,' + buf.toString('base64')))
  }
  for (const [key, url] of Object.entries(snapshot.template.assets ?? {})) add(key, url)
  const images = new Map<string, import('../shared/domain/objects').ImageObj>()
  function visit(objects: PrintSnapshotTemplatePayload['renderObjects']) {
    for (const object of objects) {
      if (object.type === 'group') visit(object.children)
      if (object.type === 'image') images.set(object.id, object)
    }
  }
  visit(snapshot.template.renderObjects)
  for (const image of images.values()) {
    if (image.imgType === 'directory' || image.imgType === 'datasource') continue
    const path = image.src?.startsWith('data:image/') ? image.src :
      image.imgType === 'link' ? resolveLocalImagePath(image.linkPath, sourcePath, '') : undefined
    if (path) await capture('obj:' + image.id, path)
  }
  const uses = new Map<string, Map<string, number[]>>()
  for (const page of snapshot.data.pages) for (const label of page.labels) {
    for (const p of label.primitives) {
      if (p.kind !== 'image' || !p.sourceValue) continue
      const image = images.get(p.objectId)
      if (!image || (image.imgType !== 'datasource' && image.imgType !== 'directory')) continue
      const path = p.sourceValue.startsWith('data:image/') ? p.sourceValue :
        resolveLocalImagePath(image.linkPath, sourcePath, p.sourceValue)
      if (!path) continue
      const paths = uses.get(p.objectId) ?? new Map<string, number[]>()
      const labels = paths.get(path) ?? []
      labels.push(label.labelIndex)
      paths.set(path, labels)
      uses.set(p.objectId, paths)
    }
  }
  for (const [id, paths] of uses) {
    for (const [path, labels] of paths) {
      if (paths.size === 1) await capture('obj:' + id, path)
      else for (const index of labels) await capture('obj:' + id + ':' + index, path)
    }
  }
  return { ...snapshot.template, assets, assetRefs: refs }
}

// Stream legacy v1 keys into gzip. Avoid materialising an expanded JSON
// string and a second full-size Buffer when a directory cycles many times.
async function compressTemplate({ assetRefs, assets, ...template }: CapturedTemplate) {
  function* chunks() {
    const head = JSON.stringify(template)
    let bytes = Buffer.byteLength(head) + 16
    if (bytes > MAX_TEMPLATE_BYTES) throw new Error('打印历史模板超过 64 MB')
    yield head.slice(0, -1) + ',"assets":{'
    let first = true
    for (const key of [...Object.keys(assets ?? {}), ...Object.keys(assetRefs ?? {})]) {
      const url = assets![assetRefs?.[key] ?? key]
      const part = (first ? '' : ',') + JSON.stringify(key) + ':' + JSON.stringify(url)
      first = false
      bytes += Buffer.byteLength(part)
      if (bytes > MAX_TEMPLATE_BYTES) throw new Error('打印历史模板超过 64 MB')
      yield part
    }
    yield '}}'
  }
  const source = Readable.from(chunks(), { objectMode: false })
  const gzip = createGzip()
  source.on('error', error => gzip.destroy(error))
  const blocks: Buffer[] = []
  for await (const block of source.pipe(gzip)) blocks.push(block)
  return Buffer.concat(blocks)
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

  if (input.memberId !== member.userId || (credential?.tenantId ?? MALL_TENANT_ID) !== context.tenantId) {
    return { ok: false, error: '登录账号或租户已变化，未保存云端打印记录' }
  }
  const dir = outboxDir()
  await mkdir(dir, { recursive: true })
  const existing = await readdir(dir).catch(() => [])
  if (existing.length >= MAX_OUTBOX_ITEMS) return { ok: false, error: '本地待传打印记录过多，请先保持网络畅通以便上传' }

  const recordUid = randomUUID()
  stripSnapshotInputs(input.snapshot.template, input.snapshot.data)
  const template = await collectSnapshotAssets(input.snapshot, input.snapshot.sourcePath)
  const dataText = JSON.stringify(input.snapshot.data)
  const [templateGz, dataGz] = await Promise.all([
    compressTemplate(template),
    gzipAsync(Buffer.from(dataText, 'utf8'))
  ])
  const deviceId = await readMallDeviceId(context.baseUrl)
  const labelCount = input.snapshot.data.pages.reduce((sum, page) => sum + page.labels.length, 0)
  const meta: OutboxMeta = {
    sanitized: true,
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
    let [templateGz, dataGz] = await Promise.all([
      readFile(join(itemDir, 'template.json.gz')),
      readFile(join(itemDir, 'data.json.gz'))
    ])
    const context = { baseUrl: meta.baseUrl, tenantId: meta.tenantId }
    // Older versions stored complete database rows and raw keyboard inputs.
    // Sanitize in memory without altering the durable receipt on a failed retry.
    if (!meta.sanitized) {
      const decode = async (bytes: Buffer) => JSON.parse((await gunzipAsync(bytes, { maxOutputLength: MAX_TEMPLATE_BYTES })).toString('utf8'))
      const template = await decode(templateGz)
      const data = await decode(dataGz)
      stripSnapshotInputs(template, data)
      if (template.assets) {
        const ids = new Set(template.renderObjects.map((o: { id: string }) => 'obj:' + o.id))
        for (const key of Object.keys(template.assets)) {
          if (!ids.has(key) && !ids.has(key.replace(/:\d+$/, ''))) delete template.assets[key]
        }
      }
      templateGz = await compressTemplate(template)
      const json = JSON.stringify(data)
      dataGz = await gzipAsync(json)
      meta = { ...meta, server: { ...meta.server, templateSha256: sha256(templateGz), templateSizeBytes: templateGz.length,
        dataSha256: sha256(dataGz), dataSizeBytes: dataGz.length, dataUncompressedBytes: Buffer.byteLength(json) } }
    }
    const fullMeta = await uploadMeta(meta)
    await withMallToken(context, (token) => uploadMallPrintSnapshot(context, token, {
      meta: fullMeta,
      templateGz,
      dataGz
    }), meta.memberId)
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
    const counts = new Map<string, QueueStatus>()
    const due: Array<{ itemDir: string; metaPath: string; meta: OutboxMeta; count: QueueStatus }> = []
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
      const key = queueKey(meta)
      const count = counts.get(key) ?? { pending: 0, failed: 0 }
      counts.set(key, count)
      count.pending++
      if (meta.attempts) count.failed++
      if (!meta.nextAttemptAt || Date.now() >= meta.nextAttemptAt) due.push({ itemDir, metaPath, meta, count })
    }
    queueCounts = counts
    for (const { itemDir, metaPath, meta, count } of due) {
      const credential = await readMallCredential(meta.baseUrl).catch(() => null)
      const currentMember = credential?.member
      if (!currentMember || currentMember.userId !== meta.memberId || (credential?.tenantId ?? MALL_TENANT_ID) !== meta.tenantId) continue
      const ok = await uploadAndClean(itemDir, meta)
      if (ok) {
        count.pending--
        if (meta.attempts) count.failed--
        continue
      }
      if (!meta.attempts) count.failed++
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

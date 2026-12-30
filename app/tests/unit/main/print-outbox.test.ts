import { beforeEach, describe, expect, it, vi } from 'vitest'
import { gunzipSync, gzipSync } from 'node:zlib'
import { mkdtempSync, readdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

vi.mock('electron', async () => {
  const { createElectronMock } = await import('../../helpers/electronMock')
  return createElectronMock()
})
vi.mock('@main/mallCredentials', () => ({
  readMallCredential: vi.fn(),
  readMallDeviceId: vi.fn()
}))
vi.mock('@main/mallAuth', () => ({
  withMallToken: vi.fn()
}))
vi.mock('@main/mallRepository', () => ({
  validateMallContext: vi.fn((context: { baseUrl: string; tenantId: number }) => ({
    baseUrl: context.baseUrl,
    tenantId: context.tenantId
  })),
  uploadMallPrintSnapshot: vi.fn()
}))

import { readMallCredential, readMallDeviceId } from '@main/mallCredentials'
import { withMallToken } from '@main/mallAuth'
import { uploadMallPrintSnapshot } from '@main/mallRepository'
import {
  printOutboxStatus,
  collectSnapshotAssets,
  enqueuePrintSnapshot,
  flushPrintOutbox,
  setPrintOutboxDirForTests
} from '@main/printOutbox'
import { createPrintSnapshotPackage, snapshotTemplateDoc } from '@shared/print/printSnapshot'
import type { LabelDoc, LabelObject } from '@shared/domain'

const credential = vi.mocked(readMallCredential)
const deviceId = vi.mocked(readMallDeviceId)
const withToken = vi.mocked(withMallToken)
const upload = vi.mocked(uploadMallPrintSnapshot)

const DOC = {
  version: 3,
  name: '打印模板',
  widthMm: 60,
  heightMm: 40,
  objects: [
    { id: 'text', type: 'text', x: 2, y: 2, w: 30, h: 6, rotation: 0, fontFamily: 'Arial', fontSize: 4, source: { kind: 'constant', value: '模板' } } as unknown as LabelObject
  ]
} as unknown as LabelDoc

function snapshot() {
  return createPrintSnapshotPackage({
    doc: DOC,
    renderObjects: DOC.objects,
    pages: [{
      pageIndex: 0,
      widthMm: 60,
      heightMm: 40,
      labels: [{
        labelIndex: 1,
        cell: { x: 0, y: 0, widthMm: 60, heightMm: 40 },
        primitives: [{ objectId: 'text', kind: 'text', value: '实际值' }],
        context: { recordIndex: 0 }
      }]
    }],
    sourcePath: 'C:/templates/demo.msdx'
  })
}

function payload(mall = { baseUrl: 'https://mall.test', tenantId: 162, enabled: true }) {
  return {
    record: {
      time: '2026-12-25T10:00:00.000Z',
      title: '打印模板',
      mode: 'driver',
      count: 1,
      copies: 1,
      physicalCount: 1,
      status: 'submitted',
      sentCount: 1,
      printer: 'Zebra',
      labelHeightMm: 40
    },
    memberId: 7,
    snapshot: snapshot(),
    mall
  }
}

let dir = ''
beforeEach(() => {
  vi.clearAllMocks()
  dir = mkdtempSync(join(tmpdir(), 'maxlabel-outbox-'))
  setPrintOutboxDirForTests(dir)
  credential.mockResolvedValue({
    tokens: { accessToken: 'a', refreshToken: 'r', expiresTime: Date.now() + 1000 },
    member: { userId: 7, mobileMasked: '138****0000', orgId: 88, orgName: '测试企业', subscriptionActive: true },
    deviceId: 'device',
    savedAt: 0
  })
  deviceId.mockResolvedValue('2b7e0000-0000-4000-8000-000000000001')
  withToken.mockImplementation((_context, run) => run('token-1'))
})

function resetRetryDelay(): void {
  for (const name of readdirSync(dir)) {
    if (name.includes('.tmp-')) continue
    const metaPath = join(dir, name, 'meta.json')
    if (!existsSync(metaPath)) continue
    const meta = JSON.parse(readFileSync(metaPath, 'utf8')) as Record<string, unknown>
    meta.nextAttemptAt = 0
    writeFileSync(metaPath, JSON.stringify(meta))
  }
}

describe('print outbox', () => {
  it('persists failed upload locally and removes the item after a later successful retry', async () => {
    upload.mockRejectedValueOnce(new Error('offline'))
    const queued = await enqueuePrintSnapshot(payload())
    expect(queued).toEqual({ ok: true, queued: true })
    await flushPrintOutbox()
    const items = readdirSync(dir).filter((name) => !name.includes('.tmp-'))
    expect(items).toHaveLength(1)
    expect(await printOutboxStatus(payload().mall)).toEqual({ pending: 1, failed: 1 })
    resetRetryDelay()

    upload.mockResolvedValue(99)
    await flushPrintOutbox()
    expect(await printOutboxStatus(payload().mall)).toEqual({ pending: 0, failed: 0 })
    expect(upload).toHaveBeenCalledTimes(2)
    const [context, token, args] = upload.mock.calls[1]
    expect(context).toEqual({ baseUrl: 'https://mall.test', tenantId: 162 })
    expect(token).toBe('token-1')
    expect(args.meta).toMatchObject({
      templateTitle: '打印模板',
      mode: 'driver',
      status: 'submitted',
      printer: 'Zebra',
      orgId: 88,
      orgName: '测试企业',
      snapshotVersion: 1,
      labelCount: 1
    })
    const template = JSON.parse(gunzipSync(args.templateGz).toString('utf8')) as { version: number; doc: LabelDoc }
    const data = JSON.parse(gunzipSync(args.dataGz).toString('utf8')) as { pages: Array<{ labels: Array<{ primitives: Array<{ value?: string }> }> }> }
    expect(template.version).toBe(1)
    expect(data.pages[0].labels[0].primitives[0].value).toBe('实际值')
    expect(readdirSync(dir).filter((name) => !name.includes('.tmp-'))).toHaveLength(0)
  })

  it('rejects enqueue if the member changed during printing', async () => {
    expect(await enqueuePrintSnapshot({ ...payload(), memberId: 8 })).toMatchObject({ ok: false })
    expect(readdirSync(dir)).toHaveLength(0)
  })

  it('strips raw inputs from an older offline record before retrying it', async () => {
    upload.mockRejectedValueOnce(new Error('offline'))
    await enqueuePrintSnapshot(payload())
    await flushPrintOutbox()
    const item = join(dir, readdirSync(dir)[0])
    const path = join(item, 'meta.json')
    const meta = JSON.parse(readFileSync(path, 'utf8'))
    delete meta.sanitized
    meta.nextAttemptAt = 0
    writeFileSync(path, JSON.stringify(meta))
    const legacy = snapshot().data
    legacy.pages[0].labels[0].context = { recordRow: ['PRIVATE_ROW'], keyboardValues: { name: 'PRIVATE_KEY' } }
    writeFileSync(join(item, 'data.json.gz'), gzipSync(JSON.stringify(legacy)))
    upload.mockResolvedValue(1)
    await flushPrintOutbox()
    const args = upload.mock.calls[1][2]
    const data = gunzipSync(args.dataGz).toString()
    expect(data).not.toContain('PRIVATE_')
    expect(data).toContain('实际值')
    expect(args.meta.dataUncompressedBytes).toBe(Buffer.byteLength(data))
    expect(existsSync(item)).toBe(false)
  })

  it('only uploads records bound to the currently logged-in member', async () => {
    upload.mockRejectedValueOnce(new Error('offline'))
    await enqueuePrintSnapshot(payload())
    await flushPrintOutbox()
    const item = readdirSync(dir).find((name) => !name.includes('.tmp-'))!
    // backoff prevents immediate retry; rewrite meta.nextAttemptAt = 0 for the account-switch check
    const metaPath = join(dir, item, 'meta.json')
    const meta = JSON.parse(readFileSync(metaPath, 'utf8')) as Record<string, unknown>
    meta.nextAttemptAt = 0
    writeFileSync(metaPath, JSON.stringify(meta))

    credential.mockResolvedValue({
      tokens: { accessToken: 'a', refreshToken: 'r', expiresTime: Date.now() + 1000 },
      member: { userId: 8, mobileMasked: '139****0000', subscriptionActive: true },
      deviceId: 'device',
      savedAt: 0
    })
    upload.mockResolvedValue(1)
    const before = upload.mock.calls.length
    await flushPrintOutbox()
    expect(upload.mock.calls.length).toBe(before)
    expect(existsSync(join(dir, item))).toBe(true)
  })

  it('does not enqueue for logged-out or disabled mall context', async () => {
    credential.mockResolvedValue(null)
    expect(await enqueuePrintSnapshot(payload())).toEqual({ ok: true, queued: false })
    expect(readdirSync(dir)).toHaveLength(0)
    expect(await enqueuePrintSnapshot(payload({ baseUrl: 'https://mall.test', tenantId: 162, enabled: false }))).toEqual({ ok: true, queued: false })
  })

  it('captures a repeated directory image only once', async () => {
    const path = join(dir, 'image.png')
    writeFileSync(path, Buffer.alloc(1024 * 96))
    const s = snapshot()
    s.template.renderObjects = [{ id: 'p', type: 'image', src: '', x: 0, y: 0, w: 10, h: 10,
      rotation: 0, imgType: 'directory', linkPath: dir }]
    s.data.pages[0].labels = Array.from({ length: 100 }, (_, i) => ({ ...s.data.pages[0].labels[0],
      labelIndex: i + 1, primitives: [{ kind: 'image', objectId: 'p', sourceValue: path }] }))
    const data = await collectSnapshotAssets(s)
    expect(data.assets?.['obj:p']).toBeTruthy()
    expect(JSON.stringify(data.assets).length).toBeLessThan(140000)
  })

  it('preserves v1 label keys and order for alternating images on upload', async () => {
    const job = payload()
    const paths = ['a.png', 'b.png'].map(file => join(dir, file))
    paths.forEach((file, i) => writeFileSync(file, Buffer.from([i])))
    job.snapshot.template.renderObjects = [{ id: 'p', type: 'image', src: '', x: 0, y: 0, w: 10, h: 10,
      rotation: 0, imgType: 'directory', linkPath: dir }]
    const page = job.snapshot.data.pages[0]
    page.labels = [0, 1, 0].map((index, i) => ({ ...page.labels[0], labelIndex: i + 1,
      primitives: [{ kind: 'image', objectId: 'p', sourceValue: paths[index] }] }))
    upload.mockResolvedValue(99)
    await enqueuePrintSnapshot(job)
    await flushPrintOutbox()
    const template = JSON.parse(gunzipSync(upload.mock.calls[0][2].templateGz).toString('utf8'))
    expect(template.assets).toEqual({ 'obj:p:1': 'data:image/png;base64,AA==',
      'obj:p:2': 'data:image/png;base64,AQ==', 'obj:p:3': 'data:image/png;base64,AA==' })
    expect(template.assetRefs).toBeUndefined()
  })

  it('collects linked image assets into the template snapshot', async () => {
    const imageFile = join(dir, 'logo.png')
    const bytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3])
    writeFileSync(imageFile, bytes)
    const withImage = createPrintSnapshotPackage({
      doc: { ...DOC, objects: [{ id: 'img', type: 'image', x: 0, y: 0, w: 10, h: 10, rotation: 0, src: '', imgType: 'link', linkPath: 'logo.png' } as unknown as LabelObject] } as unknown as LabelDoc,
      renderObjects: [{ id: 'img', type: 'image', x: 0, y: 0, w: 10, h: 10, rotation: 0, src: '', imgType: 'link', linkPath: 'logo.png' } as unknown as LabelObject],
      pages: [{
        pageIndex: 0, widthMm: 60, heightMm: 40,
        labels: [{ labelIndex: 1, cell: { x: 0, y: 0, widthMm: 60, heightMm: 40 }, primitives: [{ objectId: 'img', kind: 'image' }] }]
      }]
    })
    const enriched = await collectSnapshotAssets(withImage, join(dir, 'template.msdx'))
    expect(enriched.assets?.['obj:img']).toBe(`data:image/png;base64,${bytes.toString('base64')}`)
    expect(snapshotTemplateDoc(DOC).name).toBe('打印模板')
  })
})

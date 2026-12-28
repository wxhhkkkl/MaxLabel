import { randomBytes } from 'node:crypto'
import { afterEach, expect, it, vi } from 'vitest'
import { backupKey, restoreKey, encryptHanxin, decryptHanxin } from '../../../src/main/hanxinCrypto'
import { encryptedLength } from '@shared/hanxin'
import { encryptedScene, previewCiphertexts, takeCiphertexts } from '@/features/printing/hanxin'
import { resolvePrintScene } from '@shared/print/scene'
import { sampleDoc, dataCtx } from '../../helpers/factories'
import { toBwipOptions } from '@/editor/barcode'

const key = randomBytes(32)
const id = '0123456789abcdef'
const sample = '生产线A-0003 零件📦'
afterEach(() => vi.unstubAllGlobals())

it('round trips UTF-8 and authenticates the payload and key ID', () => {
  const payload = encryptHanxin(id, key, sample)
  expect(payload.length).toBe(encryptedLength(sample))
  expect(decryptHanxin(payload, () => key)).toBe(sample)
  expect(encryptHanxin(id, key, sample)).not.toBe(payload)
  expect(() => decryptHanxin(payload.replace(id, '1123456789abcdef'), () => key)).toThrow()
  expect(() => decryptHanxin(payload.slice(0, -2), () => key)).toThrow()
  expect(() => decryptHanxin(payload, () => randomBytes(32))).toThrow()
})

it('restores password protected key backups and rejects incorrect passwords', async () => {
  const file = await backupKey({ id, name: '生产' }, key, 'example-password')
  expect(file).not.toContain(key.toString('base64'))
  expect(await restoreKey(file, 'example-password')).toEqual({ id, name: '生产', key: key.toString('base64') })
  await expect(restoreKey(file, 'incorrect-password')).rejects.toThrow()
})

function scene(text: string, version = 'auto', eclevel = '1') {
  return resolvePrintScene(sampleDoc({ objects: [{
    type: 'barcode', id: 'hx', x: 1, y: 1, w: 15, h: 15, rotation: 0, showText: false,
    symbology: 'hanxin', source: { kind: 'constant', value: text },
    barcodeOptions: { hanxinKeyId: id, hanxinVersion: version, eclevel }
  }] }), dataCtx())
}

it('reuses preview ciphertext once, invalidates changed data and refuses missing keys or undersized symbols', async () => {
  const hanxin = vi.fn(async ({ text }: { text: string }) => ({ text: encryptHanxin(id, key, text) }))
  vi.stubGlobal('window', { maxlabel: { hanxin } })
  const preview = await encryptedScene(scene(sample), previewCiphertexts('a'))
  const printCache = takeCiphertexts('a')
  const printed = await encryptedScene(scene(sample), printCache)
  expect(printed.primitives).toEqual(preview.primitives)
  expect(hanxin).toHaveBeenCalledTimes(1)
  const first = printed.primitives[0]
  if (first.kind !== 'barcode') throw new Error()
  expect(decryptHanxin(first.value, () => key)).toBe(sample)
  expect(first.object.barcodeOptions?.hanxinKeyId).toBeUndefined()
  await encryptedScene(scene('changed'), printCache)
  await encryptedScene(scene(sample), takeCiphertexts('a'))
  expect(hanxin).toHaveBeenCalledTimes(3)
  await expect(encryptedScene(scene(sample, 'v1'))).rejects.toThrow('容量')
  vi.stubGlobal('window', { maxlabel: { hanxin: async () => ({ error: '缺少密钥' }) } })
  await expect(encryptedScene(scene(sample))).rejects.toThrow('缺少密钥')
})

it('encodes all four Han Xin error correction levels', async () => {
  vi.stubGlobal('window', { maxlabel: { hanxin: async () => ({ text: encryptHanxin(id, key, sample) }) } })
  for (const level of ['1', '2', '3', '4']) {
    expect(toBwipOptions('hanxin', sample, { barcodeOptions: { eclevel: level } }).eclevel).toBe('L' + level)
    await encryptedScene(scene(sample, 'auto', level))
  }
})

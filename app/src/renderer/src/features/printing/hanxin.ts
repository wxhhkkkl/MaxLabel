import type { BarcodeObj } from '../../types'
import type { ResolvedPrintScene, ResolvedPrintJob } from '../../../../shared/print/scene'
import { encryptedLength } from '../../../../shared/hanxin'
import { loadBwip, toBwipOptions } from '../../editor/barcode'

// Limit preflight retention for large jobs. Preview entries are inserted
// first and never evicted by later print-only labels.
class CipherCache extends Map<string, string> {
  private units = 0
  override set(token: string, value: string) {
    if (this.units < 8 * 1024 * 1024) {
      this.units += token.length + value.length
      super.set(token, value)
    }
    return this
  }
}
type Cache = Map<string, string>
let preview: { tab: string; cache: Cache } | undefined

// Retain at most the most recent preview. A print consumes it once. Match the
// resolved value as well as physical position, so a changed record cannot reuse it.
export function previewCiphertexts(tab: string) {
  const cache: Cache = new CipherCache()
  preview = { tab, cache }
  return cache
}
export function takeCiphertexts(tab: string) {
  if (preview?.tab !== tab) return new CipherCache()
  const { cache } = preview
  preview = undefined
  return cache
}

export async function hanxinValue(obj: BarcodeObj, value: string, cache?: Cache, index = 1) {
  const id = obj.barcodeOptions?.hanxinKeyId
  if (obj.symbology !== 'hanxin' || !id) return value
  if (!value || encryptedLength(value) > 4350) throw new Error('汉信码数据为空或加密后超出容量')
  const token = JSON.stringify([id, obj.id, index, value])
  const cached = cache?.get(token)
  if (cached) return cached
  const result = await window.maxlabel.hanxin({ action: 'encrypt', id, text: value })
  if (!result.text || !result.text.startsWith('ML1.' + id + '.')) throw new Error(result.error || '汉信码加密失败')
  cache?.set(token, result.text)
  return result.text
}

export async function encryptedScene(scene: ResolvedPrintScene, cache?: Cache): Promise<ResolvedPrintScene> {
  if (!scene.primitives.some(p => p.kind === 'barcode' && p.object.symbology === 'hanxin' && p.object.barcodeOptions?.hanxinKeyId)) return scene
  const primitives = await Promise.all(scene.primitives.map(async p => {
    if (p.kind !== 'barcode' || p.object.symbology !== 'hanxin' || !p.object.barcodeOptions?.hanxinKeyId) return p
    const value = await hanxinValue(p.object, p.value, cache, p.labelIndex)
    const barcodeOptions = { ...p.object.barcodeOptions, hanxinKeyId: undefined }
    const bwip = await loadBwip()
    try {
      bwip.raw({ ...toBwipOptions('hanxin', value, { barcodeOptions, bwipjs: bwip }), bcid: 'hanxin', text: value })
    } catch {
      throw new Error('第 ' + p.labelIndex + ' 张标签加密后超出汉信码容量，请选择自动版本或缩短内容')
    }
    // Downstream native, SVG and raster paths must receive the same payload,
    // without another opportunity to resolve the source or encrypt twice.
    return { ...p, value, bitmap: undefined, object: { ...p.object, barcodeOptions,
      source: { kind: 'constant' as const, value }, subSources: undefined, format: undefined,
      substr: undefined, lengthLimit: undefined, charTemplate: undefined } }
  }))
  return { ...scene, primitives }
}

export async function encryptedJob(job: ResolvedPrintJob, cache?: Cache): Promise<ResolvedPrintJob> {
  const pages = []
  for (const page of job.pages) pages.push({ ...page, scene: await encryptedScene(page.scene, cache) })
  return { ...job, pages }
}

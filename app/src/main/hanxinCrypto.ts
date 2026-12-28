import { createCipheriv, createDecipheriv, randomBytes, scrypt } from 'node:crypto'
import { HANXIN_ID, type HanxinKey } from '../shared/hanxin'

function seal(key: Buffer, data: Buffer, header: string) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  cipher.setAAD(Buffer.from(header))
  return Buffer.concat([iv, cipher.update(data), cipher.final(), cipher.getAuthTag()]).toString('base64url')
}

function open(key: Buffer, body: string, header: string) {
  const raw = Buffer.from(body, 'base64url')
  if (raw.length < 28 || raw.toString('base64url') !== body) throw new Error('密文格式错误')
  const cipher = createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12), { authTagLength: 16 })
  cipher.setAAD(Buffer.from(header))
  cipher.setAuthTag(raw.subarray(-16))
  return Buffer.concat([cipher.update(raw.subarray(12, -16)), cipher.final()])
}

export function encryptHanxin(id: string, key: Buffer, text: string) {
  if (!HANXIN_ID.test(id) || typeof text !== 'string' || !text.length || Buffer.byteLength(text) > 4350) {
    throw new Error('汉信码数据为空或超出加密容量')
  }
  const header = 'ML1.' + id + '.'
  return header + seal(key, Buffer.from(text), header)
}

export function decryptHanxin(value: string, lookup: (id: string) => Buffer) {
  const match = typeof value === 'string' && value.length <= 8192 && /^ML1\.([a-f0-9]{16})\.([A-Za-z0-9_-]+)$/.exec(value.trim())
  if (!match) throw new Error('请扫描或粘贴 MaxLabel 加密汉信码')
  const key = lookup(match[1])
  try { return open(key, match[2], 'ML1.' + match[1] + '.').toString('utf8') }
  catch { throw new Error('解密失败，请检查密钥或扫码内容是否完整') }
}

function derive(password: string, salt: Buffer) {
  if (typeof password !== 'string' || password.length < 12 || password.length > 256) throw new Error('备份密码须为 12 至 256 个字符')
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, 32, { N: 131072, r: 8, p: 1, maxmem: 192 * 1024 * 1024 },
      (err, result) => err ? reject(err) : resolve(result))
  })
}

export async function backupKey(meta: HanxinKey, key: Buffer, password: string) {
  const salt = randomBytes(16)
  const wrap = await derive(password, salt)
  const data = JSON.stringify({ id: meta.id, name: meta.name, key: key.toString('base64') })
  return 'MLK1.' + salt.toString('base64url') + '.' + seal(wrap, Buffer.from(data), 'MLK1')
}

export async function restoreKey(file: string, password: string) {
  const match = /^MLK1\.([A-Za-z0-9_-]{22})\.([A-Za-z0-9_-]+)$/.exec(file.trim())
  if (!match) throw new Error('不是有效的 MaxLabel 密钥备份')
  const wrap = await derive(password, Buffer.from(match[1], 'base64url'))
  try {
    const data = JSON.parse(open(wrap, match[2], 'MLK1').toString())
    if (!HANXIN_ID.test(data.id) || typeof data.name !== 'string' || !data.name.trim() || data.name.length > 48 ||
        typeof data.key !== 'string' || Buffer.from(data.key, 'base64').length !== 32) throw new Error()
    return { id: String(data.id), name: data.name as string, key: data.key as string }
  } catch { throw new Error('备份密码错误或文件损坏') }
}

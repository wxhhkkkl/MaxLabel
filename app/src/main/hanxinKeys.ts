import { dialog } from 'electron'
import { randomBytes } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import { readBoundedFile } from './ipc/validation'
import { readSecureJson, updateSecureJson, encryptSecureText, decryptSecureText } from './secureJsonStore'
import { backupKey, restoreKey, encryptHanxin, decryptHanxin } from './hanxinCrypto'
import type { HanxinKey, HanxinRequest, HanxinResult } from '../shared/hanxin'

type Store = { keys: Array<HanxinKey & { protectedKey: string }> }
const file = 'hanxin-keys.json'
const corrupt = '汉信码密钥库异常，请从备份恢复'
const filters = [{ name: 'MaxLabel 加密密钥备份', extensions: ['mlkey'] }]

async function save(id: string, name: string, key: string) {
  if (!name || name.length > 48) throw new Error('请输入 1 至 48 个字符的密钥名称')
  const protectedKey = encryptSecureText(key)
  await updateSecureJson<Store>(file, { keys: [] }, corrupt, store => {
    if (store.keys.some(k => k.id === id)) throw new Error('此密钥已存在')
    store.keys.push({ id, name, protectedKey })
  })
}

export async function hanxinRequest(req: HanxinRequest): Promise<HanxinResult> {
  try {
    const load = () => readSecureJson<Store>(file, { keys: [] }, corrupt)
    const { keys } = await load()
    const find = (id: string) => {
      const key = keys.find(k => k.id === id)
      if (!key) throw new Error('找不到汉信码密钥，请在密钥管理中导入对应备份')
      return key
    }
    const secret = (id: string) => Buffer.from(decryptSecureText(find(id).protectedKey), 'base64')
    switch (req.action) {
      case 'encrypt': return { text: encryptHanxin(req.id, secret(req.id), req.text) }
      case 'decrypt': return { text: decryptHanxin(req.text, secret) }
      case 'create':
        await save(randomBytes(8).toString('hex'), req.name.trim(), randomBytes(32).toString('base64'))
        break
      case 'export': {
        const key = find(req.id)
        const result = await dialog.showSaveDialog({ title: '导出密钥备份 · ' + key.name, defaultPath: key.id + '.mlkey', filters })
        if (result.canceled || !result.filePath) return { cancelled: true }
        const backup = await backupKey(key, secret(key.id), req.password)
        await writeFile(result.filePath, backup, { mode: 0o600 })
        break
      }
      case 'import': {
        const result = await dialog.showOpenDialog({ title: '导入密钥备份', filters, properties: ['openFile'] })
        if (result.canceled || !result.filePaths[0]) return { cancelled: true }
        const data = await restoreKey((await readBoundedFile(result.filePaths[0], 4096)).toString(), req.password)
        await save(data.id, data.name, data.key)
        break
      }
      case 'list': break
      default: throw new Error('不支持的密钥操作')
    }
    return { keys: (await load()).keys.map(({ id, name }) => ({ id, name })) }
  } catch (error) {
    return { error: error instanceof Error ? error.message : '密钥操作失败' }
  }
}

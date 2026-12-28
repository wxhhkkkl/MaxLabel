import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Virbox 加密狗运行时的定位与落地（防破解加固）。
 *
 * 打包构建把 Virbox DLL 与原生桥接 DLL 放进 app.asar（受 asar 完整性 fuse 保护），
 * 启动时按内容哈希校验并落到 userData/virbox-runtime，防止安装目录里的 DLL 被替换。
 * 开发环境直接使用 native/virbox。
 */

export const VIRBOX_RUNTIME_FILES = [
  'MaxLabelDongle.dll',
  'slm_runtime.dll',
  'ssc_service.dll',
  'libeay32.dll',
  'libx509.dll'
] as const

export interface VirboxRuntimeOptions {
  packaged: boolean
  appPath: string
  userDataPath: string
}

export interface VirboxRuntime {
  dir: string
}

let configured: VirboxRuntimeOptions | null = null
let cached: VirboxRuntime | null = null

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex')
}

function writeAtomic(target: string, bytes: Uint8Array): void {
  const temp = `${target}.${process.pid}.tmp`
  writeFileSync(temp, bytes)
  renameSync(temp, target)
}

/** 确保运行时目录里的文件与打包源内容一致；返回可直接加载的目录。 */
export function ensureVirboxRuntime(options: VirboxRuntimeOptions): VirboxRuntime {
  const sourceDir = join(options.appPath, 'native', 'virbox')
  if (!options.packaged) {
    return { dir: sourceDir }
  }
  const targetDir = join(options.userDataPath, 'virbox-runtime')
  mkdirSync(targetDir, { recursive: true })
  const pathValue = process.env.PATH ?? ''
  if (!pathValue.split(';').includes(targetDir)) {
    process.env.PATH = `${targetDir};${pathValue}`
  }
  for (const file of VIRBOX_RUNTIME_FILES) {
    const sourcePath = join(sourceDir, file)
    let bytes: Buffer
    try {
      bytes = readFileSync(sourcePath)
    } catch {
      throw new Error(`缺少 Virbox 运行时文件：${sourcePath}`)
    }
    const targetPath = join(targetDir, file)
    if (existsSync(targetPath)) {
      try {
        if (sha256(readFileSync(targetPath)) === sha256(bytes)) continue
      } catch {
        // 目标文件损坏时直接重写。
      }
    }
    writeAtomic(targetPath, bytes)
  }
  return { dir: targetDir }
}

export function configureVirboxRuntime(options: VirboxRuntimeOptions): void {
  configured = options
  cached = null
}

export function getVirboxRuntime(): VirboxRuntime | null {
  if (cached) return cached
  if (!configured) return null
  cached = ensureVirboxRuntime(configured)
  return cached
}

export function resetVirboxRuntimeForTests(): void {
  configured = null
  cached = null
}

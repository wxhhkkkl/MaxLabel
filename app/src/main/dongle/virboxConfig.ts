import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Virbox 精锐5 读锁配置（026）。
 *
 * 凭据来自部署配置/环境变量，不写死在源码：
 * - 开发：env `MAXLABEL_VIRBOX_DLL_DIR` / `MAXLABEL_VIRBOX_API_PASSWORD` / `MAXLABEL_VIRBOX_LICENSE_ID`
 * - 发布：`resources/virbox/config.json`（构建时生成，包含 dllDir/apiPassword/licenseId）
 */
export interface VirboxConfig {
  dllDir: string
  apiPassword: string
  licenseId: number
}

export interface VirboxConfigOptions {
  env?: NodeJS.ProcessEnv
  packaged?: boolean
  resourcesPath?: string
  platform?: NodeJS.Platform
}

const DEFAULT_DEV_DLL_DIR = 'D:/virboxsdk/senseshield/sdk/API/C/dll/x64'
const DEFAULT_LICENSE_ID = 20261208

function normalizePassword(raw: string | undefined): string {
  return typeof raw === 'string' ? raw.trim() : ''
}

function parsePasswordBytes(password: string): string {
  return password
}

function readConfigFile(path: string): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf-8')) as unknown
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null
  } catch {
    return null
  }
}

function parseLicenseId(value: unknown): number {
  const num = typeof value === 'number' ? value : Number(String(value ?? '').trim())
  return Number.isFinite(num) && num > 0 ? Math.trunc(num) : DEFAULT_LICENSE_ID
}

export function resolveVirboxConfig(options: VirboxConfigOptions = {}): VirboxConfig | null {
  const env = options.env ?? process.env
  const packaged = options.packaged ?? false
  const platform = options.platform ?? process.platform
  if (platform !== 'win32') return null

  let fileConfig: Record<string, unknown> | null = null
  if (packaged && options.resourcesPath) {
    fileConfig = readConfigFile(join(options.resourcesPath, 'virbox', 'config.json'))
  } else {
    fileConfig = readConfigFile(join(process.cwd(), 'native', 'virbox', 'config.json'))
  }

  const fallbackDir = packaged && options.resourcesPath
    ? join(options.resourcesPath, 'virbox')
    : DEFAULT_DEV_DLL_DIR
  const dllDir = String(
    env.MAXLABEL_VIRBOX_DLL_DIR || fileConfig?.dllDir || fallbackDir
  ).trim()
  const apiPassword = normalizePassword(
    env.MAXLABEL_VIRBOX_API_PASSWORD || String(fileConfig?.apiPassword ?? '')
  )
  const licenseId = parseLicenseId(env.MAXLABEL_VIRBOX_LICENSE_ID ?? fileConfig?.licenseId)
  if (!dllDir || !apiPassword) return null
  return { dllDir, apiPassword: parsePasswordBytes(apiPassword), licenseId }
}

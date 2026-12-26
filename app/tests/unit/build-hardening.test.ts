import { readFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const appRoot = resolve(__dirname, '../..')
const packageJson = JSON.parse(readFileSync(resolve(appRoot, 'package.json'), 'utf8')) as {
  build?: {
    electronFuses?: Record<string, boolean>
    files?: string[]
    beforePack?: string
    win?: { extraResources?: Array<{ from?: string; to?: string } | string> }
  }
}

describe('packaging hardening', () => {
  it('enables Electron fuses that lock down the runtime and app.asar', () => {
    expect(packageJson.build?.electronFuses).toMatchObject({
      runAsNode: false,
      enableNodeOptionsEnvironmentVariable: false,
      enableNodeCliInspectArguments: false,
      enableEmbeddedAsarIntegrityValidation: true,
      onlyLoadAppFromAsar: true,
      enableCookieEncryption: true
    })
  })

  it('ships Virbox runtime DLLs inside app.asar instead of mutable extraResources', () => {
    expect(packageJson.build?.files ?? []).toContain('native/virbox/*.dll')
    const extra = packageJson.build?.win?.extraResources ?? []
    expect(JSON.stringify(extra)).not.toContain('native/virbox')
  })

  it('runs prepare-virbox and print core build before packing', () => {
    expect(packageJson.build?.beforePack).toBe('./scripts/before-pack.cjs')
    const hook = resolve(appRoot, 'scripts/before-pack.cjs')
    expect(existsSync(hook)).toBe(true)
    const source = readFileSync(hook, 'utf8')
    expect(source).toContain('prepare-virbox.cjs')
    expect(source).toContain('build-print-core.cjs')
  })
})

import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  VIRBOX_RUNTIME_FILES,
  ensureVirboxRuntime,
  resetVirboxRuntimeForTests
} from '@main/dongle/virboxRuntime'

const tempDirs: string[] = []

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

function writeRuntimeSources(appPath: string, contents: Record<string, string>): void {
  const dir = join(appPath, 'native', 'virbox')
  mkdirSync(dir, { recursive: true })
  for (const file of VIRBOX_RUNTIME_FILES) {
    writeFileSync(join(dir, file), contents[file] ?? `bytes-${file}`)
  }
}

afterEach(() => {
  resetVirboxRuntimeForTests()
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('virbox runtime preparation', () => {
  it('uses native/virbox directly in development builds', () => {
    const appPath = tempDir('maxlabel-app-')
    writeRuntimeSources(appPath, {})
    const runtime = ensureVirboxRuntime({ packaged: false, appPath, userDataPath: join(appPath, 'user') })
    expect(runtime.dir).toBe(join(appPath, 'native', 'virbox'))
  })

  it('extracts every runtime DLL from packaged app sources into userData', () => {
    const appPath = tempDir('maxlabel-app-')
    const userDataPath = tempDir('maxlabel-user-')
    writeRuntimeSources(appPath, { 'MaxLabelDongle.dll': 'bridge-bytes' })
    const runtime = ensureVirboxRuntime({ packaged: true, appPath, userDataPath })
    expect(runtime.dir).toBe(join(userDataPath, 'virbox-runtime'))
    for (const file of VIRBOX_RUNTIME_FILES) {
      const expected = file === 'MaxLabelDongle.dll' ? 'bridge-bytes' : `bytes-${file}`
      expect(readFileSync(join(runtime.dir, file), 'utf8')).toBe(expected)
    }
  })

  it('rewrites a tampered runtime file from the packaged source', () => {
    const appPath = tempDir('maxlabel-app-')
    const userDataPath = tempDir('maxlabel-user-')
    writeRuntimeSources(appPath, {})
    const runtime = ensureVirboxRuntime({ packaged: true, appPath, userDataPath })
    const target = join(runtime.dir, 'slm_runtime.dll')
    writeFileSync(target, 'tampered')
    ensureVirboxRuntime({ packaged: true, appPath, userDataPath })
    expect(readFileSync(target, 'utf8')).toBe('bytes-slm_runtime.dll')
  })

  it('fails when a required runtime DLL is missing from the packaged app', () => {
    const appPath = tempDir('maxlabel-app-')
    const userDataPath = tempDir('maxlabel-user-')
    const dir = join(appPath, 'native', 'virbox')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'MaxLabelDongle.dll'), 'bridge-bytes')
    expect(() => ensureVirboxRuntime({ packaged: true, appPath, userDataPath }))
      .toThrow(/slm_runtime\.dll/)
  })
})

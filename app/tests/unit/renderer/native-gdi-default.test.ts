import { afterEach, describe, expect, it } from 'vitest'
import { installMemoryStorage } from '../../helpers/storage'
import { OPTIONS_STORAGE_KEY } from '@/features/shell/optionsStorage'
import { nativeGdiPrintEnabled } from '@/print/nativeText'

const originalWindow = (globalThis as { window?: unknown }).window
let restoreStorage: (() => void) | null = null

function installWindow(): void {
  ;(globalThis as { window?: unknown }).window = {
    maxlabel: { printGdiNative: () => Promise.resolve({ ok: true }) },
    localStorage
  }
}

afterEach(() => {
  restoreStorage?.()
  restoreStorage = null
  if (originalWindow === undefined) delete (globalThis as { window?: unknown }).window
  else (globalThis as { window?: unknown }).window = originalWindow
})

describe('native GDI print default', () => {
  it('is enabled for new installs without saved options', () => {
    restoreStorage = installMemoryStorage().restore
    installWindow()
    expect(nativeGdiPrintEnabled()).toBe(true)
  })

  it('is enabled for saved options without the field', () => {
    restoreStorage = installMemoryStorage({ [OPTIONS_STORAGE_KEY]: JSON.stringify({ language: 'zh-CN' }) }).restore
    installWindow()
    expect(nativeGdiPrintEnabled()).toBe(true)
  })

  it('keeps an explicitly saved false', () => {
    restoreStorage = installMemoryStorage({ [OPTIONS_STORAGE_KEY]: JSON.stringify({ nativeGdiPrint: false }) }).restore
    installWindow()
    expect(nativeGdiPrintEnabled()).toBe(false)
  })
})

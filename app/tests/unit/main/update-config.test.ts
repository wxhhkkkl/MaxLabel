import { describe, expect, it } from 'vitest'
import { DEFAULT_UPDATE_FEED, isTrustedUpdateUrl, resolveUpdateFeedUrl } from '@main/update/updateConfig'

describe('update feed config', () => {
  it('trusts the mall API and the img artifact host over HTTPS only', () => {
    expect(isTrustedUpdateUrl('https://new.yuwangchenfa.com/app-api/software/feed/162/windows/x86/')).toBe(true)
    expect(isTrustedUpdateUrl('https://img.yuwangchenfa.com/software/windows-x86/1.2.9/20261126/MaxLabel-Win7-Setup-1.2.9.exe')).toBe(true)
    expect(isTrustedUpdateUrl('http://img.yuwangchenfa.com/software/windows-x86/1.2.9/a.exe')).toBe(false)
    expect(isTrustedUpdateUrl('https://img.yuwangchenfa.com.evil.example/a.exe')).toBe(false)
    expect(isTrustedUpdateUrl('https://new.yuwangchenfa.com.evil.example/a.exe')).toBe(false)
    expect(isTrustedUpdateUrl('https://user:pass@img.yuwangchenfa.com/a.exe')).toBe(false)
    expect(isTrustedUpdateUrl('https://evil.example/a.exe')).toBe(false)
  })

  it('uses the fixed trusted feed for packaged builds and ignores runtime overrides', () => {
    expect(resolveUpdateFeedUrl({ packaged: true })).toBe(DEFAULT_UPDATE_FEED)
    expect(resolveUpdateFeedUrl({ packaged: true, override: 'http://127.0.0.1:8787/updates/' })).toBe(DEFAULT_UPDATE_FEED)
  })

  it('allows a local test feed only in non-packaged builds', () => {
    expect(resolveUpdateFeedUrl({ packaged: false, override: 'http://127.0.0.1:8787/updates/' }))
      .toBe('http://127.0.0.1:8787/updates/')
  })

  it('falls back to the fixed feed for invalid overrides', () => {
    expect(resolveUpdateFeedUrl({ packaged: false, override: 'javascript:alert(1)' })).toBe(DEFAULT_UPDATE_FEED)
    expect(resolveUpdateFeedUrl({ packaged: false, override: 'not a url' })).toBe(DEFAULT_UPDATE_FEED)
  })
})

import { describe, expect, it } from 'vitest'
import {
  parseBplaBatchCount,
  parseBplaStatusA,
  parseBplaStatusF,
  parseBplaStatusG,
  parseBplaStatusH
} from '@shared/print/bplaStatus'

describe('BPLA SOH A status', () => {
  it('parses the eight Y/N characters', () => {
    const result = parseBplaStatusA('NNNNNNNN\r')
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.status).toMatchObject({
      interpreterBusy: false,
      paperOut: false,
      ribbonOut: false,
      reservedD: false,
      testSamplePrinted: false,
      printerBusy: false,
      paused: false,
      labelMissing: false
    })
  })

  it('maps each position to the documented field', () => {
    const result = parseBplaStatusA('YYNYYNYN\r')
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.status).toMatchObject({
      interpreterBusy: true,
      paperOut: true,
      ribbonOut: false,
      reservedD: true,
      printerBusy: true,
      paused: false,
      labelMissing: true
    })
  })

  it('rejects short and non-Y/N responses', () => {
    expect(parseBplaStatusA('YYY')).toMatchObject({ ok: false, reason: 'short' })
    expect(parseBplaStatusA('YYXYYNNN\r')).toMatchObject({ ok: false, reason: 'invalid' })
  })
})

describe('BPLA SOH G extended status', () => {
  it('parses the extended sixteen characters', () => {
    const result = parseBplaStatusG('NNYNNNNNNNNNNNNN\r')
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.status).toMatchObject({ ribbonOut: true, commError: false, headUp: false })
  })

  it('maps communication, init, overheat, head, cutter and lost-label fields', () => {
    const result = parseBplaStatusG('NNNNNNNN' + 'YNYNYYYN' + '\r')
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.status).toMatchObject({
      commError: true,
      initFlag: false,
      headOverheat: true,
      headUp: true,
      cutterTimeout: true,
      lostLabel: true
    })
  })

  it('parses the final head-damage character', () => {
    const result = parseBplaStatusG('NNNNNNNN' + 'NNNNNNNY' + '\r')
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.status).toMatchObject({ headDamaged: true })
  })

  it('rejects responses shorter than 16 characters', () => {
    expect(parseBplaStatusG('NNNNNNNN')).toMatchObject({ ok: false, reason: 'short' })
  })
})

describe('BPLA byte status', () => {
  it('parses SOH F bits and ignores leading noise', () => {
    const result = parseBplaStatusF('echo:\x40\r')
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.status).toMatchObject({ paperOut: true, interpreterBusy: false, paused: false })
  })

  it('parses SOH H two-byte status', () => {
    const result = parseBplaStatusH('\x00\x08\r')
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.status).toMatchObject({ headUp: true, paperOut: false, commError: false })
  })

  it('parses the high-bit fields of SOH H', () => {
    const result = parseBplaStatusH('\x80\x90\r')
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.status).toMatchObject({
      interpreterBusy: true,
      commError: true,
      headOverheat: false,
      headUp: false
    })
  })

  it('parses the head-damage bit of SOH H', () => {
    const result = parseBplaStatusH('\x00\x01\r')
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.status).toMatchObject({ headDamaged: true })
  })

  it('rejects SOH H responses without two status bytes', () => {
    expect(parseBplaStatusH('\r')).toMatchObject({ ok: false, reason: 'short' })
  })
})

describe('BPLA batch count', () => {
  it('parses four digits and CR', () => {
    expect(parseBplaBatchCount('0050\r')).toBe(50)
    expect(parseBplaBatchCount('0000\r')).toBe(0)
  })

  it('returns undefined for malformed responses', () => {
    expect(parseBplaBatchCount('---\r')).toBeUndefined()
    expect(parseBplaBatchCount('')).toBeUndefined()
  })
})

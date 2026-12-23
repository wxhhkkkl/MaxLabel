import { describe, expect, it } from 'vitest'
import {
  createVirboxRawReader,
  createVirboxVendorReader,
  evaluateVirboxQuery,
  formatExpiresAt,
  mapVirboxError,
  parseEnumDeviceJson,
  parseLicenseInfoJson,
  parseLockInfoJson
} from '@main/dongle/vendorDongleReader'
import { createVendorReader, maskIdentifier } from '@main/dongle/dongleReader'

describe('virbox error mapping', () => {
  it('maps expiry and lock/service errors to the expected invalid reasons', () => {
    expect(mapVirboxError(0x22000012, true)).toBe('expired')
    expect(mapVirboxError(0x51004005, true)).toBe('expired')
    expect(mapVirboxError(0x0500001f, false)).toBe('absent')
    expect(mapVirboxError(0x13000020, true)).toBe('unwritten')
    expect(mapVirboxError(0x13000020, false)).toBe('absent')
    expect(mapVirboxError(0x02000003, true)).toBe('unreadable')
    expect(mapVirboxError(0x13000038, true)).toBe('unreadable')
    expect(mapVirboxError(0x2200005f, true)).toBe('rejected')
  })
})

describe('virbox info parsing', () => {
  it('parses lock shell number and normalizes it', () => {
    expect(parseLockInfoJson(JSON.stringify({ shell_num: ' a7f900000001 ' }))).toEqual({ shellNumber: 'A7F900000001' })
    expect(parseLockInfoJson('not json')).toEqual({})
    expect(parseLockInfoJson(null)).toEqual({})
  })

  it('parses license expiry and ignores malformed payloads', () => {
    const parsed = parseLicenseInfoJson(JSON.stringify({ license_id: 20261208, end_time: 1829028988, enable: true }))
    expect(parsed.licenseId).toBe(20261208)
    expect(parsed.endTime).toBe(1829028988)
    expect(parsed.enable).toBe(true)
    expect(parsed.lockTime).toBeUndefined()
    expect(parseLicenseInfoJson('{broken')).toEqual({})
  })

  it('parses enum device shell numbers', () => {
    expect(parseEnumDeviceJson(JSON.stringify([{ shell_num: 'A7F900000001' }, { shell_num: '' }])))
      .toEqual({ shellNumbers: ['A7F900000001'] })
    expect(parseEnumDeviceJson('broken')).toEqual({ shellNumbers: [] })
  })

  it('formats epoch seconds into a MySQL-compatible local datetime string', () => {
    const date = new Date(2027, 11, 17, 23, 59, 59)
    const epoch = Math.floor(date.getTime() / 1000)
    expect(formatExpiresAt(epoch)).toBe('2027-12-17 23:59:59')
    expect(formatExpiresAt(undefined)).toBeUndefined()
  })
})

describe('virbox native query evaluation', () => {
  const endTime = Math.floor(new Date(2027, 11, 19, 0, 0, 0).getTime() / 1000)

  it('treats a successful login with valid lock, license and module as valid', () => {
    expect(evaluateVirboxQuery({
      initRet: 0,
      loginRet: 0,
      lockInfo: JSON.stringify({ shell_num: ' a7f900000001 ' }),
      licenseInfo: JSON.stringify({ license_id: 20261208, end_time: endTime, enable: true }),
      moduleRet: 0
    })).toEqual({
      present: true,
      valid: true,
      lockNo: 'A7F900000001',
      expiresAt: '2027-12-19 00:00:00'
    })
  })

  it('rejects a lock when the module check fails or the license is disabled/locked', () => {
    expect(evaluateVirboxQuery({
      initRet: 0,
      loginRet: 0,
      lockInfo: JSON.stringify({ shell_num: 'A7F900000001' }),
      licenseInfo: JSON.stringify({ enable: true }),
      moduleRet: 0x2200000e
    })).toMatchObject({ present: true, valid: false, reason: 'rejected', lockNo: 'A7F900000001' })

    expect(evaluateVirboxQuery({
      initRet: 0,
      loginRet: 0,
      lockInfo: JSON.stringify({ shell_num: 'A7F900000001' }),
      licenseInfo: JSON.stringify({ enable: false }),
      moduleRet: 0
    })).toMatchObject({ present: true, valid: false })

    expect(evaluateVirboxQuery({
      initRet: 0,
      loginRet: 0,
      lockInfo: JSON.stringify({ shell_num: 'A7F900000001' }),
      licenseInfo: JSON.stringify({ enable: true, lock_time: 1 }),
      moduleRet: 0
    })).toMatchObject({ present: true, valid: false })
  })

  it('maps init failures to the vendor error reason', () => {
    expect(evaluateVirboxQuery({ initRet: 0x51004005 })).toEqual({
      present: false,
      valid: false,
      reason: 'expired'
    })
    expect(evaluateVirboxQuery({ initRet: 0x02000003 })).toEqual({
      present: false,
      valid: false,
      reason: 'unreadable'
    })
  })

  it('uses device enumeration when login fails to distinguish unwritten and absent locks', () => {
    expect(evaluateVirboxQuery({
      initRet: 0,
      loginRet: 0x13000020,
      enumRet: 0,
      enumInfo: JSON.stringify([{ shell_num: 'A7F900000001' }])
    })).toEqual({
      present: true,
      valid: false,
      reason: 'unwritten',
      lockNo: 'A7F900000001'
    })
    expect(evaluateVirboxQuery({
      initRet: 0,
      loginRet: 0x05000005,
      enumRet: 0,
      enumInfo: '[]'
    })).toEqual({ present: false, valid: false, reason: 'absent' })
  })

  it('never reports valid when the native bridge failed to load', () => {
    expect(evaluateVirboxQuery({ loadError: true })).toEqual({ present: false, valid: false, reason: 'unsupported' })
    expect(evaluateVirboxQuery(null)).toEqual({ present: false, valid: false, reason: 'unsupported' })
  })
})

describe('virbox raw native reader', () => {
  it('returns unsupported on non-Windows platforms without querying the native bridge', async () => {
    let queried = false
    const read = createVirboxRawReader({
      platform: 'darwin',
      query: () => { queried = true; return null }
    })
    await expect(read()).resolves.toEqual({ present: false, valid: false, reason: 'unsupported' })
    expect(queried).toBe(false)
  })

  it('returns unsupported when the native bridge throws or is unavailable', async () => {
    const read = createVirboxRawReader({
      platform: 'win32',
      query: () => { throw new Error('bridge missing') }
    })
    await expect(read()).resolves.toEqual({ present: false, valid: false, reason: 'unsupported' })
  })

  it('evaluates the native query result', async () => {
    const read = createVirboxRawReader({
      platform: 'win32',
      query: async () => {
        await Promise.resolve()
        return {
          initRet: 0,
          loginRet: 0,
          lockInfo: JSON.stringify({ shell_num: 'A7F900000001' }),
          licenseInfo: JSON.stringify({ enable: true }),
          moduleRet: 0
        }
      }
    })
    await expect(read()).resolves.toMatchObject({ present: true, valid: true, lockNo: 'A7F900000001' })
  })
})

describe('virbox vendor reader', () => {
  it('returns raw present/valid/lockNo/expiresAt via vendor JSON', async () => {
    const read = createVirboxVendorReader(() => ({
      present: true,
      valid: true,
      lockNo: 'A7F900000001',
      expiresAt: '2027-12-17 23:59:59'
    }))
    const raw = await read()
    expect(raw).toBeTruthy()
    expect(JSON.parse(raw!)).toMatchObject({
      present: true,
      valid: true,
      identifier: 'A7F900000001',
      expiresAt: '2027-12-17 23:59:59'
    })
    const reader = createVendorReader(read)
    const result = await reader.read()
    expect(result).toMatchObject({ present: true, valid: true, identifierMasked: maskIdentifier('A7F900000001') })
    expect(JSON.stringify(result)).not.toContain('A7F900000001')
  })

  it('never reports valid when the vendor read fails', async () => {
    const reader = createVendorReader(createVirboxVendorReader(() => ({
      present: true,
      valid: false,
      reason: 'expired',
      lockNo: 'A7F900000001'
    })))
    await expect(reader.read()).resolves.toMatchObject({ present: true, valid: false, reason: 'expired' })
  })
})

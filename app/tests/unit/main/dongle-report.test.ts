import { describe, expect, it, vi } from 'vitest'
import {
  buildDongleReportPayload,
  createDongleReportController,
  parseDongleReportResponse
} from '@main/dongle/dongleReport'
import { maskIdentifier } from '@main/dongle/dongleReader'
import type { DongleState } from '../../../src/shared/domain/entitlement'

const rawValid = {
  present: true,
  valid: true,
  lockNo: 'A7F900000001',
  expiresAt: '2027-12-17 00:00:00'
}

function dongleState(overrides: Partial<DongleState> = {}): DongleState {
  return {
    present: true,
    valid: true,
    identifierMasked: maskIdentifier('A7F900000001'),
    expiresAt: '2027-12-17 00:00:00',
    checkedAt: '2026-12-17T00:00:00.000Z',
    ...overrides
  }
}

describe('dongle report payload', () => {
  it('builds the minimal payload and skips when no lock is present', () => {
    const now = new Date(2026, 11, 17, 10, 0, 0)
    const payload = buildDongleReportPayload(rawValid, '1.4.7', now)
    expect(payload).toMatchObject({
      lockNo: 'A7F900000001',
      licenseValid: true,
      licenseExpireTime: new Date('2027-12-17T00:00:00').getTime(),
      appVersion: '1.4.7',
      reportTime: now.getTime()
    })
    expect(buildDongleReportPayload({ present: false, valid: false }, '1.4.7')).toBeNull()
  })

  it('parses only successful envelopes', () => {
    expect(parseDongleReportResponse(JSON.stringify({ code: 0, data: { status: 'OK', deny: false } })))
      .toMatchObject({ status: 'OK', deny: false })
    expect(parseDongleReportResponse(JSON.stringify({ code: 500, msg: 'err' }))).toBeNull()
    expect(parseDongleReportResponse('not json')).toBeNull()
  })
})

describe('dongle report controller', () => {
  it('posts with tenant header and member token, then surfaces refreshRequired', async () => {
    const fetchJson = vi.fn(async () => ({
      status: 200,
      body: JSON.stringify({
        code: 0,
        data: { status: 'MISMATCH', deny: false, refreshRequired: true, message: '请刷新' }
      })
    }))
    const controller = createDongleReportController({
      readRaw: () => rawValid,
      fetchJson: fetchJson as never,
      getMemberToken: async () => 'token-1',
      appVersion: '1.4.7',
      now: () => new Date(2026, 11, 17, 10, 0, 0).getTime()
    })

    const resp = await controller.reportNow()

    expect(resp).toMatchObject({ status: 'MISMATCH', refreshRequired: true })
    expect(fetchJson).toHaveBeenCalledTimes(1)
    const [url, method, payload, headers] = fetchJson.mock.calls[0] as unknown as [string, string, Record<string, unknown>, Record<string, string>]
    expect(url).toBe('https://new.yuwangchenfa.com/app-api/member/dongle/report')
    expect(method).toBe('POST')
    expect(headers).toMatchObject({ 'tenant-id': '162', Authorization: 'Bearer token-1' })
    expect(payload).toMatchObject({ lockNo: 'A7F900000001', licenseValid: true, appVersion: '1.4.7' })
    const state = controller.applyState(dongleState())
    expect(state.valid).toBe(true)
    expect(state.notice).toBe('请刷新')
  })

  it('denies a lock online after server returns deny=true, and restores when OK', async () => {
    let deny = true
    const fetchJson = vi.fn(async () => ({
      status: 200,
      body: JSON.stringify({
        code: 0,
        data: deny
          ? { status: 'DISABLED', deny: true, message: '加密狗已停用或挂失' }
          : { status: 'OK', deny: false }
      })
    }))
    const controller = createDongleReportController({
      readRaw: () => rawValid,
      fetchJson: fetchJson as never,
      getMemberToken: async () => null,
      appVersion: '1.4.7'
    })

    await controller.reportNow()
    let state = controller.applyState(dongleState())
    expect(state).toMatchObject({ valid: false, reason: 'rejected', notice: '加密狗已停用或挂失' })

    deny = false
    await controller.reportNow()
    state = controller.applyState(dongleState())
    expect(state.valid).toBe(true)
    expect(state.notice).toBeUndefined()
  })

  it('retries anonymously when the stored token is rejected', async () => {
    const fetchJson = vi.fn()
      .mockResolvedValueOnce({ status: 401, body: '' })
      .mockResolvedValueOnce({ status: 200, body: JSON.stringify({ code: 0, data: { status: 'OK' } }) })
    const controller = createDongleReportController({
      readRaw: () => rawValid,
      fetchJson: fetchJson as never,
      getMemberToken: async () => 'expired-token',
      appVersion: '1.4.7'
    })

    const resp = await controller.reportNow()

    expect(resp).toMatchObject({ status: 'OK' })
    expect(fetchJson).toHaveBeenCalledTimes(2)
    const secondHeaders = fetchJson.mock.calls[1][3] as Record<string, string>
    expect(secondHeaders.Authorization).toBeUndefined()
  })

  it('stays offline-safe when the network fails', async () => {
    const controller = createDongleReportController({
      readRaw: () => rawValid,
      fetchJson: vi.fn(async () => { throw new Error('offline') }) as never,
      getMemberToken: async () => null,
      appVersion: '1.4.7'
    })
    await expect(controller.reportNow()).resolves.toBeNull()
    expect(controller.applyState(dongleState()).valid).toBe(true)
  })
})

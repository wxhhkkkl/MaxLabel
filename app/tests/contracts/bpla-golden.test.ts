import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const fixture = readFileSync(resolve(__dirname, '../../fixtures/protocol/bpla-80x60-203dpi.prn'))

describe('BPLA protocol golden', () => {
  it('matches the committed bytes and SHA-256', () => {
    expect(fixture.byteLength).toBe(393)
    expect(createHash('sha256').update(fixture).digest('hex')).toBe('f907f732bcc02ae66a6b076eb6f51b864c577fbf70ab861102168c4d0cdb0c12')
  })

  it('starts with dot units and ends with print command', () => {
    const text = fixture.toString('latin1')
    expect(text.startsWith('\x02#C0\x02N\x02c0480')).toBe(true)
    expect(text).toContain('\x02L\r')
    expect(text.endsWith('E\r\n')).toBe(true)
  })

  it('contains native text, barcode, graphics and image records', () => {
    const text = fixture.toString('latin1')
    expect(text).toContain('121100004160032MAXLABEL NATIVE TEST\r')
    expect(text).toContain('1E1207103290032ML-128-0001\r')
    expect(text).toContain('1X1100000080008B623464002002\r')
    expect(text).toContain('1v')
    expect(text).toContain('1w')
    expect(text).toContain('1z')
    expect(text).toContain('1Y1100104640000\r')
  })

  it('embeds the image as little-endian width/height plus row bytes', () => {
    const marker = Buffer.from('1Y1100104640000\r', 'latin1')
    const at = fixture.indexOf(marker)
    expect(at).toBeGreaterThan(0)
    const payload = fixture.subarray(at + marker.length)
    expect(payload[0]).toBe(16)
    expect(payload[1]).toBe(0)
    expect(payload[2]).toBe(16)
    expect(payload[3]).toBe(0)
    expect(payload.length).toBeGreaterThanOrEqual(4 + 32)
  })
})

import { describe, expect, it } from 'vitest'
import { MAX_TEMPLATE_BYTES, redactTemplateJson } from '@main/ipc/validation'
import { redactDocumentSecrets } from '@shared/domain/document'

const doc = {
  objects: [
    { id: 'r1', type: 'rfid', name: 'RFID', accessPwd: '1234', killPwd: '5678' },
    { id: 't1', type: 'text', name: '文字', accessPwd: 'keep-me' }
  ],
  connections: { db: { host: 'db.local', password: 'secret' } }
}

describe('template redaction', () => {
  it('removes credentials in nested groups without modifying the open document', () => {
    const nested = { objects: [{ type: 'group', children: [{ type: 'group', children: doc.objects }] }] }
    for (const safe of [redactDocumentSecrets(nested as never), JSON.parse(redactTemplateJson(JSON.stringify(nested)))]) {
      expect(safe.objects[0].children[0].children).toEqual([{ id: 'r1', type: 'rfid', name: 'RFID' }, doc.objects[1]])
    }
    expect(doc.objects[0].killPwd).toBe('5678')
  })

  it('checks UTF-8 bytes and avoids growing a readable compact file past the read limit', () => {
    const data = '标'.repeat(Math.floor(MAX_TEMPLATE_BYTES / 3))
    expect(() => redactTemplateJson(JSON.stringify({ data }))).toThrow(/16 MiB/)
    const compact = JSON.stringify({ data: data.slice(5) })
    const saved = redactTemplateJson(compact)
    expect(Buffer.byteLength(saved)).toBeLessThanOrEqual(MAX_TEMPLATE_BYTES)
    expect(JSON.parse(saved).data.length).toBe(data.length - 5)
  })

  it('strips database and RFID secrets before persistence', () => {
    const safe = redactDocumentSecrets(doc as never) as unknown as typeof doc
    expect(safe.connections.db).toEqual({ host: 'db.local' })
    expect(safe.objects[0]).toEqual({ id: 'r1', type: 'rfid', name: 'RFID' })
    expect(safe.objects[1]).toEqual({ id: 't1', type: 'text', name: '文字', accessPwd: 'keep-me' })
  })

  it('applies the same redaction to msdx envelopes', () => {
    const json = JSON.stringify({ format: 'maxlabel-msdx', version: 2, app: 'MaxLabel', doc })
    const parsed = JSON.parse(redactTemplateJson(json))
    expect(parsed.doc.connections.db).toEqual({ host: 'db.local' })
    expect(parsed.doc.objects[0]).toEqual({ id: 'r1', type: 'rfid', name: 'RFID' })
  })
})

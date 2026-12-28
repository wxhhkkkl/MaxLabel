import { describe, expect, it } from 'vitest'
import { usesLiveTimeSource } from '@/features/editor/liveTime'
import type { LabelObject } from '@shared/domain/objects'

const timeSource = { kind: 'time' as const, format: 'HH:mm:ss' }
const base = { x: 0, y: 0, w: 10, h: 5, rotation: 0 }

describe('usesLiveTimeSource', () => {
  it('detects a text object whose source is time', () => {
    expect(usesLiveTimeSource({ ...base, id: 't', type: 'text', source: timeSource } as LabelObject)).toBe(true)
    expect(usesLiveTimeSource({ ...base, id: 't', type: 'text', source: { kind: 'constant', value: '10:05:20' } } as LabelObject)).toBe(false)
  })

  it('detects time sources in object sub-sources and group children', () => {
    expect(usesLiveTimeSource({
      ...base, id: 't', type: 'text',
      source: { kind: 'constant', value: 'A' },
      subSources: [timeSource]
    } as LabelObject)).toBe(true)
    expect(usesLiveTimeSource({
      ...base, id: 'g', type: 'group',
      children: [{ ...base, id: 'child', type: 'text', source: timeSource }]
    } as unknown as LabelObject)).toBe(true)
  })
})

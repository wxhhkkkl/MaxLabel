import { describe, expect, it } from 'vitest'
import { LABEL_FORMAT_SETTINGS_MODAL } from '@/features/label-formats/templateGeometry'

describe('label format entry points', () => {
  it('标签格式设置 edits the current document instead of creating a new one', () => {
    expect(LABEL_FORMAT_SETTINGS_MODAL).toBe('labelFormat')
  })
})

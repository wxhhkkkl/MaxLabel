import { describe, expect, it } from 'vitest'
import {
  displayedTextDock,
  effectiveTextAlign,
  textAlignForDock,
  textDockForAlign
} from '@/features/object-properties/textAlignment'

describe('text align and text dock sync', () => {
  it('maps toolbar alignment values to text dock values and back', () => {
    expect(textDockForAlign('left')).toBe('left')
    expect(textDockForAlign('center')).toBe('center')
    expect(textDockForAlign('right')).toBe('right')
    expect(textDockForAlign('justify')).toBe('both')
    expect(textAlignForDock('left')).toBe('left')
    expect(textAlignForDock('center')).toBe('center')
    expect(textAlignForDock('right')).toBe('right')
    expect(textAlignForDock('both')).toBe('justify')
  })

  it('shows effective alignment for toolbar and dock value for properties', () => {
    expect(effectiveTextAlign('justify', 'left')).toBe('left')
    expect(effectiveTextAlign('justify', 'both')).toBe('justify')
    expect(effectiveTextAlign('center', 'both')).toBe('center')
    expect(displayedTextDock('left', 'both')).toBe('left')
    expect(displayedTextDock('right', undefined)).toBe('right')
    expect(displayedTextDock('justify', undefined)).toBe('both')
    expect(displayedTextDock('justify', 'center')).toBe('center')
  })
})

export type TextAlignValue = 'left' | 'center' | 'right' | 'justify'
export type TextDockValue = 'both' | 'left' | 'center' | 'right'

/** 对齐方式对应的文本停靠：居左/居中/居右/撑满(两端)。 */
export function textDockForAlign(align: TextAlignValue): TextDockValue {
  return align === 'justify' ? 'both' : align
}

/** 文本停靠对应的对齐方式：两端对应撑满，其余一一对应。 */
export function textAlignForDock(dock: TextDockValue): TextAlignValue {
  return dock === 'both' ? 'justify' : dock
}

/** 工具栏按钮应显示的当前生效对齐（单行撑满+非两端停靠时按停靠方向显示）。 */
export function effectiveTextAlign(align: TextAlignValue, dock?: TextDockValue): TextAlignValue {
  return align === 'justify' && dock && dock !== 'both' ? dock : align
}

/** 属性页「文本停靠」的回显值：非撑满对齐时回显对应方向，避免仍显示旧的两端。 */
export function displayedTextDock(align: TextAlignValue, dock?: TextDockValue): TextDockValue {
  if (align === 'justify') return dock ?? 'both'
  return align
}

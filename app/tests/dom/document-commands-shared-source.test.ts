// @vitest-environment jsdom
import { createElement } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it } from 'vitest'
import { useDocumentCommands } from '@/features/editor/useDocumentCommands'
import type { LabelDoc, LabelObject, TextObj } from '@/types'
import { textObject } from '../helpers/color'

let cleanup: (() => void) | null = null

afterEach(() => {
  cleanup?.()
  cleanup = null
})

it('改一个对象的数据源时同步所有同名共享变量的对象', () => {
  const a = textObject({ id: 'a', source: { kind: 'constant', value: '旧值', sharedName: 'Batch' } })
  const b = textObject({ id: 'b', source: { kind: 'constant', value: '旧值', sharedName: 'Batch' } })
  let doc = { id: 'doc', objects: [a, b] } as unknown as LabelDoc
  let commands!: ReturnType<typeof useDocumentCommands>

  function Harness() {
    commands = useDocumentCommands({
      active: 'tab',
      doc,
      selectedObj: a,
      selectedIds: () => ['a'],
      patchTab: () => undefined,
      applyDocument: (updater) => { doc = updater(doc) },
      activeLayerId: null,
      setActiveLayer: () => undefined,
      setStatus: () => undefined,
      tr: (key) => key,
      language: 'zh-CN'
    })
    return null
  }

  const root = createRoot(document.createElement('div'))
  cleanup = () => flushSync(() => root.unmount())
  flushSync(() => root.render(createElement(Harness)))

  flushSync(() => {
    commands.updateObject('a', { source: { kind: 'constant', value: '新值', sharedName: 'Batch' } })
  })

  expect((doc.objects[0] as TextObj).source).toEqual({ kind: 'constant', value: '新值', sharedName: 'Batch' })
  expect((doc.objects[1] as LabelObject as TextObj).source).toEqual({ kind: 'constant', value: '新值', sharedName: 'Batch' })
})

import { test } from '@playwright/test'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launchApp, openFixture } from './fixtures/electron-app'

test('screenshot actual template', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-template-'))
  const launched = await launchApp({ MAXLABEL_OPEN_PATH: 'D:/测试BPLA.msdx' })
  const w = launched.window
  try {
    await openFixture(w)
    await w.locator('[data-testid="label-editor-view"]').screenshot({ path: join(dir, 'editor.png') })
    console.log('SCREENSHOT', join(dir, 'editor.png'))
  } finally { await launched.close() }
})

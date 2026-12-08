import { test } from '@playwright/test'
import { existsSync } from 'node:fs'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launchApp, openFixture } from './fixtures/electron-app'

// 本地截图辅助：依赖本机 D:/测试BPLA.msdx。CI/其他机器没有该文件时跳过，
// 否则 E2E 会卡在打开模板并超时。
const localTemplate = 'D:/测试BPLA.msdx'
test.skip(!existsSync(localTemplate), 'local screenshot helper requires ' + localTemplate)

test('screenshot actual template', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-template-'))
  const launched = await launchApp({ MAXLABEL_OPEN_PATH: localTemplate })
  const w = launched.window
  try {
    await openFixture(w)
    await w.locator('[data-testid="label-editor-view"]').screenshot({ path: join(dir, 'editor.png') })
    console.log('SCREENSHOT', join(dir, 'editor.png'))
  } finally { await launched.close() }
})

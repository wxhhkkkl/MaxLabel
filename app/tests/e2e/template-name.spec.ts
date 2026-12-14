import { test, expect } from '@playwright/test'
import { launchApp, openFixture } from './fixtures/electron-app'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

/**
 * 现场反馈：打开本地/云端已有模板时页签仍显示「未命名标签」。
 * 本地模板应以文件名作为页签名；保存时把该名字写进文档。
 */
test('打开本地模板显示文件名，保存后文档名同步落盘', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-template-name-'))
  const path = join(dir, '客户模板.msdx')
  await writeFile(path, JSON.stringify({
    format: 'maxlabel-msdx',
    version: 3,
    app: 'MaxLabel',
    doc: {
      version: 3,
      name: '未命名标签',
      widthMm: 40,
      heightMm: 30,
      objects: [{
        id: 'rect-1',
        type: 'rect',
        x: 5,
        y: 5,
        w: 10,
        h: 10,
        rotation: 0,
        fill: '#ffffff',
        stroke: '#000000',
        strokeWidth: 0.3
      }]
    }
  }, null, 2), 'utf8')

  const launched = await launchApp({ MAXLABEL_OPEN_PATH: path })
  const w = launched.window
  try {
    await openFixture(w)
    const tab = w.locator('[data-testid="document-tab"][data-document-title="客户模板"]')
    await expect(tab).toBeVisible({ timeout: 10_000 })
    await expect(w.locator('[data-testid="document-tab"][data-document-title="未命名标签"]')).toHaveCount(0)

    // 保存：文件名写进文档，页签保持模板名。
    await w.locator('[data-testid="toolbar"] button[title="保存"]').click()
    await w.locator('[data-testid="template-save-local"]').click()
    await w.waitForTimeout(1200)
    const saved = JSON.parse(await readFile(path, 'utf8')) as { doc: { name: string } }
    expect(saved.doc.name).toBe('客户模板')
    await expect(tab).toBeVisible({ timeout: 10_000 })
  } finally {
    await launched.close()
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
})

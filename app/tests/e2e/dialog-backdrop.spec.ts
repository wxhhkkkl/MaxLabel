import { test, expect } from '@playwright/test'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launchApp, openFixture } from './fixtures/electron-app'

async function fixture(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-dialog-backdrop-'))
  const path = join(dir, 'backdrop.msdx')
  await writeFile(path, JSON.stringify({
    format: 'maxlabel-msdx',
    version: 3,
    app: 'MaxLabel',
    doc: {
      version: 3,
      name: '弹框背景',
      widthMm: 60,
      heightMm: 40,
      layout: { rows: 1, cols: 1, rowGapMm: 0, colGapMm: 0, shape: 'rect', mediaType: 1 },
      objects: [{
        id: 'text-1', type: 'text', x: 4, y: 4, w: 40, h: 6, rotation: 0,
        fontFamily: 'Arial', fontSize: 5, bold: false, align: 'left', color: '#000000',
        source: { kind: 'constant', value: 'E2E' }
      }]
    }
  }, null, 2), 'utf8')
  return path
}

async function selectText(w: Awaited<ReturnType<typeof launchApp>>['window']): Promise<void> {
  const row = w.locator('[data-testid="layer-object-row"]').first()
  if ((await row.getAttribute('data-selected')) !== 'true') await row.click()
}

test('对象属性弹框：点背景不关闭，取消和 × 才关闭', async () => {
  const launched = await launchApp({ MAXLABEL_OPEN_PATH: await fixture() })
  const w = launched.window
  try {
    await openFixture(w)
    await w.locator('[data-testid="layer-object-row"]').first().waitFor({ timeout: 10_000 })
    await selectText(w)
    await w.keyboard.press('Alt+Enter')
    const dialog = w.locator('[data-testid="object-props-dialog"]')
    await expect(dialog).toBeVisible({ timeout: 10_000 })

    await w.mouse.click(5, 5)
    await w.waitForTimeout(300)
    await expect(dialog).toBeVisible()

    await w.locator('[data-testid="object-props-cancel"]').click()
    await expect(dialog).toHaveCount(0)

    await selectText(w)
    await w.keyboard.press('Alt+Enter')
    await expect(dialog).toBeVisible({ timeout: 10_000 })
    await dialog.locator('[data-testid="modal-titlebar"] button').click()
    await expect(dialog).toHaveCount(0)
  } finally {
    await launched.close()
  }
})

test('打印弹框：点背景不关闭，× 才关闭', async () => {
  const launched = await launchApp({ MAXLABEL_OPEN_PATH: await fixture() })
  const w = launched.window
  try {
    await openFixture(w)
    await w.locator('[data-testid="print-dock"]').waitFor({ timeout: 15_000 })
    await w.locator('[data-testid="toolbar"] [title="打印"]').click()
    const dialog = w.locator('[data-testid="print-dialog"]')
    await expect(dialog).toBeVisible()

    await w.mouse.click(5, 5)
    await w.waitForTimeout(300)
    await expect(dialog).toBeVisible()

    await dialog.locator('button[aria-label]').first().click()
    await expect(dialog).toHaveCount(0)
  } finally {
    await launched.close()
  }
})

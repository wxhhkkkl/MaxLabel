import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { test, expect, type Page } from '@playwright/test'
import { launchApp } from './fixtures/electron-app'

async function openDataPanel(page: Page): Promise<void> {
  await page.locator('[data-testid="toolbar"] button[title="新建标签模版"]').click()
  await page.locator('[data-testid="new-label-dialog"]').waitFor({ timeout: 10_000 })
  await page.locator('[data-testid="new-label-select"]').click()
  await expect(page.locator('[data-testid="toolbar"]')).toBeVisible({ timeout: 10_000 })
  await page.locator('[data-menu-title="数据库(D)"]').click()
  await page.locator('[data-menu-item="设置数据库(D)..."]').click()
  await page.locator('[data-testid="database-import-types"]').waitFor({ timeout: 10_000 })
}

async function importFile(page: Page, file: string): Promise<void> {
  await page.locator('[data-testid="database-import-select"]').click()
  await page.locator('input[type="file"][accept*=".csv"]').setInputFiles(file)
  await page.locator('[data-testid="database-import-confirmation"]').waitFor({ timeout: 10_000 })
}

test('二次导入数据库会提示并替换现有数据库，只保留一个', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-single-db-'))
  const first = join(dir, 'first.csv')
  const second = join(dir, 'second.csv')
  await writeFile(first, '旧字段\n旧值\n', 'utf8')
  await writeFile(second, '新字段\n新值\n', 'utf8')
  const launched = await launchApp()
  const w = launched.window
  try {
    await openDataPanel(w)

    await importFile(w, first)
    await expect(w.locator('[data-testid="database-import-replace-warning"]')).toHaveCount(0)
    await w.locator('[data-testid="database-import-confirm"]').click()
    await expect(w.locator('[data-testid="dataset-list-title"]')).toBeVisible()
    await expect(w.getByText('旧字段').first()).toBeVisible()

    await importFile(w, second)
    const warning = w.locator('[data-testid="database-import-replace-warning"]')
    await expect(warning).toBeVisible()
    await expect(warning).toContainText('first')
    await expect(warning).toContainText('顶掉')
    await w.locator('[data-testid="database-import-confirm"]').click()

    await expect(warning).toHaveCount(0)
    await expect(w.getByText('新字段').first()).toBeVisible()
    await expect(w.getByText('旧字段')).toHaveCount(0)
    await expect(w.getByText('second').first()).toBeVisible()
    await expect(w.getByText('first')).toHaveCount(0)
    await expect(w.getByText(/共 1 个数据集/)).toBeVisible()
  } finally {
    await launched.close()
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
})

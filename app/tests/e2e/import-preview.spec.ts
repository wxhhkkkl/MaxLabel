import { test, expect, type Page } from '@playwright/test'
import { launchApp } from './fixtures/electron-app'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

async function openDataPanel(page: Page): Promise<void> {
  await page.locator('[data-testid="toolbar"] button[title="新建标签模版"]').click()
  await page.locator('[data-testid="new-label-dialog"]').waitFor({ timeout: 10_000 })
  await page.locator('[data-testid="new-label-select"]').click()
  await expect(page.locator('[data-testid="toolbar"]')).toBeVisible({ timeout: 10_000 })
  await page.locator('[data-menu-title="数据库(D)"]').click()
  await page.locator('[data-menu-item="设置数据库(D)..."]').click()
  await page.locator('[data-testid="database-import-types"]').waitFor({ timeout: 10_000 })
}

/** 015：导入文本数据时可以选择分隔符与字符集，并能先看表格数据预览。 */
test('text import offers delimiter, encoding and a data preview', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-import-'))
  const file = join(dir, 'test.csv')
  await writeFile(file, '字段 1,字段 2\n1,甲\n2,乙\n3,丙\n', 'utf8')
  const launched = await launchApp()
  const w = launched.window
  try {
    await openDataPanel(w)
    // 文本与 EXCEL 已合并成一个文件类型
    await expect(w.locator('[data-testid="database-import-type-file"]')).toBeVisible()
    await expect(w.locator('[data-testid="database-import-type-excel"]')).toHaveCount(0)
    // 直接点大按钮「选择文件」，按文件扩展名走同一条分步确认
    await w.locator('[data-testid="database-import-select"]').click()
    await w.locator('input[type="file"][accept*=".csv"]').setInputFiles(file)
    await w.locator('[data-testid="database-import-confirmation"]').waitFor({ timeout: 10_000 })

    await expect(w.locator('[data-testid="database-import-delimiter"]')).toBeVisible()
    const preview = w.locator('[data-testid="database-import-preview"]')
    await expect(preview).toBeVisible()
    await expect(preview).toContainText('字段 1')
    await expect(preview).toContainText('甲')

    const encoding = w.locator('[data-testid="database-import-encoding"]')
    await expect(encoding).toBeVisible()
    // 兼容 LabelShop 的完整字符集列表：自动检测/本机默认 + 140 个 Windows 码页。
    await expect(encoding.locator('option')).toHaveCount(142)
    await expect(encoding.locator('option[value="10000"]')).toContainText('MAC - 罗马')
    await expect(encoding.locator('option[value="65001"]')).toContainText('UTF-8')
    await encoding.selectOption('65001')
    await expect(preview).toContainText('字段 1')

    // 切换「首行包含字段名称」要立即重算预览：列名变成 列1/列2，原首行进入数据。
    const headerToggle = w.locator('[data-testid="database-import-header"]')
    await headerToggle.uncheck()
    await expect(preview.locator('thead th')).toHaveText(['#', '列1', '列2'])
    await expect(preview.locator('tbody tr').first()).toContainText('字段 1')
    await headerToggle.check()
    await expect(preview.locator('thead th')).toHaveText(['#', '字段 1', '字段 2'])
  } finally {
    await launched.close()
  }
})

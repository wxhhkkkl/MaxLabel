import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, expect } from '@playwright/test'
import { launchApp } from './fixtures/electron-app'

/** 「更新数据库」对 CSV/TXT/Excel 数据集要重新读取源文件。 */
test('更新数据库重新读取 CSV 源文件且保持当前记录序号', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-data-refresh-'))
  const csv = join(dir, 'items.csv')
  await writeFile(csv, '名称\n甲\n乙\n', 'utf8')
  const launched = await launchApp()
  const w = launched.window
  try {
    await w.locator('[data-testid="toolbar"] button[title="新建标签模版"]').click()
    await w.locator('[data-testid="new-label-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="new-label-select"]').click()
    await expect(w.locator('[data-testid="toolbar"]')).toBeVisible({ timeout: 10_000 })

    // 导入 CSV（走 DataPanel 的真实文件输入，sourcePath 由 webUtils 取得）。
    await w.locator('[data-menu-title="数据库(D)"]').click()
    await w.locator('[data-menu-item="设置数据库(D)..."]').click()
    await w.locator('[data-testid="database-import-types"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="database-import-select"]').click()
    await w.locator('input[type="file"][accept*=".csv"]').setInputFiles(csv)
    await w.locator('[data-testid="database-import-confirmation"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="database-import-confirm"]').click()
    await w.getByRole('button', { name: '关闭' }).last().click()

    const position = w.locator('[data-testid="print-record-position"]')
    await expect(position).toHaveText('[ 1 / 2 ]')
    await w.locator('[data-testid="print-record-next"]').click()
    await expect(position).toHaveText('[ 2 / 2 ]')

    // 修改源文件后点「更新数据库」：重新读取、回到第一条。
    await writeFile(csv, '名称\n甲\n乙\n丙\n', 'utf8')
    await w.locator('[data-menu-title="数据库(D)"]').click()
    await w.locator('[data-menu-item="更新数据库"]').click()
    await expect(w.locator('[data-testid="status-message"]')).toContainText('数据库已更新', { timeout: 15_000 })
    // 刷新不改变当前打印到的序号：刷新前在第 2 条，刷新后仍是第 2 条。
    await expect(position).toHaveText('[ 2 / 3 ]')
  } finally {
    await launched.close()
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
})

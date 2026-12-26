import { test, expect } from '@playwright/test'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { launchApp, openFixture } from './fixtures/electron-app'

/**
 * 多行文本设置：回车在数据源编辑框里显示为 <CR><LF> 记号，
 * 画布解码后仍按正常换行排版，不显示字面记号。
 */
test('多行文本回车显示为 <CR><LF> 记号，画布按正常换行显示', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-newline-token-'))
  const path = join(dir, 'newline.msdx')
  await writeFile(path, JSON.stringify({
    format: 'maxlabel-msdx', version: 3, app: 'MaxLabel',
    doc: {
      version: 3, name: '回车记号', widthMm: 60, heightMm: 30,
      objects: [{
        id: 'multi', type: 'text', x: 5, y: 5, w: 50, h: 10, rotation: 0,
        fontFamily: '微软雅黑', fontSize: 4, bold: false, align: 'left', color: '#000000',
        textType: 'multi', source: { kind: 'constant', value: '' }
      }]
    }
  }), 'utf8')
  const launched = await launchApp({ MAXLABEL_OPEN_PATH: path })
  const w = launched.window
  try {
    await openFixture(w)
    const row = w.locator('[data-object-id="multi"]')
    await expect(row).toBeVisible({ timeout: 10_000 })
    await row.click()
    await expect(w.locator('[data-active-fabric-selection]')).toBeVisible({ timeout: 10_000 })

    await w.keyboard.press('Alt+Enter')
    await w.locator('[data-testid="object-props-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="object-props-tab-datasource"]').click()
    const editor = w.locator('[data-testid="constant-source-value"]')
    await editor.click()
    await editor.pressSequentially('111')
    await editor.press('Enter')
    await editor.pressSequentially('222')

    // 编辑框 / 子串列表显示换行记号；示例按正常换行展示。
    await expect(editor).toHaveValue('111<CR><LF>222')
    await expect(w.locator('[data-testid="source-entry-label-0"]')).toContainText('111<CR><LF>222')
    await expect(w.locator('[data-testid="source-example-part-0"]')).not.toContainText('<CR>')

    await w.locator('[data-testid="object-props-ok"]').click()
    await w.locator('[data-testid="object-props-dialog"]').waitFor({ state: 'hidden', timeout: 10_000 })
    await w.waitForTimeout(500)

    // 画布：两行文字（记号已解码成换行），且每行只有 3 个数字的宽度，没有字面 `<CR><LF>`。
    const raw = await w.locator('[data-active-fabric-transform]').first().getAttribute('data-active-fabric-transform')
    const tr = JSON.parse(raw ?? '{}') as { textLineWidths?: number[] }
    expect(tr.textLineWidths?.length).toBe(2)
    for (const lineWidth of tr.textLineWidths ?? []) {
      expect(lineWidth).toBeGreaterThan(0)
      expect(lineWidth).toBeLessThan(140)
    }
  } finally {
    await launched.close()
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
})

test('单行文本常量内容按回车等同点击确认按钮', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-single-enter-ok-'))
  const path = join(dir, 'single.msdx')
  await writeFile(path, JSON.stringify({
    format: 'maxlabel-msdx', version: 3, app: 'MaxLabel',
    doc: {
      version: 3, name: '回车确认', widthMm: 60, heightMm: 30,
      objects: [{
        id: 'single', type: 'text', x: 5, y: 5, w: 20, h: 6, rotation: 0,
        fontFamily: '微软雅黑', fontSize: 4, bold: false, align: 'left', color: '#000000',
        textType: 'single', source: { kind: 'constant', value: '' }
      }]
    }
  }), 'utf8')
  const launched = await launchApp({ MAXLABEL_OPEN_PATH: path })
  const w = launched.window
  try {
    await openFixture(w)
    const row = w.locator('[data-object-id="single"]')
    await expect(row).toBeVisible({ timeout: 10_000 })
    await row.click()
    await expect(w.locator('[data-active-fabric-selection]')).toBeVisible({ timeout: 10_000 })

    await w.keyboard.press('Alt+Enter')
    await w.locator('[data-testid="object-props-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="object-props-tab-datasource"]').click()
    const editor = w.locator('[data-testid="constant-source-value"]')
    await editor.click()
    await editor.fill('确认测试')
    await editor.press('Enter')

    // 回车关闭属性对话框（等同点击确认），内容已提交且不含换行记号。
    await w.locator('[data-testid="object-props-dialog"]').waitFor({ state: 'hidden', timeout: 10_000 })
    await w.waitForTimeout(300)
    await w.keyboard.press('Alt+Enter')
    await w.locator('[data-testid="object-props-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="object-props-tab-datasource"]').click()
    await expect(w.locator('[data-testid="constant-source-value"]')).toHaveValue('确认测试')
  } finally {
    await launched.close()
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
})

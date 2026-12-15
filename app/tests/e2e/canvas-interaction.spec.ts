import { test, expect, type Locator, type Page } from '@playwright/test'
import { launchApp } from './fixtures/electron-app'

async function createLabel(page: Page): Promise<void> {
  await page.locator('[data-testid="toolbar"] button[title="新建标签模版"]').click()
  await page.locator('[data-testid="new-label-dialog"]').waitFor({ timeout: 10_000 })
  await page.locator('[data-testid="new-label-select"]').click()
  await expect(page.locator('[data-testid="toolbar"]')).toBeVisible({ timeout: 10_000 })
}

async function setNumber(locator: Locator, value: string): Promise<void> {
  await locator.click()
  await locator.press('Control+A')
  await locator.press('Backspace')
  await locator.pressSequentially(value, { delay: 5 })
}

async function openMenu(page: Page, title: string): Promise<void> {
  await page.getByText(title, { exact: true }).first().click()
}

async function selectedIds(page: Page): Promise<string[]> {
  const raw = await page.locator('[data-active-fabric-selection]').getAttribute('data-active-fabric-selection')
  if (!raw) return []
  try { return (JSON.parse(raw) as { ids?: string[] }).ids ?? [] } catch { return [] }
}

async function selectionBoxes(page: Page): Promise<Array<{ left: number; top: number }>> {
  const raw = await page.locator('[data-active-fabric-selection]').getAttribute('data-active-fabric-selection')
  if (!raw) return []
  try { return (JSON.parse(raw) as { boxes?: Array<{ left: number; top: number }> }).boxes ?? [] } catch { return [] }
}

test('fit height, manual zoom persistence and layout rotation', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await createLabel(w)
    await openMenu(w, '查看(V)')
    await w.locator('[data-menu-item="适应高度"]').click()
    await expect(w.locator('[data-zoom-mode="h"]')).toBeVisible()

    await openMenu(w, '查看(V)')
    await w.locator('[data-menu-item="放大(I)"]').click()
    const zoomBefore = (await w.locator('[data-testid="status-zoom"]').textContent()) ?? ''
    await launched.app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0]?.setContentSize(900, 700)
    })
    await w.waitForTimeout(300)
    expect(await w.locator('[data-testid="status-zoom"]').textContent()).toBe(zoomBefore)

    await openMenu(w, '查看(V)')
    await w.locator('[data-menu-item="标签旋转"]').hover()
    await w.locator('[data-menu-item="右旋90度"]').click()
    await expect(w.locator('[data-rotation="90"]')).toBeVisible()
  } finally {
    await launched.close()
  }
})

test('property geometry, invalid fallback and clipboard/group commands', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await createLabel(w)
    await w.locator('[data-tool="text"]').click()
    await w.locator('canvas').first().click({ position: { x: 300, y: 300 }, force: true })
    await w.keyboard.press('Alt+Enter')
    await w.locator('[data-testid="object-props-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="object-props-tab-general"]').click()

    await setNumber(w.locator('[data-testid="obj-x"]'), '10')
    await w.locator('[data-testid="obj-rotation"]').selectOption('90')
    await w.locator('[data-testid="object-props-ok"]').click()

    await w.keyboard.press('Alt+Enter')
    await w.locator('[data-testid="object-props-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="object-props-tab-general"]').click()
    await expect(w.locator('[data-testid="obj-x"]')).toHaveValue('10')
    await expect(w.locator('[data-testid="obj-rotation"]')).toHaveValue('90')

    await setNumber(w.locator('[data-testid="obj-x"]'), 'abc')
    await w.locator('[data-testid="object-props-ok"]').click()
    await w.keyboard.press('Alt+Enter')
    await w.locator('[data-testid="object-props-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="object-props-tab-general"]').click()
    await expect(w.locator('[data-testid="obj-x"]')).toHaveValue('10')
    await w.locator('[data-testid="object-props-ok"]').click()

    await w.locator('[data-tool="text"]').click()
    await w.locator('canvas').first().click({ position: { x: 360, y: 360 }, force: true })
    await w.keyboard.press('Control+A')
    await w.keyboard.press('Control+C')
    await expect(w.locator('[data-testid="status-bar"]')).toHaveAttribute('title', /已复制/)
    await w.keyboard.press('Control+V')
    await expect(w.locator('[data-testid="status-bar"]')).toHaveAttribute('title', /已粘贴/)
    await w.keyboard.press('Control+A')
    await w.keyboard.press('Control+G')
    await expect(w.locator('[data-testid="status-bar"]')).toHaveAttribute('title', /已组合/)
    await w.keyboard.press('Control+U')
    await expect(w.locator('[data-testid="status-bar"]')).toHaveAttribute('title', /已取消组合/)
  } finally {
    await launched.close()
  }
})

/**
 * 现场反馈：格式栏的「居左」在多选时应该把选中的对象左边缘对齐，
 * 而不是只改每个文本在各自框内的对齐方式（框本身仍错开）。
 */
test('format bar left align aligns the selected objects left edges', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await createLabel(w)
    const canvas = w.locator('canvas').first()
    await w.locator('[data-tool="text"]').click()
    await canvas.click({ position: { x: 300, y: 300 }, force: true })
    await w.locator('[data-tool="text"]').click()
    await canvas.click({ position: { x: 460, y: 300 }, force: true })
    await w.keyboard.press('Control+A')
    await expect.poll(() => selectedIds(w)).toHaveLength(2)

    const before = await selectionBoxes(w)
    expect(before).toHaveLength(2)
    expect(Math.abs(before[0].left - before[1].left)).toBeGreaterThan(10)

    await w.locator('[data-testid="format-bar"] button[title="居左"]').click()
    await w.waitForTimeout(500)
    const after = await selectionBoxes(w)
    expect(after).toHaveLength(2)
    expect(Math.abs(after[0].left - after[1].left)).toBeLessThanOrEqual(1)
  } finally {
    await launched.close()
  }
})

/**
 * 粘贴后画布重建会恢复「重建前」的选中；若把模型刚设成的新副本覆盖回旧对象，
 * 紧接着改字体/属性就会落到旧对象上（现场：复制后改字体，两个对象重叠且属性串联）。
 */
test('paste selects the newly pasted copy, not the previously selected object', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await createLabel(w)
    await w.locator('[data-tool="text"]').click()
    await w.locator('canvas').first().click({ position: { x: 300, y: 300 }, force: true })
    const originalIds = await selectedIds(w)
    expect(originalIds).toHaveLength(1)
    const originalX = await (async () => {
      await w.keyboard.press('Alt+Enter')
      await w.locator('[data-testid="object-props-dialog"]').waitFor({ timeout: 10_000 })
      await w.locator('[data-testid="object-props-tab-general"]').click()
      const value = Number(await w.locator('[data-testid="obj-x"]').inputValue())
      await w.locator('[data-testid="object-props-cancel"]').click()
      return value
    })()

    await w.keyboard.press('Control+C')
    await expect(w.locator('[data-testid="status-bar"]')).toHaveAttribute('title', /已复制/)
    await w.keyboard.press('Control+V')
    await expect(w.locator('[data-testid="status-bar"]')).toHaveAttribute('title', /已粘贴/)

    await expect.poll(() => selectedIds(w)).toHaveLength(1)
    expect((await selectedIds(w))[0]).not.toBe(originalIds[0])

    // 选中的确是粘贴出的新副本（偏移 1 mm），而不是旧对象。
    await w.keyboard.press('Alt+Enter')
    await w.locator('[data-testid="object-props-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="object-props-tab-general"]').click()
    const copyX = Number(await w.locator('[data-testid="obj-x"]').inputValue())
    await w.locator('[data-testid="object-props-cancel"]').click()
    expect(copyX).toBeCloseTo(originalX + 1, 1)
  } finally {
    await launched.close()
  }
})

test('repeated paste cascades each copy instead of stacking on the first one', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await createLabel(w)
    await w.locator('[data-tool="text"]').click()
    await w.locator('canvas').first().click({ position: { x: 300, y: 300 }, force: true })
    const selectedX = async (): Promise<number> => {
      await w.keyboard.press('Alt+Enter')
      await w.locator('[data-testid="object-props-dialog"]').waitFor({ timeout: 10_000 })
      await w.locator('[data-testid="object-props-tab-general"]').click()
      const value = Number(await w.locator('[data-testid="obj-x"]').inputValue())
      await w.locator('[data-testid="object-props-cancel"]').click()
      return value
    }
    const originalX = await selectedX()

    await w.keyboard.press('Control+C')
    await expect(w.locator('[data-testid="status-bar"]')).toHaveAttribute('title', /已复制/)
    await w.keyboard.press('Control+V')
    await expect(w.locator('[data-testid="status-bar"]')).toHaveAttribute('title', /已粘贴/)
    await expect.poll(() => selectedIds(w)).toHaveLength(1)
    const firstCopyId = (await selectedIds(w))[0]
    const firstCopyX = await selectedX()
    await w.keyboard.press('Control+V')
    await expect.poll(async () => (await selectedIds(w))[0]).not.toBe(firstCopyId)
    const secondCopyX = await selectedX()

    // 每次粘贴都在上一次的基础上再错开 1mm，后续副本不会叠在第一份上。
    expect(firstCopyX).toBeCloseTo(originalX + 1, 1)
    expect(secondCopyX).toBeCloseTo(originalX + 2, 1)
  } finally {
    await launched.close()
  }
})

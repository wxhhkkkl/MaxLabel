import { test, expect, type Page } from '@playwright/test'
import { launchApp } from './fixtures/electron-app'

async function createLabel(page: Page): Promise<void> {
  await page.locator('[data-testid="toolbar"] button[title="新建标签模版"]').click()
  await page.locator('[data-testid="new-label-dialog"]').waitFor({ timeout: 10_000 })
  await page.locator('[data-testid="new-label-select"]').click()
  await expect(page.locator('[data-testid="toolbar"]')).toBeVisible({ timeout: 10_000 })
}

async function sampleFontFamily(page: Page): Promise<string> {
  return page.locator('[data-testid="text-font-sample"]').evaluate((element) => getComputedStyle(element).fontFamily)
}

/**
 * 跨品牌打印机字库：字体页列出 LabelShop 同款的固件字库名（含中文点阵），
 * 选中后用目录里的模拟显示字体预览/显示，实际打印仍以打印机字库为准。
 */
test('字体页按打印机品牌过滤字库（对标 LabelShop 的按机型清单）', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await w.locator('[data-testid="toolbar"] button[title="新建标签模版"]').click()
    await w.locator('[data-testid="new-label-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="new-label-install"]').click()
    await expect(w.locator('[data-testid="printer-install-dialog"]')).toBeVisible({ timeout: 10_000 })
    await w.locator('[data-testid="printer-install-row"]').first().click()
    await w.locator('[data-testid="printer-install-submit"]').click()
    await w.locator('[data-testid="printer-install-back"]').click()
    await expect(w.locator('[data-testid="new-label-dialog"]')).toBeVisible({ timeout: 10_000 })
    await w.waitForTimeout(500)
    await w.locator('[data-testid="new-label-printer"]').selectOption({ label: 'Gprinter GPL-N (203 dpi)' })
    await w.locator('[data-testid="new-label-select"]').click()
    await expect(w.locator('[data-testid="toolbar"]')).toBeVisible({ timeout: 10_000 })

    await w.locator('[data-tool="text"]').click()
    await w.locator('canvas').first().click({ position: { x: 300, y: 280 }, force: true })
    await w.keyboard.press('Alt+Enter')
    await w.locator('[data-testid="object-props-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="object-props-tab-font"]').click()
    await w.locator('[data-testid="text-font-category"]').selectOption('printer')

    const family = w.locator('[data-testid="object-props-font-family"]')
    const labels = await family.locator('option').evaluateAll((options) => options.map((option) => (option as HTMLOptionElement).textContent))
    // Gprinter 机型的固件字库名称（GP Font 1–8 + GP TSS24），与 LabelShop 的按机型清单一致。
    expect(labels).toEqual(expect.arrayContaining(['GP Font 1', 'GP Font 4', 'GP TSS24']))
    expect(labels).not.toContain('Tsc Font 4')

    await family.selectOption('Font4')
    await expect.poll(() => sampleFontFamily(w)).toContain('Courier New')
  } finally {
    await launched.close()
  }
})

test('XPrinter 自建字体切换时示例跟着变化', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await w.locator('[data-testid="toolbar"] button[title="新建标签模版"]').click()
    await w.locator('[data-testid="new-label-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="new-label-install"]').click()
    await expect(w.locator('[data-testid="printer-install-dialog"]')).toBeVisible({ timeout: 10_000 })
    await w.locator('[data-testid="printer-install-filter"]').selectOption('芯烨 (Xprinter)')
    await expect(w.locator('[data-testid="printer-install-row"]').first()).toContainText('XPrinter TSPL-N (203 dpi)')
    await w.locator('[data-testid="printer-install-row"]').first().click()
    await w.locator('[data-testid="printer-install-submit"]').click()
    await w.locator('[data-testid="printer-install-back"]').click()
    await expect(w.locator('[data-testid="new-label-dialog"]')).toBeVisible({ timeout: 10_000 })
    await w.waitForTimeout(500)
    await w.locator('[data-testid="new-label-printer"]').selectOption({ label: 'XPrinter TSPL-N (203 dpi)' })
    await w.locator('[data-testid="new-label-select"]').click()
    await expect(w.locator('[data-testid="toolbar"]')).toBeVisible({ timeout: 10_000 })

    await w.locator('[data-tool="text"]').click()
    await w.locator('canvas').first().click({ position: { x: 300, y: 280 }, force: true })
    await w.waitForTimeout(300)
    const canvasSignature = () => w.evaluate(() => {
      const canvas = document.querySelectorAll('canvas')[0] as HTMLCanvasElement
      const data = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data
      let sum = 0
      for (let i = 0; i < data.length; i += 97) sum = (sum + data[i] * 31 + i) % 1000000007
      return sum
    })
    const signatureBefore = await canvasSignature()

    await w.keyboard.press('Alt+Enter')
    await w.locator('[data-testid="object-props-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="object-props-tab-font"]').click()
    await w.locator('[data-testid="text-font-category"]').selectOption('printer')

    const family = w.locator('[data-testid="object-props-font-family"]')
    const labels = await family.locator('option').evaluateAll((options) => options.map((option) => (option as HTMLOptionElement).textContent))
    expect(labels).toEqual(expect.arrayContaining(['XP Font 0', 'XP Font 5', 'XP TSS24(GBK)']))

    const sample = w.locator('[data-testid="text-font-sample"]')
    const sampleFont = async () => sample.evaluate((element) => {
      const style = getComputedStyle(element)
      return { family: style.fontFamily, size: Number.parseFloat(style.fontSize) }
    })
    // 汉字内容也要能看到字库变化（以前会被「不能输出汉字」的提示挡回屏幕字体）。
    await family.selectOption('Font0')
    const small = await sampleFont()
    await family.selectOption('Font5')
    const large = await sampleFont()
    expect(small.family).toContain('Arial')
    expect(large.family).toContain('Courier New')
    expect(large.size).toBeGreaterThan(small.size + 10)

    // 中文点阵字库切到宋体近似。
    await family.selectOption('TSS24.BF2')
    await expect.poll(async () => (await sampleFont()).family).toContain('宋体')

    // 确认后画布必须真的换字（只改示例不算数）。
    await family.selectOption('Font5')
    await w.locator('[data-testid="object-props-ok"]').click()
    await expect(w.locator('[data-testid="object-props-dialog"]')).toHaveCount(0, { timeout: 10_000 })
    await expect.poll(canvasSignature).not.toBe(signatureBefore)
  } finally {
    await launched.close()
  }
})

test('切换到 Windows 驱动端口时提示打印机字体不可用', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await createLabel(w)
    await w.locator('[data-tool="text"]').click()
    await w.locator('canvas').first().click({ position: { x: 300, y: 280 }, force: true })
    await w.keyboard.press('Alt+Enter')
    await w.locator('[data-testid="object-props-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="object-props-tab-font"]').click()
    await w.locator('[data-testid="text-font-category"]').selectOption('printer')
    const family = w.locator('[data-testid="object-props-font-family"]')
    const options = await family.locator('option').evaluateAll((els) => els.map((e) => (e as HTMLOptionElement).value))
    const font = options.find((value) => /^Font[1-8]$/.test(value)) ?? options.find(Boolean)
    expect(font).toBeTruthy()
    await family.selectOption(font!)
    await w.locator('[data-testid="object-props-ok"]').click()

    // 切到 Windows 驱动端口：驱动链路按屏幕字体输出，不再读打印机内建字库。
    const dock = w.locator('[data-testid="print-printer"]')
    await expect.poll(async () => dock.locator('option').count(), { timeout: 15_000 }).toBeGreaterThan(1)
    const values = await dock.locator('option').evaluateAll((els) => els.map((e) => (e as HTMLOptionElement).value))
    const system = values.find((value) => value && !value.startsWith('ls:') && value !== '__maxlabel_current_printer__')
    expect(system).toBeTruthy()
    await dock.selectOption(system!)

    await w.keyboard.press('Alt+Enter')
    await w.locator('[data-testid="object-props-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="object-props-tab-font"]').click()
    await expect(w.locator('[data-testid="text-font-printer-unavailable"]')).toContainText('Windows 驱动端口')
  } finally {
    await launched.close()
  }
})

test('大字号打印机字体不把字体页撑出横向滚动条，示例不超出示例框', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await createLabel(w)
    await w.locator('[data-tool="text"]').click()
    await w.locator('canvas').first().click({ position: { x: 300, y: 280 }, force: true })
    await w.keyboard.press('Alt+Enter')
    await w.locator('[data-testid="object-props-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="object-props-tab-font"]').click()
    await w.locator('[data-testid="text-font-category"]').selectOption('printer')
    const family = w.locator('[data-testid="object-props-font-family"]')
    const options = await family.locator('option').evaluateAll((els) => els.map((e) => (e as HTMLOptionElement).value))
    const font = options.find((value) => /^Font[1-8]$/.test(value)) ?? options.find(Boolean)
    expect(font).toBeTruthy()
    await family.selectOption(font!)
    const size = w.locator('[data-testid="object-props-font-size"]')
    await size.fill('40')
    await size.blur()
    await w.waitForTimeout(400)

    const metrics = await w.evaluate(() => {
      const dialog = document.querySelector('[data-testid="object-props-dialog"]') as HTMLElement
      const content = dialog?.children[1] as HTMLElement | undefined
      const sample = document.querySelector('[data-testid="text-font-sample"]') as HTMLElement | null
      return {
        contentScroll: content?.scrollWidth ?? 0,
        contentClient: content?.clientWidth ?? 0,
        sampleRight: sample?.getBoundingClientRect().right ?? 0,
        contentRight: content?.getBoundingClientRect().right ?? 0
      }
    })
    expect(metrics.contentScroll).toBeLessThanOrEqual(metrics.contentClient)
    expect(metrics.sampleRight).toBeLessThanOrEqual(metrics.contentRight + 1)
  } finally {
    await launched.close()
  }
})

test('格式栏字体下拉最下方按当前打印机列出打印机字体', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await w.locator('[data-testid="toolbar"] button[title="新建标签模版"]').click()
    await w.locator('[data-testid="new-label-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="new-label-install"]').click()
    await expect(w.locator('[data-testid="printer-install-dialog"]')).toBeVisible({ timeout: 10_000 })
    await w.locator('[data-testid="printer-install-row"]').first().click()
    await w.locator('[data-testid="printer-install-submit"]').click()
    await w.locator('[data-testid="printer-install-back"]').click()
    await expect(w.locator('[data-testid="new-label-dialog"]')).toBeVisible({ timeout: 10_000 })
    await w.waitForTimeout(500)
    await w.locator('[data-testid="new-label-printer"]').selectOption({ label: 'Gprinter GPL-N (203 dpi)' })
    await w.locator('[data-testid="new-label-select"]').click()
    await expect(w.locator('[data-testid="toolbar"]')).toBeVisible({ timeout: 10_000 })

    await w.locator('[data-tool="text"]').click()
    await w.locator('canvas').first().click({ position: { x: 300, y: 280 }, force: true })
    await w.waitForTimeout(300)
    const family = w.locator('[data-testid="format-font-family"]')
    const groups = family.locator('optgroup')
    await expect(groups).toHaveCount(1)
    await expect(groups.locator('option', { hasText: 'GP Font 4' })).toHaveCount(1)
    await expect(groups.locator('option', { hasText: 'GP TSS24' })).toHaveCount(1)
    const lastIsPrinterGroup = await family.evaluate((select) => select.lastElementChild?.tagName === 'OPTGROUP')
    expect(lastIsPrinterGroup).toBe(true)

    await family.selectOption('printer:Font4')
    await w.waitForTimeout(300)
    await w.keyboard.press('Alt+Enter')
    await w.locator('[data-testid="object-props-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="object-props-tab-font"]').click()
    await expect(w.locator('[data-testid="text-font-category"]')).toHaveValue('printer')
    await expect(w.locator('[data-testid="object-props-font-family"]')).toHaveValue('Font4')
    await w.locator('[data-testid="object-props-ok"]').click()
  } finally {
    await launched.close()
  }
})

test('字体页提供跨品牌打印机字库并映射模拟显示字体', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await createLabel(w)
    await w.locator('[data-tool="text"]').click()
    await w.locator('canvas').first().click({ position: { x: 300, y: 280 }, force: true })
    await w.keyboard.press('Alt+Enter')
    await w.locator('[data-testid="object-props-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="object-props-tab-font"]').click()

    await w.locator('[data-testid="text-font-category"]').selectOption('printer')
    const family = w.locator('[data-testid="object-props-font-family"]')
    // 中文点阵字库来自跨品牌目录（TSS/TST 是 TSC/GP/XP/ZJ 等固件的常见字库名）。
    await expect(family.locator('option', { hasText: 'TSS24.BF2' })).toHaveCount(1)
    await family.selectOption('TSS24.BF2')
    await expect.poll(() => sampleFontFamily(w)).toContain('宋体')

    // 点阵字库映射到等宽近似字体。
    await family.selectOption('Font4')
    await expect.poll(() => sampleFontFamily(w)).toContain('Courier New')

    // 确认后写进文档，重新打开字体页仍保留所选打印机字库。
    await w.locator('[data-testid="object-props-ok"]').click()
    await expect(w.locator('[data-testid="object-props-dialog"]')).toHaveCount(0, { timeout: 10_000 })
    await w.keyboard.press('Alt+Enter')
    await w.locator('[data-testid="object-props-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="object-props-tab-font"]').click()
    await expect(w.locator('[data-testid="text-font-category"]')).toHaveValue('printer')
    await expect(w.locator('[data-testid="object-props-font-family"]')).toHaveValue('Font4')
  } finally {
    await launched.close()
  }
})

import { test, expect, type Page } from '@playwright/test'
import { launchApp } from './fixtures/electron-app'

/**
 * 现场反馈：文字选了背景色，画布上不显示。
 * 原因是文字默认 backgroundTransparent=true，只改 backgroundColor 会被渲染层忽略；
 * 选背景色时必须同时切换为不透明。
 */

async function createLabel(page: Page): Promise<void> {
  await page.locator('[data-testid="toolbar"] button[title="新建标签模版"]').click()
  await page.locator('[data-testid="new-label-dialog"]').waitFor({ timeout: 10_000 })
  await page.locator('[data-testid="new-label-select"]').click()
  await expect(page.locator('[data-testid="toolbar"]')).toBeVisible({ timeout: 10_000 })
}

async function setColor(page: Page, testId: string, value: string): Promise<void> {
  await page.locator(`[data-testid="${testId}"]`).evaluate((element, next) => {
    const input = element as HTMLInputElement
    // 绕过 React 的 value tracker，否则派发 input 事件不会触发 onChange。
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
    setter?.call(input, next)
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.dispatchEvent(new Event('change', { bubbles: true }))
  }, value)
}

test('文字设置背景色后画布立即显示', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await createLabel(w)
    await w.locator('[data-tool="text"]').click()
    await w.locator('canvas').first().click({ position: { x: 300, y: 300 }, force: true })
    await w.keyboard.press('Alt+Enter')
    await w.locator('[data-testid="object-props-dialog"]').waitFor({ timeout: 10_000 })

    await w.locator('[data-testid="object-props-tab-font"]').click()
    await setColor(w, 'text-font-background', '#ff0000')
    // 选背景色会同时切换为不透明
    await w.locator('[data-testid="object-props-tab-general"]').click()
    await expect(w.locator('[data-testid="obj-background"]')).toHaveValue('opaque')
    await w.locator('[data-testid="object-props-ok"]').click()
    await w.waitForTimeout(500)

    const hasRed = await w.evaluate(() => {
      const el = document.querySelectorAll('canvas')[0] as HTMLCanvasElement
      const ctx = el.getContext('2d')
      if (!ctx) return false
      const data = ctx.getImageData(0, 0, el.width, el.height).data
      for (let i = 0; i < data.length; i += 4) {
        if (data[i] > 200 && data[i + 1] < 80 && data[i + 2] < 80 && data[i + 3] > 100) return true
      }
      return false
    })
    expect(hasRed).toBe(true)
  } finally {
    await launched.close()
  }
})

test('字体示例实时响应字号、样式、缩放、字间距、文字装饰和颜色', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await createLabel(w)
    await w.locator('[data-tool="text"]').click()
    await w.locator('canvas').first().click({ position: { x: 300, y: 300 }, force: true })
    await w.keyboard.press('Alt+Enter')
    const fontTab = w.getByTestId('object-props-tab-font')
    await fontTab.click()
    const sample = w.getByTestId('text-font-sample')
    const glyphs = sample.locator('span')
    const size = w.getByTestId('object-props-font-size')
    const px = () => sample.evaluate(el => parseFloat(getComputedStyle(el).fontSize))
    const width = () => glyphs.evaluate(el => el.getBoundingClientRect().width)
    const original = await px()
    await size.fill('5')
    const small = await px()
    await size.fill('6')
    expect(await px()).toBeGreaterThan(small)
    await size.fill('36')
    const large = await px()
    await size.fill('72')
    expect(await px()).toBeGreaterThan(large)
    await size.press('Escape')
    expect(await px()).toBeCloseTo(original, 2)

    await w.getByTestId('text-font-style').selectOption('boldItalic')
    await expect(sample).toHaveCSS('font-style', 'italic')
    await expect(sample).toHaveCSS('font-weight', '700')
    const before = await width()
    await w.getByTestId('text-font-char-spacing').fill('1')
    await expect.poll(width).toBeGreaterThan(before + 15)
    const spaced = await width()
    const scale = w.getByTestId('text-font-width-scale')
    await scale.fill('')
    await scale.pressSequentially('0.85')
    await expect(scale).toHaveValue('0.85')
    expect(await width()).toBeCloseTo(spaced * 0.85, 1)
    const plain = await glyphs.screenshot()
    await w.getByTestId('text-font-underline').check()
    const underlined = await glyphs.screenshot()
    expect(underlined.equals(plain)).toBe(false)
    await w.getByTestId('text-font-strikeout').check()
    expect((await glyphs.screenshot()).equals(underlined)).toBe(false)
    await expect(glyphs).toHaveCSS('text-decoration-line', 'underline line-through')

    await setColor(w, 'text-font-color-input', '#003366')
    await setColor(w, 'text-font-background', '#ff9900')
    await expect(sample).toHaveCSS('color', 'rgb(0, 51, 102)')
    await expect(sample).toHaveCSS('background-color', 'rgb(255, 153, 0)')
    await w.getByTestId('text-font-reverse').check()
    await expect(sample).toHaveCSS('color', 'rgb(255, 255, 255)')
    await expect(sample).toHaveCSS('background-color', 'rgb(0, 0, 0)')
    await expect(w.getByTestId('text-font-color')).toBeDisabled()
    await w.getByTestId('text-font-reverse').uncheck()
    await expect(sample).toHaveCSS('color', 'rgb(0, 51, 102)')
    await expect(sample).toHaveCSS('background-color', 'rgb(255, 153, 0)')
    await w.getByTestId('object-props-tab-general').click()
    await w.getByTestId('obj-background').selectOption('transparent')
    await fontTab.click()
    await expect(sample).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  } finally {
    await launched.close()
  }
})

test('示例跟随字符模板、撑满宽度、竖排和圆弧排版', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await createLabel(w)
    await w.locator('[data-tool="text"]').click()
    await w.locator('canvas').first().click({ position: { x: 300, y: 300 }, force: true })
    await w.keyboard.press('Alt+Enter')
    const tab = w.getByTestId('object-props-tab-text')
    const font = w.getByTestId('object-props-tab-font')
    const sample = w.getByTestId('text-font-sample')
    await tab.click()
    await w.getByTestId('text-char-template-enabled').check()
    await w.getByTestId('text-char-template').fill('??-??')
    await w.getByTestId('text-align').selectOption('justify')
    await w.getByTestId('text-line-width').fill('50')
    await font.click()
    await expect(sample).toHaveText('12-34')
    await expect.poll(() => sample.evaluate(el => parseFloat(getComputedStyle(el).letterSpacing))).toBeGreaterThan(10)
    await tab.click()
    await w.getByTestId('text-vertical').check()
    await font.click()
    expect(await sample.textContent()).toContain('1\n2\n-\n3\n4')
    await tab.click()
    await w.getByTestId('text-vertical').uncheck()
    await w.getByTestId('text-type-multi').check()
    await w.getByTestId('text-vertical-align').selectOption('bottom')
    await w.getByTestId('text-line-spacing-mode').selectOption('double')
    await font.click()
    await expect(sample).toHaveCSS('align-items', 'end')
    expect(await sample.evaluate(el => {
      const style = getComputedStyle(el)
      return parseFloat(style.lineHeight) / parseFloat(style.fontSize)
    })).toBeCloseTo(2, 2)
    await tab.click()
    await w.getByTestId('text-type-circle').check()
    await font.click()
    const arc = w.getByTestId('text-font-arc')
    await expect(arc.locator('text')).toHaveCount(5)
    const point = () => arc.locator('text').first().getAttribute('transform')
    const first = await point()
    await tab.click()
    await w.getByTestId('text-arc-angle').fill('45')
    await font.click()
    expect(await point()).not.toBe(first)
  } finally {
    await launched.close()
  }
})

test('超大字号和超宽文字等比缩小，示例框宽高固定', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await createLabel(w)
    await w.locator('[data-tool="text"]').click()
    await w.locator('canvas').first().click({ position: { x: 300, y: 300 }, force: true })
    await w.keyboard.press('Alt+Enter')
    await w.getByTestId('object-props-tab-font').click()
    const sample = w.getByTestId('text-font-sample')
    const ratio = w.getByTestId('text-font-preview-ratio')
    const size = w.getByTestId('object-props-font-size')
    const width = w.getByTestId('text-font-width-scale')
    await expect(ratio).toHaveText('100%')
    const initial = await sample.boundingBox()
    const check = async () => {
      const rect = (await sample.boundingBox())!
      const ink = (await w.getByTestId('text-font-artwork').boundingBox())!
      expect(rect.width).toBe(initial!.width)
      expect(rect.height).toBe(initial!.height)
      expect(ink.x).toBeGreaterThanOrEqual(rect.x + 4)
      expect(ink.y).toBeGreaterThanOrEqual(rect.y + 3)
      expect(ink.x + ink.width).toBeLessThanOrEqual(rect.x + rect.width - 4)
      expect(ink.y + ink.height).toBeLessThanOrEqual(rect.y + rect.height - 3)
    }
    await size.fill('180')
    await expect(ratio).not.toHaveText('100%')
    await check()
    await width.fill('6')
    await w.getByTestId('text-font-char-spacing').fill('10')
    await check()
    await width.fill('1')
    await w.getByTestId('text-font-char-spacing').fill('0')
    await size.fill('12')
    await expect(ratio).toHaveText('100%')
    await check()
    await w.getByTestId('object-props-tab-text').click()
    await w.getByTestId('text-type-circle').check()
    await w.getByTestId('object-props-tab-font').click()
    await size.fill('144')
    await expect(ratio).not.toHaveText('100%')
    await check()
  } finally {
    await launched.close()
  }
})

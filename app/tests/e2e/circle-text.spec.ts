import { test, expect } from '@playwright/test'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { launchApp, openFixture } from './fixtures/electron-app'

interface Transform { left: number; top: number; width: number; height: number; scaleX: number; scaleY: number; originX?: string; originY?: string }

/**
 * 文字选择「圆形」：默认弧度为 360° 整圆；自动半径按文字总宽贴合所设弧度，
 * 首尾字符不再重叠，圆环明显变小并居中在对象框中心。
 */
test('圆形文本默认 360 度，圆环紧凑且首尾不重叠', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-circle-'))
  const path = join(dir, 'circle.msdx')
  await writeFile(path, JSON.stringify({
    format: 'maxlabel-msdx', version: 3, app: 'MaxLabel',
    doc: {
      version: 3, name: '圆形文字', widthMm: 100, heightMm: 80,
      objects: [{
        id: 'circle', type: 'text', x: 10, y: 10, w: 25, h: 5, rotation: 0,
        fontFamily: '微软雅黑', fontSize: 4, bold: false, align: 'left', color: '#000000',
        textType: 'single', source: { kind: 'constant', value: '12345678' }
      }]
    }
  }), 'utf8')
  const launched = await launchApp({ MAXLABEL_OPEN_PATH: path })
  const w = launched.window
  try {
    await openFixture(w)
    const row = w.locator('[data-object-id="circle"]')
    await expect(row).toBeVisible({ timeout: 10_000 })
    await row.click()
    await expect(w.locator('[data-active-fabric-selection]')).toBeVisible({ timeout: 10_000 })

    await w.keyboard.press('Alt+Enter')
    await w.locator('[data-testid="object-props-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="object-props-tab-text"]').click()
    await w.locator('[data-testid="text-type-circle"]').check()
    // 切换到圆形时弧度默认就是 360°（整圆）。
    await expect(w.locator('[data-testid="text-arc-extent"]')).toHaveValue('360')
    // 圆形文字属性页不提供水平对齐功能。
    await expect(w.locator('[data-testid="text-align"]')).toHaveCount(0)
    await w.locator('[data-testid="object-props-ok"]').click()
    await w.locator('[data-testid="object-props-dialog"]').waitFor({ state: 'hidden', timeout: 10_000 })
    await w.waitForTimeout(500)

    const raw = await w.locator('[data-active-fabric-transform]').first().getAttribute('data-active-fabric-transform')
    const tr = JSON.parse(raw ?? '{}') as Transform
    // 圆环是包围盒近似正方形，居中在对象框中心（(10+12.5, 10+2.5) → (225, 125) 场景像素）。
    expect(Math.abs(tr.width - tr.height)).toBeLessThan(4)
    expect(tr.width).toBeGreaterThan(80)
    // 自动半径按文字宽度贴合，不再按旧对象框宽 25mm/2 撑成大圆（旧尺寸约 300px）。
    expect(tr.width).toBeLessThan(200)
    expect(Math.abs(tr.left - 225)).toBeLessThan(2)
    expect(Math.abs(tr.top - 125)).toBeLessThan(2)
    expect(tr.originX).toBe('center')
    expect(tr.originY).toBe('center')

    // 默认弧度已落文档：重新打开属性页仍显示 360。
    await w.keyboard.press('Alt+Enter')
    await w.locator('[data-testid="object-props-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="object-props-tab-text"]').click()
    await expect(w.locator('[data-testid="text-arc-extent"]')).toHaveValue('360')
    await expect(w.locator('[data-testid="text-align"]')).toHaveCount(0)
    // 切回单行后水平对齐恢复显示。
    await w.locator('[data-testid="text-type-single"]').check()
    await expect(w.locator('[data-testid="text-align"]')).toBeVisible()
    await w.locator('[data-testid="object-props-cancel"]').click()
  } finally {
    await launched.close()
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
})

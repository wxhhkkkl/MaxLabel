import { test, expect } from '@playwright/test'
import { launchApp } from './fixtures/electron-app'

test('creates a label from the default sheet format and shows preview annotations', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await w.locator('[data-testid="toolbar"] button[title="新建标签模版"]').click()
    await w.locator('[data-testid="new-label-dialog"]').waitFor({ timeout: 10_000 })

    // 020：品牌 / 标签名称下拉已去掉，改为「介质单选 + 参数区」
    await expect(w.locator('[data-testid="new-label-brand"]')).toHaveCount(0)
    await expect(w.locator('[data-testid="new-label-format"]')).toHaveCount(0)
    // 启动预取缓存后，默认会选中本机第一台可用打印机；本机若有标签机会直接落到卷筒。
    // 这条用例专门验证平张目录，显式选平张，避免依赖本机打印机顺序。
    // 本机首台是页式打印机时，对话框打开即已是平张、check() 不会触发 onChange，
    // 会沿用系统默认标签尺寸（40×30）；先切到卷筒再切回平张，验证平张目录默认值。
    if (await w.locator('[data-testid="new-label-media-sheet"]').isChecked()) {
      await w.locator('[data-testid="new-label-media-roll"]').check()
    }
    await w.locator('[data-testid="new-label-media-sheet"]').check()
    await expect(w.locator('[data-testid="new-label-media-sheet"]')).toBeChecked()
    await expect(w.locator('[data-testid="new-label-param-width"]')).toHaveValue('100')
    await expect(w.locator('[data-testid="new-label-param-height"]')).toHaveValue('70')
    // 平张不再提供「每盒页数」。
    await expect(w.locator('[data-testid="new-label-param-pages"]')).toHaveCount(0)

    // 默认平张格式的预览与标注
    await expect(w.locator('[data-testid="new-label-preview-number"]')).toHaveCount(8)
    const previewText = (await w.locator('[data-testid="new-label-preview"] svg').textContent()) ?? ''
    expect(previewText).toContain('100mm')
    expect(previewText).toContain('70mm')
    await expect(w.locator('[data-testid="new-label-sheet-info"]')).toContainText('210')

    // 2026-11-02 收敛：图例改「设置参数」，去掉打印机提示 / 底部提示 / 帮助按钮；
    // 纸宽与标签数值移到示意图右侧（不再是图下方居中）
    // 「设置参数」外框已去掉，只保留 标签 / 行列 / 间距 三栏
    await expect(w.locator('[data-testid="new-label-choose-group"] > legend')).toHaveCount(0)
    // 「标签类型」下拉已隐藏
    await expect(w.locator('[data-testid="new-label-type"]')).toHaveCount(0)
    // 参数按「标签 / 行列 / 间距 / 形状」四栏分组（形状与参数同一行）
    await expect(w.locator('[data-testid="new-label-params"] legend')).toHaveText(['标签', '行列', '间距', '形状'])
    // 底部只保留高亮的「选择」，自定义/取消按钮已去掉
    await expect(w.locator('[data-testid="new-label-custom"]')).toHaveCount(0)
    await expect(w.locator('[data-testid="new-label-cancel"]')).toHaveCount(0)
    const selectButton = w.locator('[data-testid="new-label-select"]')
    await expect(selectButton).toHaveCSS('background-color', 'rgb(46, 110, 147)')
    const pickerButton = w.locator('[data-testid="new-label-format-picker"]')
    await expect(pickerButton).toHaveCSS('border-top-color', 'rgb(46, 110, 147)')
    // 主界面只保留形状；打印顺序（平张）/孔洞（卷筒）与页面设置收进「高级设置」
    await expect(w.locator('[data-testid="new-label-shape"]')).toBeVisible()
    await expect(w.locator('[data-testid="new-label-hole"]')).toHaveCount(0)
    await expect(w.locator('[data-testid="new-label-advanced-toggle"]')).toContainText('高级设置')
    await expect(w.locator('[data-testid="new-label-advanced-toggle"]')).toHaveAttribute('aria-expanded', 'false')
    await expect(w.locator('[data-testid="new-label-page-width"]')).toHaveCount(0)
    await w.locator('[data-testid="new-label-advanced-toggle"]').click()
    await expect(w.locator('[data-testid="new-label-advanced-toggle"]')).toHaveAttribute('aria-expanded', 'true')
    await expect(w.locator('[data-testid="new-label-start-pos"]')).toBeVisible()
    await expect(w.locator('[data-testid="new-label-print-order"]')).toBeVisible()
    await expect(w.locator('[data-testid="new-label-page-width"]')).toHaveValue('210')
    await expect(w.locator('[data-testid="new-label-page-height"]')).toHaveValue('297')
    await expect(w.locator('[data-testid="new-label-page-left"]')).toHaveValue('4')
    await expect(w.locator('[data-testid="new-label-page-top"]')).toHaveValue('5.5')
    await expect(w.locator('[data-testid="new-label-page-color"]')).toBeVisible()
    await expect(w.locator('[data-testid="new-label-printer-impact"]')).toHaveCount(0)
    await expect(w.locator('[data-testid="new-label-hint"]')).toHaveCount(0)
    await expect(w.locator('[data-testid="new-label-help"]')).toHaveCount(0)
    const previewBox = await w.locator('[data-testid="new-label-preview"]').boundingBox()
    const sheetInfoBox = await w.locator('[data-testid="new-label-sheet-info"]').boundingBox()
    const labelInfoBox = await w.locator('[data-testid="new-label-label-info"]').boundingBox()
    expect(sheetInfoBox!.x).toBeGreaterThanOrEqual(previewBox!.x + previewBox!.width)
    expect(labelInfoBox!.x).toBeGreaterThanOrEqual(previewBox!.x + previewBox!.width)

    await w.locator('[data-testid="new-label-select"]').click()
    await expect(w.locator('[data-testid="toolbar"]')).toBeVisible({ timeout: 10_000 })
    // 平张（盒装）仍是单标签编辑视图：不铺同页的其它格
    await expect(w.locator('[data-testid="paper-outline-neighbor"]')).toHaveCount(0)
    const spec = w.locator('[data-testid="status-label-spec"]')
    await expect(spec).toContainText('100mm x 70mm')
    await expect(spec).toContainText('8枚/页')
    await expect(spec).toContainText('20页/盒')
  } finally {
    await launched.close()
  }
})

test('新建标签页的打印机列表可以手动刷新', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await w.locator('[data-testid="toolbar"] button[title="新建标签模版"]').click()
    await w.locator('[data-testid="new-label-dialog"]').waitFor({ timeout: 10_000 })
    const refresh = w.locator('[data-testid="new-label-printer-refresh"]')
    await expect(refresh).toBeVisible()
    await expect(refresh).toBeEnabled()
    await refresh.click()
    // 刷新只是重新枚举，不阻塞对话框；刷新后仍能正常选择
    await expect(w.locator('[data-testid="new-label-printer"]')).toBeEnabled()
    await w.locator('[data-testid="new-label-select"]').click()
    await expect(w.locator('[data-testid="toolbar"]')).toBeVisible({ timeout: 10_000 })
  } finally {
    await launched.close()
  }
})

test('安装按钮在打印机设置前面；软件安装的打印机打开应用设置且不再选择打印机', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await w.locator('[data-testid="toolbar"] button[title="新建标签模版"]').click()
    await w.locator('[data-testid="new-label-dialog"]').waitFor({ timeout: 10_000 })

    const installButton = w.locator('[data-testid="new-label-install"]')
    const settingsButton = w.locator('[data-testid="new-label-printer-settings"]')
    await expect(installButton).toHaveText('安装')
    await expect(settingsButton).toHaveText('打印机设置')
    const installBox = await installButton.boundingBox()
    const settingsBox = await settingsButton.boundingBox()
    expect(installBox!.x).toBeLessThan(settingsBox!.x)

    // 安装一台 MaxLabel 内置驱动打印机，安装后回到新建标签并选中它
    await installButton.click()
    await w.locator('[data-testid="printer-install-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="printer-install-row"]').first().click()
    await w.locator('[data-testid="printer-install-submit"]').click()
    // 安装会异步写默认打印机偏好；等状态写回再返回
    await expect(w.locator('[data-testid="printer-install-row-status"]').first()).toContainText('已安装', { timeout: 10_000 })
    await w.waitForTimeout(300)
    await w.locator('[data-testid="printer-install-back"]').click()
    await w.locator('[data-testid="new-label-dialog"]').waitFor({ timeout: 10_000 })

    // 选中的是软件安装的打印机 → 打开应用内设置，且设置页不再提供打印机选择
    await settingsButton.click()
    await w.locator('[data-testid="printer-settings-dialog"]').waitFor({ timeout: 10_000 })
    await expect(w.locator('[data-testid="printer-pref-name"]')).toHaveCount(0)
    await expect(w.locator('[data-testid="printer-pref-current"]')).toBeVisible()
    await w.locator('[data-testid="printer-settings-cancel"]').click()
    await w.locator('[data-testid="new-label-dialog"]').waitFor({ timeout: 10_000 })
  } finally {
    await launched.close()
  }
})

test('卷筒双列格式：查询清单里挑中后预览画出两格', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await w.locator('[data-testid="toolbar"] button[title="新建标签模版"]').click()
    await w.locator('[data-testid="new-label-dialog"]').waitFor({ timeout: 10_000 })

    await w.locator('[data-testid="new-label-media-roll"]').check()
    await w.locator('[data-testid="new-label-format-picker"]').click()
    await w.locator('[data-testid="format-picker-dialog"]').waitFor({ timeout: 5_000 })
    await w.locator('[data-testid="format-picker-search"]').fill('604003')
    await w.locator('[data-testid="format-picker-row-604003"]').click()

    await expect(w.locator('[data-testid="new-label-param-width"]')).toHaveValue('40')
    await expect(w.locator('[data-testid="new-label-param-cols"]')).toHaveValue('2')
    await expect(w.locator('[data-testid="new-label-preview-number"]')).toHaveCount(2)
    // 两列各上下露一截相邻标签，示意卷筒连续走纸
    await expect(w.locator('[data-testid="new-label-roll-label"]')).toHaveCount(2)
    await expect(w.locator('[data-testid="new-label-roll-slice"]')).toHaveCount(4)
  } finally {
    await launched.close()
  }
})

test('高级设置集中孔洞与页面设置', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await w.locator('[data-testid="toolbar"] button[title="新建标签模版"]').click()
    await w.locator('[data-testid="new-label-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="new-label-media-roll"]').check()

    // 主界面不再直接露出孔洞，改为收进折叠的「高级设置」
    await expect(w.locator('[data-testid="new-label-hole"]')).toHaveCount(0)
    const toggle = w.locator('[data-testid="new-label-advanced-toggle"]')
    await expect(toggle).toContainText('高级设置')
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-expanded', 'true')
    await expect(w.locator('[data-testid="new-label-hole"]')).toBeVisible()
    // 左空/上空在卷筒与平张下都显示（纸宽/纸张尺寸按介质二选一）
    await expect(w.locator('[data-testid="new-label-page-left"]')).toBeVisible()
    await expect(w.locator('[data-testid="new-label-offset-x"]')).toBeVisible()
    await expect(w.locator('[data-testid="new-label-offset-y"]')).toBeVisible()
  } finally {
    await launched.close()
  }
})

test('平张高级设置用打印顺序替代孔洞，并去掉每盒页数', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await w.locator('[data-testid="toolbar"] button[title="新建标签模版"]').click()
    const dialog = w.locator('[data-testid="new-label-dialog"]')
    await dialog.waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="new-label-media-sheet"]').check()

    // 平张不再提供「每盒页数」。
    await expect(w.locator('[data-testid="new-label-param-pages"]')).toHaveCount(0)
    await w.locator('[data-testid="new-label-advanced-toggle"]').click()
    // 孔洞只给卷筒；平张在同一位置提供打印顺序。
    await expect(w.locator('[data-testid="new-label-hole"]')).toHaveCount(0)
    const start = w.locator('[data-testid="new-label-start-pos"]')
    const order = w.locator('[data-testid="new-label-print-order"]')
    await expect(start).toHaveValue('tl')
    await expect(order).toHaveValue('row')
    // 文案「首选方向」改为「方向」。
    await expect(order).toHaveAttribute('aria-label', '方向(W):')
    // 起始位置与方向必须排在同一行。
    const startBox = await start.boundingBox()
    const orderBox = await order.boundingBox()
    expect(Math.abs((startBox?.y ?? 0) - (orderBox?.y ?? 0))).toBeLessThan(4)

    // 序号跟随打印顺序：右下角开始、垂直方向 → 左上角是最后一个号。
    await start.selectOption('br')
    await order.selectOption('col')
    const numbers = w.locator('[data-testid="new-label-preview-number"]')
    await expect(numbers).toHaveCount(8)
    await expect(numbers.first()).toHaveText('8')
    await expect(numbers.last()).toHaveText('1')

    // 确认后写进文档，重新打开「标签格式设置」仍保留。
    await w.locator('[data-testid="new-label-select"]').click()
    await expect(dialog).toHaveCount(0, { timeout: 10_000 })
    await w.locator('[data-testid="toolbar"] button[title="标签格式设置"]').click()
    await w.locator('[data-testid="new-label-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="new-label-advanced-toggle"]').click()
    await expect(w.locator('[data-testid="new-label-start-pos"]')).toHaveValue('br')
    await expect(w.locator('[data-testid="new-label-print-order"]')).toHaveValue('col')
  } finally {
    await launched.close()
  }
})

test('A5 纸张小于标签网格时预览仍显示完整', async () => {
  const launched = await launchApp({}, { seedOptions: { showOutsideLabel: false, defaultLabelW: 100, defaultLabelH: 70 } })
  const w = launched.window
  try {
    await w.locator('[data-testid="toolbar"] button[title="新建标签模版"]').click()
    await w.locator('[data-testid="new-label-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="new-label-media-sheet"]').check()
    await w.locator('[data-testid="new-label-advanced-toggle"]').click()
    await w.locator('[data-testid="new-label-page-preset"]').selectOption('a5')

    const paper = w.locator('[data-testid="new-label-preview-paper"]')
    await expect(paper).toHaveAttribute('data-paper-width-mm', '148')
    await expect(paper).toHaveAttribute('data-paper-height-mm', '210')
    // 默认平张格式是 100×70 × 2 列 4 行（含间距 286mm 高），比 A5 高；
    // 预览的 viewBox 仍要覆盖整版，否则第 4 行会被裁掉。
    const numbers = w.locator('[data-testid="new-label-preview-number"]')
    await expect(numbers).toHaveCount(8)
    const viewBox = (await w.locator('[data-testid="new-label-preview"] svg').getAttribute('viewBox')) ?? ''
    const viewHeight = Number(viewBox.split(' ')[3])
    expect(viewHeight).toBeGreaterThan(286)
    expect(Number(await numbers.last().getAttribute('y'))).toBeLessThan(viewHeight)
  } finally {
    await launched.close()
  }
})

test('数字输入可以清空，允许负数的字段可以逐键输入负号和小数', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await w.locator('[data-testid="toolbar"] button[title="新建标签模版"]').click()
    await w.locator('[data-testid="new-label-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="new-label-advanced-toggle"]').click()
    const offsetX = w.locator('[data-testid="new-label-offset-x"]')
    await expect(offsetX).toHaveValue('0')

    await offsetX.focus()
    await offsetX.press('Control+A')
    await offsetX.press('Backspace')
    await expect(offsetX).toHaveValue('')
    await offsetX.pressSequentially('-1.5', { delay: 40 })
    await expect(offsetX).toHaveValue('-1.5')
  } finally {
    await launched.close()
  }
})

test('标签格式设置切回无孔洞后清除画布挖空并正确回读', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    const dialog = w.getByTestId('new-label-dialog')
    const hole = w.getByTestId('new-label-hole')
    const confirm = async () => {
      await w.getByTestId('new-label-select').click()
      await expect(dialog).toHaveCount(0)
    }
    const openFormat = async () => {
      await w.getByTestId('toolbar').locator('button[title="标签格式设置"]').click()
      await w.getByTestId('new-label-advanced-toggle').click()
    }
    await w.getByTestId('toolbar').locator('button[title="新建标签模版"]').click()
    await w.getByTestId('new-label-media-roll').check()
    await confirm()
    const outline = w.getByTestId('paper-clip-shape')
    for (const shape of ['circle', 'rectangle']) {
      await openFormat()
      await expect(hole).toHaveValue('none')
      await hole.selectOption(shape)
      await w.getByTestId('new-label-hole-size').fill('6')
      await confirm()
      await expect(outline).toHaveAttribute('d', /Z M /)
      await openFormat()
      await expect(hole).toHaveValue(shape)
      await hole.selectOption('none')
      await confirm()
      await expect(outline).toHaveAttribute('d', /^M [^M]+$/)
    }
    await openFormat()
    await expect(hole).toHaveValue('none')
    await expect(w.getByTestId('new-label-hole-size')).toBeDisabled()
  } finally {
    await launched.close()
  }
})

test('打印位置微调写入文档并回读', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await w.locator('[data-testid="toolbar"] button[title="新建标签模版"]').click()
    await w.locator('[data-testid="new-label-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="new-label-advanced-toggle"]').click()
    await w.locator('[data-testid="new-label-offset-x"]').fill('1.5')
    await w.locator('[data-testid="new-label-offset-y"]').fill('-0.5')
    await w.locator('[data-testid="new-label-select"]').click()
    await expect(w.locator('[data-testid="new-label-dialog"]')).toHaveCount(0, { timeout: 10_000 })

    // 重开「标签格式设置」，偏移应来自文档布局
    await w.locator('canvas').first().dblclick({ position: { x: 500, y: 300 }, force: true })
    const dialog = w.locator('[data-testid="new-label-dialog"]')
    await expect(dialog).toBeVisible({ timeout: 10_000 })
    await w.locator('[data-testid="new-label-advanced-toggle"]').click()
    await expect(w.locator('[data-testid="new-label-offset-x"]')).toHaveValue('1.5')
    await expect(w.locator('[data-testid="new-label-offset-y"]')).toHaveValue('-0.5')
  } finally {
    await launched.close()
  }
})

test('平张默认 A4 纸张，标签尺寸变化不改变纸张', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await w.locator('[data-testid="toolbar"] button[title="新建标签模版"]').click()
    await w.locator('[data-testid="new-label-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="new-label-media-sheet"]').check()
    await w.locator('[data-testid="new-label-advanced-toggle"]').click()

    await expect(w.locator('[data-testid="new-label-page-preset"]')).toHaveValue('a4')
    await expect(w.locator('[data-testid="new-label-page-width"]')).toHaveValue('210')
    await expect(w.locator('[data-testid="new-label-page-height"]')).toHaveValue('297')
    const paper = w.locator('[data-testid="new-label-preview-paper"]')
    await expect(paper).toHaveAttribute('data-paper-width-mm', '210')
    await expect(paper).toHaveAttribute('data-paper-height-mm', '297')

    // 改标签尺寸只影响标签，不把纸张一起撑大（标签参数只在自定义模式下可编辑）
    await w.locator('[data-testid="new-label-spec-mode"]').selectOption('custom')
    await w.locator('[data-testid="new-label-param-width"]').fill('80')
    await w.locator('[data-testid="new-label-param-height"]').fill('50')
    await expect(w.locator('[data-testid="new-label-page-width"]')).toHaveValue('210')
    await expect(w.locator('[data-testid="new-label-page-height"]')).toHaveValue('297')
    await expect(paper).toHaveAttribute('data-paper-width-mm', '210')
    await expect(paper).toHaveAttribute('data-paper-height-mm', '297')
  } finally {
    await launched.close()
  }
})

test('卷筒纸张自动随行列变化', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await w.locator('[data-testid="toolbar"] button[title="新建标签模版"]').click()
    await w.locator('[data-testid="new-label-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="new-label-media-roll"]').check()
    await w.locator('[data-testid="new-label-advanced-toggle"]').click()

    const auto = w.locator('[data-testid="new-label-page-auto-size"]')
    const before = await auto.textContent()
    await w.locator('[data-testid="new-label-spec-mode"]').selectOption('custom')
    await w.locator('[data-testid="new-label-param-cols"]').fill('3')
    await expect.poll(() => auto.textContent()).not.toBe(before)
    // 40×3 + 2×3mm 列距 + 2×1mm 左空 = 128
    await expect(auto).toContainText('128')
    await expect(w.locator('[data-testid="new-label-preview-paper"]'))
      .toHaveAttribute('data-paper-width-mm', '128')
  } finally {
    await launched.close()
  }
})

test('卷筒默认规格：高级热敏纸标签 40×30 双列', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await w.locator('[data-testid="toolbar"] button[title="新建标签模版"]').click()
    await w.locator('[data-testid="new-label-dialog"]').waitFor({ timeout: 10_000 })

    await w.locator('[data-testid="new-label-media-roll"]').check()
    // 类型下拉隐藏后，默认仍落在「高级热敏纸标签」的第一条（见「当前规格」）
    await expect(w.locator('[data-testid="new-label-spec-name"]')).toContainText('40mm x 30mm')
    await expect(w.locator('[data-testid="new-label-param-width"]')).toHaveValue('40')
    await expect(w.locator('[data-testid="new-label-param-height"]')).toHaveValue('30')
    await expect(w.locator('[data-testid="new-label-param-cols"]')).toHaveValue('2')
    // 标签间距默认 3mm（列距 / 行距）
    await expect(w.locator('[data-testid="new-label-param-col-gap"]')).toHaveValue('3')
    await expect(w.locator('[data-testid="new-label-param-row-gap"]')).toHaveValue('3')
    // 纸宽 = 40×2 + 3mm 间距 + 2×左空(1mm) = 85
    await expect(w.locator('[data-testid="new-label-sheet-info"]')).toContainText('85')
    // 页面设置展开后：左空默认 1mm
    await w.locator('[data-testid="new-label-advanced-toggle"]').click()
    await expect(w.locator('[data-testid="new-label-page-left"]')).toHaveValue('1')
  } finally {
    await launched.close()
  }
})

test('选择规格只提供常见品牌标签和用户自定义标签', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await w.locator('[data-testid="toolbar"] button[title="新建标签模版"]').click()
    const dialog = w.locator('[data-testid="new-label-dialog"]')
    await dialog.waitFor({ timeout: 10_000 })

    const mode = w.locator('[data-testid="new-label-spec-mode"]')
    await expect(mode).toHaveValue('brand')
    await expect(mode.locator('option')).toHaveCount(2)
    await expect(mode.locator('option').nth(0)).toHaveText('常见品牌标签')
    await expect(mode.locator('option').nth(1)).toHaveText('用户自定义标签')
    // 介质类型下面改为四列：标签 / 行列 / 间距 / 形状
    expect(await w.locator('[data-testid="new-label-params"] > fieldset').count()).toBe(4)
    const picker = w.locator('[data-testid="new-label-format-picker"]')
    await expect(picker).toBeVisible()
    // 文案改为「选择规格」，但按钮尺寸保持原样（不随文案缩短而变小）。
    await expect(picker).toHaveText('选择规格')
    const pickerBox = await picker.boundingBox()
    expect(pickerBox?.width).toBeCloseTo(111, 0)
    expect(pickerBox?.height).toBeCloseTo(30, 0)
    await expect(w.locator('[data-testid="new-label-spec-name"]')).toBeVisible()
    const buyBox = await w.locator('[data-testid="new-label-buy"]').boundingBox()
    // 「去购买」不能被挤成两行。
    expect(buyBox?.height).toBeLessThan(32)

    await mode.selectOption('custom')
    await expect(w.locator('[data-testid="new-label-custom"]')).toBeVisible()
    await dialog.locator('button[aria-label="关闭"]').click()
    await expect(dialog).toHaveCount(0)

    await w.locator('[data-testid="toolbar"] button[title="新建标签模版"]').click()
    await expect(w.locator('[data-testid="new-label-spec-mode"]')).toHaveValue('custom')
  } finally {
    await launched.close()
  }
})

test('用户自定义标签在保存按钮后面提供去定制入口并打开商城定制页', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await w.locator('[data-testid="toolbar"] button[title="新建标签模版"]').click()
    await w.locator('[data-testid="new-label-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="new-label-spec-mode"]').selectOption('custom')

    const row = w.locator('[data-testid="new-label-custom"]')
    await expect(row.locator('button')).toHaveCount(2)
    await expect(row.locator('button').nth(0)).toHaveAttribute('data-testid', 'new-label-save-custom')
    const customize = row.locator('button').nth(1)
    await expect(customize).toHaveAttribute('data-testid', 'new-label-custom-buy')
    await expect(customize).toContainText('去定制')

    await customize.click()
    await expect.poll(async () => {
      const urls = await launched.app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows().map((win) => win.webContents.getURL())
      )
      return urls.some((url) => url.endsWith('/customization'))
    }).toBe(true)
  } finally {
    await launched.close()
  }
})

test('用户自定义标签保存到本机模板库', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await w.locator('[data-testid="toolbar"] button[title="新建标签模版"]').click()
    await w.locator('[data-testid="new-label-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="new-label-spec-mode"]').selectOption('custom')
    await w.locator('[data-testid="new-label-param-width"]').fill('70')
    await w.locator('[data-testid="new-label-param-height"]').fill('50')
    await w.locator('[data-testid="new-label-save-custom"]').click()
    await expect(w.locator('[data-testid="new-label-save-dialog"]')).toBeVisible({ timeout: 10_000 })
    await w.locator('[data-testid="new-label-custom-name"]').fill('E2E自定义格式')
    await w.locator('[data-testid="new-label-save-confirm"]').click()
    await expect(w.locator('[data-testid="new-label-custom-msg"]')).toContainText('已保存到本机模板库', { timeout: 10_000 })

    // 已有自定义标签会出现在下拉里；改乱当前尺寸后选回它应恢复 70×50
    const customSelect = w.locator('[data-testid="new-label-custom-select"]')
    await expect(customSelect).toBeVisible()
    await w.locator('[data-testid="new-label-param-width"]').fill('30')
    await customSelect.selectOption({ label: 'E2E自定义格式' })
    await expect(w.locator('[data-testid="new-label-param-width"]')).toHaveValue('70')
    await expect(w.locator('[data-testid="new-label-param-height"]')).toHaveValue('50')
  } finally {
    await launched.close()
  }
})

test('自定义模板属于其他介质时自动切换介质', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await w.evaluate(async () => {
      await window.maxlabel.saveTemplateToLib('E2E卷筒自定义', JSON.stringify({
        version: 2,
        name: 'E2E卷筒自定义',
        widthMm: 60,
        heightMm: 40,
        customFormat: true,
        objects: [],
        layout: {
          rows: 1, cols: 1, rowGapMm: 0, colGapMm: 0, shape: 'rect', labelColor: '#ffffff',
          mediaType: 0, pageWidthMm: 61, pageHeightMm: 40, pageLeftMm: 0, pageTopMm: 0, offsetXMm: 0, offsetYMm: 0
        }
      }))
    })

    await w.locator('[data-testid="toolbar"] button[title="新建标签模版"]').click()
    await w.locator('[data-testid="new-label-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="new-label-media-sheet"]').check()
    await w.locator('[data-testid="new-label-spec-mode"]').selectOption('custom')
    const customSelect = w.locator('[data-testid="new-label-custom-select"]')
    await expect(customSelect).toBeEnabled({ timeout: 10_000 })
    await customSelect.selectOption({ label: 'E2E卷筒自定义' })

    // 模板属于卷筒介质：直接切到卷筒并套用尺寸，不再提示「请先切换介质类型」。
    await expect(w.locator('[data-testid="new-label-media-roll"]')).toBeChecked()
    await expect(w.locator('[data-testid="new-label-param-width"]')).toHaveValue('60')
    await expect(w.locator('[data-testid="new-label-param-height"]')).toHaveValue('40')
    await expect(w.locator('[data-testid="new-label-custom-msg"]')).toHaveCount(0)
  } finally {
    await launched.close()
  }
})

test('自定义标签下拉列出以往保存的自定义格式', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    // 模拟历史版本保存过的空标签设置：既没有 customFormat 也没有 formatKind，只有 0 个对象。
    await w.evaluate(async () => {
      await window.maxlabel.saveTemplateToLib('旧空格式', JSON.stringify({
        version: 2,
        name: '旧空格式',
        widthMm: 66,
        heightMm: 44,
        objects: [],
        layout: {
          rows: 1, cols: 1, rowGapMm: 3, colGapMm: 3, shape: 'roundRect', labelColor: '#ffffff',
          mediaType: 0, pageWidthMm: 68, pageHeightMm: 44, pageLeftMm: 1, pageTopMm: 0, offsetXMm: 0, offsetYMm: 0
        }
      }))
    })

    await w.locator('[data-testid="toolbar"] button[title="新建标签模版"]').click()
    await w.locator('[data-testid="new-label-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="new-label-spec-mode"]').selectOption('custom')
    const customSelect = w.locator('[data-testid="new-label-custom-select"]')
    await expect(customSelect).toBeEnabled({ timeout: 10_000 })
    await customSelect.selectOption({ label: '旧空格式' })
    await expect(w.locator('[data-testid="new-label-param-width"]')).toHaveValue('66')
    await expect(w.locator('[data-testid="new-label-param-height"]')).toHaveValue('44')
  } finally {
    await launched.close()
  }
})

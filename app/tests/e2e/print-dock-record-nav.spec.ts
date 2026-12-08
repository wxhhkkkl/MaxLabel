import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, expect } from '@playwright/test'
import { launchApp, openFixture } from './fixtures/electron-app'

test('右侧打印面板显示数据库位置，并可前后浏览和直接跳转', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-record-nav-'))
  const path = join(dir, 'record-nav.msdx')
  await writeFile(path, JSON.stringify({
    format: 'maxlabel-msdx',
    version: 2,
    app: 'MaxLabel',
    doc: {
      version: 2,
      name: '数据库导航',
      widthMm: 60,
      heightMm: 40,
      datasets: {
        数据: { name: '数据', columns: ['名称'], rows: [['甲'], ['乙'], ['丙'], ['丁']] }
      },
      objects: [{
        id: 'text-1', type: 'text', x: 4, y: 4, w: 40, h: 6, rotation: 0,
        fontFamily: 'Arial', fontSize: 4, bold: false, align: 'left', color: '#000000',
        source: { kind: 'database', dataset: '数据', field: '名称', recordOffset: 0 }
      }]
    }
  }), 'utf8')
  const launched = await launchApp({ MAXLABEL_OPEN_PATH: path })
  const w = launched.window
  try {
    await openFixture(w)
    const position = w.locator('[data-testid="print-record-position"]')
    await expect(position).toHaveText('[ 1 / 4 ]')

    // 导航按钮/输入框在同一行，位置单独一行，避免窄面板里换行。
    const navBoxes = await Promise.all(
      ['first', 'prev', 'input', 'goto', 'next', 'last']
        .map((name) => w.locator(`[data-testid="print-record-${name}"]`).boundingBox())
    )
    const top = navBoxes.map((box) => Math.round(box?.y ?? -1))
    expect(new Set(top).size).toBe(1)
    const positionBox = await position.boundingBox()
    expect(positionBox!.y).toBeLessThan(navBoxes[0]!.y)

    await w.locator('[data-testid="print-record-next"]').click()
    await expect(position).toHaveText('[ 2 / 4 ]')
    await w.locator('[data-testid="print-record-last"]').click()
    await expect(position).toHaveText('[ 4 / 4 ]')
    await w.locator('[data-testid="print-record-prev"]').click()
    await expect(position).toHaveText('[ 3 / 4 ]')
    await w.locator('[data-testid="print-record-first"]').click()
    await expect(position).toHaveText('[ 1 / 4 ]')

    const input = w.locator('[data-testid="print-record-input"]')
    await input.fill('3')
    await input.press('Enter')
    await expect(position).toHaveText('[ 3 / 4 ]')
  } finally {
    await launched.close()
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
})

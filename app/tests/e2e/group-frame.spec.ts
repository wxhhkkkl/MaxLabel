import { test, expect, type Page } from '@playwright/test'
import { launchApp, openFixture } from './fixtures/electron-app'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

type Box = { id: string; left: number; top: number; width: number; height: number }
type Snapshot = { ids: string[]; boxes: Box[] }
type FixtureObject = ReturnType<typeof text>

async function snapshot(page: Page): Promise<Snapshot> {
  const raw = await page.evaluate(() =>
    document.querySelector('[data-active-fabric-selection]')?.getAttribute('data-active-fabric-selection') ?? null
  )
  return raw ? (JSON.parse(raw) as Snapshot) : { ids: [], boxes: [] }
}

const text = (id: string, value: string, x: number, y: number, w: number, h: number) => ({
  id,
  type: 'text',
  x,
  y,
  w,
  h,
  rotation: 0,
  fontFamily: 'Arial',
  fontSize: 12,
  bold: false,
  align: 'left',
  color: '#000000',
  textType: 'single',
  source: { kind: 'constant', value }
})

/**
 * 打开两个文字对象、全选并组合，返回组合前成员和组合后的组框。
 * Fabric 的组缓存按组框尺寸开画布，组框没有覆盖到的字形会被裁掉。
 */
async function groupAndMeasure(name: string, objects: FixtureObject[]): Promise<{ members: Box[]; group: Box }> {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-group-frame-'))
  const path = join(dir, `${name}.msdx`)
  await writeFile(path, JSON.stringify({
    format: 'maxlabel-msdx',
    version: 2,
    app: 'MaxLabel',
    doc: { version: 2, name, widthMm: 100, heightMm: 60, objects }
  }), 'utf8')

  const launched = await launchApp({ MAXLABEL_OPEN_PATH: path })
  const w = launched.window
  try {
    await openFixture(w)
    await expect(w.locator('[data-testid="layer-object-row"]')).toHaveCount(objects.length, { timeout: 10_000 })

    await w.keyboard.press('Control+A')
    await expect.poll(async () => (await snapshot(w)).ids.length).toBe(objects.length)
    const members = (await snapshot(w)).boxes
    expect(members).toHaveLength(objects.length)

    await w.locator('[title="组合（将选中的多个对象组合为一个整体）"]').click()
    await expect.poll(async () => (await snapshot(w)).ids.length).toBe(1)
    const group = (await snapshot(w)).boxes[0]
    if (!group) throw new Error('missing group box')
    return { members, group }
  } finally {
    await launched.close()
    await rm(dir, { recursive: true, force: true })
  }
}

function expectCovers(members: Box[], group: Box): void {
  const left = Math.min(...members.map((box) => box.left))
  const top = Math.min(...members.map((box) => box.top))
  const right = Math.max(...members.map((box) => box.left + box.width))
  const bottom = Math.max(...members.map((box) => box.top + box.height))
  expect(group.left).toBeLessThanOrEqual(left + 1)
  expect(group.top).toBeLessThanOrEqual(top + 1)
  expect(group.left + group.width).toBeGreaterThanOrEqual(right - 1)
  expect(group.top + group.height).toBeGreaterThanOrEqual(bottom - 1)
}

/** 成员模型框比字形大时，组框按模型并集显示，不能被 Fabric 测出的窄框裁掉左半边。 */
test('group frame covers members whose model frames are larger than their glyphs', async () => {
  const { members, group } = await groupAndMeasure('wide-frames', [
    text('t1', 'Colnstrum', 5, 5, 80, 14),
    text('t2', 'BioTec', 25, 25, 60, 14)
  ])
  expectCovers(members, group)
})

/** 文字溢出自己的模型框时，组框要长到覆盖实际字形，否则右侧笔画仍会被组缓存裁掉。 */
test('group frame grows to cover glyphs that overflow their member frames', async () => {
  const { members, group } = await groupAndMeasure('tight-frames', [
    text('t1', 'Colnstrum', 5, 5, 50, 14),
    text('t2', 'BioTec', 10, 25, 40, 14)
  ])
  expectCovers(members, group)
})

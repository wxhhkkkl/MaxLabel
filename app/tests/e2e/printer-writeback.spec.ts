import { test, expect } from '@playwright/test'
import { readFile, writeFile, rm } from 'node:fs/promises'
import { launchApp, makeFixtureTemplate, openFixture } from './fixtures/electron-app'

for (const scenario of ['default', 'alias', 'tcp', 'counter', 'conflict'] as const) {
  test('打印目标与序列号持久化 / ' + scenario, async () => {
    const fixture = await makeFixtureTemplate()
    const read = () => readFile(fixture.path, 'utf8')
    const template = JSON.parse(await read())
    const doc = template.doc
    doc.printAdvanced = { updateSerial: true }
    doc.printer = {
      printerName: scenario === 'default' ? '' : scenario === 'alias' ? 'Friendly' : 'Warehouse',
      driver: 'tspl', dpi: 600,
      port: scenario === 'tcp'
        ? { type: 'tcp', tcpHost: '192.0.2.1', tcpPort: 9100, encoding: 'utf8' }
        : { type: 'driver', encoding: 'utf8' }
    }
    if (scenario === 'counter' || scenario === 'conflict') {
      doc.objects[0].source = { kind: 'serial', prefix: '', start: 1, current: 1, digits: 3, step: 1 }
    }
    await writeFile(fixture.path, JSON.stringify(template))
    const { app, window: w, close } = await launchApp({ MAXLABEL_OPEN_PATH: fixture.path }, { seedOptions: { nativeGdiPrint: true } })
    try {
      // Intercept transport only. Template reads/writes and print preparation use production code.
      await app.evaluate(({ ipcMain }) => {
        const state = globalThis as typeof globalThis & { jobs: string[]; queue: string }
        state.jobs = []
        state.queue = 'QueueA'
        ipcMain.removeHandler('printers:list')
        ipcMain.handle('printers:list', () => ({
          ok: true, printers: ['QueueA', 'QueueB'].map(name => ({
            name, displayName: name === 'QueueA' ? 'Friendly' : name, hasQueue: true, isDefault: name === state.queue
          }))
        }))
        for (const channel of ['print:gdi', 'print-label', 'print:command']) {
          ipcMain.removeHandler(channel)
          ipcMain.handle(channel, (_event, payload) => {
            state.jobs.push(channel + '/' + (payload.printerName ?? payload.port?.tcpHost))
            return { ok: true, status: 'submitted' }
          })
        }
      })
      await w.reload()
      await w.getByTestId('start-page').waitFor()
      await openFixture(w)
      await expect(w.getByText(/未找到模板打印机/)).toHaveCount(scenario === 'counter' || scenario === 'conflict' ? 1 : 0)
      await app.evaluate(() => { (globalThis as typeof globalThis & { queue: string }).queue = 'QueueB' })
      if (scenario === 'conflict') {
        doc.name = '外部更新'
        await writeFile(fixture.path, JSON.stringify(template))
      }
      const jobs = () => app.evaluate(() => (globalThis as typeof globalThis & { jobs: string[] }).jobs)
      const submit = w.getByTestId('print-submit')
      await submit.click()
      const expected = scenario === 'tcp' ? 'print:command/192.0.2.1' : scenario === 'alias' ? 'print:gdi/QueueA' : 'print:gdi/QueueB'
      await expect.poll(jobs).toEqual([expected])
      await expect(submit).toHaveText('打印')
      if (scenario === 'counter') {
        for (const current of [2, 3]) {
          if (current === 3) await submit.click()
          doc.objects[0].source.current = current
          await expect.poll(async () => JSON.parse(await read())).toEqual(template)
          await expect(submit).toHaveText('打印')
        }
      } else {
        if (scenario === 'conflict') await expect(w.getByText(/磁盘模板已变更/).first()).toBeVisible()
        expect(await read()).toBe(JSON.stringify(template))
      }
    } finally {
      await close()
      await rm(fixture.dir, { recursive: true, force: true })
    }
  })
}

for (const native of [true, false]) {
  test('从指定打印机切回系统默认后使用当前真实队列 / ' + (native ? 'GDI 回退' : 'Chromium'), async () => {
    const fixture = await makeFixtureTemplate()
    const { app, window: w, close } = await launchApp({ MAXLABEL_OPEN_PATH: fixture.path }, { seedOptions: { nativeGdiPrint: native } })
    try {
      await app.evaluate(({ ipcMain }) => {
        const state = globalThis as typeof globalThis & { submittedQueues: string[] }
        state.submittedQueues = []
        ipcMain.removeHandler('printers:list')
        ipcMain.handle('printers:list', (_event, mode) => ({
          ok: true, printers: ['A', 'B'].map(name => ({
            name, displayName: '型号 ' + name, hasQueue: true, isDefault: name === (mode === 'default' ? 'B' : 'A')
          }))
        }))
        for (const channel of ['print:gdi', 'print-label', 'print:command']) {
          ipcMain.removeHandler(channel)
          ipcMain.handle(channel, (_event, payload) => {
            state.submittedQueues.push(channel + '/' + payload.printerName)
            return channel === 'print:gdi'
              ? { ok: false, status: 'failed', retryWithChromium: true, message: 'PaperSize' }
              : { ok: true, status: 'accepted' }
          })
        }
      })
      await w.reload()
      await w.getByTestId('start-page').waitFor()
      await openFixture(w)
      const select = w.getByTestId('print-printer')
      await select.selectOption('A')
      await select.selectOption('')
      await expect(select.locator('option:checked')).toContainText('系统默认打印机（型号 B）')
      await w.getByTestId('print-submit').click()
      await expect.poll(() => app.evaluate(() =>
        (globalThis as typeof globalThis & { submittedQueues: string[] }).submittedQueues
      )).toEqual(native ? ['print:gdi/B', 'print-label/B'] : ['print-label/B'])
      await expect(select).toHaveValue('')
      await expect(w.getByTestId('print-submit')).toHaveText('打印')
    } finally {
      await close()
      await rm(fixture.dir, { recursive: true, force: true })
    }
  })
}

test('减量序列号打印 2 个后当前值按位数回绕为 9', async () => {
  const fixture = await makeFixtureTemplate()
  const read = () => readFile(fixture.path, 'utf8')
  const template = JSON.parse(await read())
  const doc = template.doc
  doc.printAdvanced = { updateSerial: true }
  doc.printer = { printerName: '', driver: 'tspl', dpi: 203, port: { type: 'driver', encoding: 'utf8' } }
  doc.objects[0].source = { kind: 'serial', prefix: '', start: 1, current: 1, digits: 1, step: -1, repeat: 1, repeatBasis: 'record', padZero: true }
  await writeFile(fixture.path, JSON.stringify(template))
  const { app, window: w, close } = await launchApp({ MAXLABEL_OPEN_PATH: fixture.path }, { seedOptions: { nativeGdiPrint: true } })
  try {
    await app.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('printers:list')
      ipcMain.handle('printers:list', () => ({
        ok: true, printers: [{ name: 'QueueA', displayName: 'QueueA', hasQueue: true, isDefault: true }]
      }))
      for (const channel of ['print:gdi', 'print-label', 'print:command']) {
        ipcMain.removeHandler(channel)
        ipcMain.handle(channel, () => ({ ok: true, status: 'submitted' }))
      }
    })
    await w.reload()
    await w.getByTestId('start-page').waitFor()
    await openFixture(w)
    await w.locator('[data-testid="print-count"]').fill('2')
    await w.getByTestId('print-submit').click()
    await expect.poll(async () => JSON.parse(await read()).doc.objects[0].source.current, { timeout: 15_000 }).toBe(9)
    await w.locator('[data-testid="layer-object-row"]').first().click()
    await w.keyboard.press('Alt+Enter')
    await w.locator('[data-testid="object-props-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="object-props-tab-datasource"]').click()
    await expect(w.locator('[data-testid="serial-current"]')).toHaveValue('9')
    await expect(w.locator('[data-testid="source-example-serial"]')).toContainText('9 → 8 → 7')
  } finally {
    await close()
    await rm(fixture.dir, { recursive: true, force: true })
  }
})

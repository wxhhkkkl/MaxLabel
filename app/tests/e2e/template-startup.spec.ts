import { expect, test } from '@playwright/test'
import { join } from 'node:path'
import { mkdtemp, copyFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { appRoot, launchApp } from './fixtures/electron-app'

test('Explorer opens a legacy template without the first-run wizard covering it', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-startup-'))
  const path = join(dir, '中文 标签+(1).LsDx')
  try {
    await copyFile(join(appRoot, 'fixtures/lsdx/minimal.lsdx'), path)
    const launch = await launchApp({}, { startupPath: path })
    try {
      await expect(launch.window.getByTestId('layer-object-row').first()).toBeVisible()
      await expect(launch.window.getByTestId('get-started-dialog')).toHaveCount(0)
      await expect(launch.window.getByTestId('template-opening')).toHaveCount(0)
    } finally { await launch.close() }
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('Explorer shows a visible error for a missing template', async () => {
  const launch = await launchApp({}, { startupPath: join(tmpdir(), 'maxlabel-missing-' + Date.now() + '.lsdx') })
  try {
    await expect(launch.window.getByTestId('template-open-error')).toBeVisible()
    await expect(launch.window.getByTestId('get-started-dialog')).toHaveCount(0)
  } finally { await launch.close() }
})

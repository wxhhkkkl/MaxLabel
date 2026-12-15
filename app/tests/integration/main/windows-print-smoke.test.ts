import { afterAll, expect, it } from 'vitest'
import { closeWindowsPrint, runWindowsPrint } from '@main/printing/windowsPrintWorker'

afterAll(closeWindowsPrint)

// Exercise the real Windows PowerShell parser, GDI setup and Winspool bindings.
// An empty file path also prevents OpenPrinter if a matching port ever exists.
it.skipIf(process.platform !== 'win32')('warms both print paths without submitting a job', async () => {
  await expect(runWindowsPrint('warm')).resolves.toBe('READY')
  await expect(runWindowsPrint('raw', '', 'MaxLabel_Test_Unassigned_Port')).resolves.toBe('NOQUEUE:MaxLabel_Test_Unassigned_Port')
  await expect(runWindowsPrint('warm')).resolves.toBe('READY')
}, 30000)

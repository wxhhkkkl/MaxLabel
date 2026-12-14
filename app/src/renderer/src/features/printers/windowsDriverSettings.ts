export interface InstalledPrinterLike {
  name: string
  isDefault?: boolean
}

/**
 * 当前模板使用哪个 Windows 队列来打开驱动打印设置。
 * 只有「Windows 驱动」端口才有意义；模板没指定打印机时退回系统默认打印机。
 */
export function windowsDriverPrinterName(
  printer: { printerName?: string; port: { type: string } },
  installed: readonly InstalledPrinterLike[]
): string | undefined {
  if (printer.port.type !== 'driver') return undefined
  const explicit = printer.printerName?.trim()
  if (explicit) return explicit
  return (installed.find((item) => item.isDefault) ?? installed[0])?.name
}

export type PrinterSettingsEntry =
  | { kind: 'windows'; printerName: string; mode: 'preferences' }
  | { kind: 'app' }

/**
 * 打印面板「设置」按钮该打开哪个设置。
 *
 * - Windows 打印队列（驱动端口 + 本机确有这个队列）→ 驱动的打印首选项
 *   （纸张、质量等驱动打印实际使用的设置，对应 printui `/e`）；
 * - MaxLabel 安装的内置驱动打印机（USB 端口）、TCP/COM 等直连端口、或打印机名
 *   在本机已不存在 → 应用内打印机设置页（端口/指令集这些只能在我们的页面里改）。
 */
export function printerSettingsEntry(
  printer: { printerName?: string; port: { type: string } } | undefined,
  installed: readonly InstalledPrinterLike[]
): PrinterSettingsEntry {
  const name = windowsDriverPrinterName(printer ?? { port: { type: 'driver' } }, installed)
  if (!name) return { kind: 'app' }
  const key = name.trim().toLowerCase()
  const inQueue = installed.some((item) => item.name.trim().toLowerCase() === key)
  return inQueue ? { kind: 'windows', printerName: name, mode: 'preferences' } : { kind: 'app' }
}

export interface PrinterSettingsHandlers {
  /** 打开应用内打印机设置页（端口的唯一配置入口）。 */
  openAppSettings: () => void
  /** 交给 Windows 驱动打开自己的打印首选项（printui `/e`）。 */
  openDriverSettings: (payload: { printerName: string; mode: 'preferences' | 'properties' }) => Promise<{ ok: boolean; message?: string }>
  onError: (message: string) => void
}

/**
 * 打印对话框「打印机属性」按钮：按当前打印机分流。
 * Windows 驱动队列弹驱动自己的首选项；内置直连 / TCP / COM 等仍进应用内设置页。
 */
export async function openPrinterSettingsEntry(
  printer: { printerName?: string; port: { type: string } } | undefined,
  installed: readonly InstalledPrinterLike[],
  handlers: PrinterSettingsHandlers
): Promise<void> {
  const entry = printerSettingsEntry(printer, installed)
  if (entry.kind === 'app') {
    handlers.openAppSettings()
    return
  }
  try {
    const result = await handlers.openDriverSettings({ printerName: entry.printerName, mode: entry.mode })
    if (!result.ok) handlers.onError(result.message ?? '')
  } catch (error) {
    handlers.onError(error instanceof Error ? error.message : String(error))
  }
}

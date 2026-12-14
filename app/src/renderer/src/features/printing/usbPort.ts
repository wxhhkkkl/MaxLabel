import { usbPortName, type PrinterConfig } from '../../../../shared/domain/printer'

export type ListPorts = () => Promise<{ usbPrinterPorts?: string[] }>
type ListQueues = () => Promise<{ printers?: Array<{ name: string; displayName: string; port?: string; hasQueue?: boolean }> }>

/**
 * 从枚举到的 USB 端口里挑出与当前打印机对应的那一项。
 *
 * 端口标签形如 `USB004 (MaxLabel XPrinter TSPL-N (203 dpi) (USB004))`。只按
 * 打印机名做「标签包含」匹配，并且必须**唯一命中**才返回：匹配不到就保持未设置，
 * 绝不拿列表第一项顶替——否则会把作业发到别的打印机（现场：新建 XPrinter 模板后
 * 默认端口被填成 Zenpert 4T530）。型号（TSPL 等）多品牌共用，不能单独用来认机器。
 */
export function pickUsbPortForPrinter(
  ports: readonly string[],
  printer: { printerName?: string }
): string | undefined {
  const name = printer.printerName?.trim().toLowerCase() ?? ''
  if (name.length < 3) return undefined
  const matches = [...new Set(ports.filter((port) => port.trim().toLowerCase().includes(name)))]
  return matches.length === 1 ? matches[0] : undefined
}

/**
 * USB 打印机没记住端口时补一次枚举。
 *
 * 新建标签的端口枚举是异步的：枚举还没回来就确认时，偏好/模板会存成「USB + 空端口」。
 * 多台设备时只使用与所选打印机队列对应的端口。
 */
export async function withResolvedUsbPort(
  printer: PrinterConfig,
  listPorts: ListPorts,
  listQueues?: ListQueues,
  signal?: AbortSignal
): Promise<PrinterConfig> {
  if (printer.port.type !== 'usb' || signal?.aborted) return printer
  const existing = printer.port.usbPort?.trim()
  if (existing) return printer
  const printerName = printer.printerName?.trim().toLowerCase()
  const enumeration = Promise.allSettled([
    listPorts(),
    printerName && listQueues ? listQueues() : undefined
  ])
  let cancel!: () => void
  const canceled = new Promise<undefined>((resolve) => { cancel = () => resolve(undefined) })
  signal?.addEventListener('abort', cancel, { once: true })
  const result = await Promise.race([enumeration, canceled]).finally(() => signal?.removeEventListener('abort', cancel))
  if (!result) return printer
  const [portsResult, queuesResult] = result
  if (portsResult.status !== 'fulfilled') return printer
  const ports = [...new Set((portsResult.value.usbPrinterPorts ?? []).map((port) => port.trim()).filter(Boolean))]
  const queues = queuesResult.status === 'fulfilled' ? queuesResult.value?.printers ?? [] : []
  const matching = printerName ? queues.filter((queue) => queue.hasQueue !== false &&
    [queue.name, queue.displayName].some((name) => name.trim().toLowerCase() === printerName)) : []
  const namedPorts = new Set(matching.map((queue) => queue.port?.trim().toUpperCase()).filter(Boolean))
  // 内置打印机装出来的队列名常带 `MaxLabel ` 前缀（如 `MaxLabel XPrinter TSPL-N (203 dpi) (USB004)`），
  // 与 printerName 不严格相等；端口标签里包含打印机名时也算命中。
  if (printerName) {
    for (const port of ports) {
      if (!port.trim().toLowerCase().includes(printerName)) continue
      const bare = usbPortName(port)
      if (bare) namedPorts.add(bare)
    }
  }
  if (namedPorts.size) {
    const candidates = ports.filter((port) => namedPorts.has(port.toUpperCase()) ||
      (/^USB\d+$/i.test(usbPortName(port)) && namedPorts.has(usbPortName(port))))
    return candidates.length === 1 ? { ...printer, port: { ...printer.port, usbPort: candidates[0] } } : printer
  }
  return ports.length === 1 ? { ...printer, port: { ...printer.port, usbPort: ports[0] } } : printer
}

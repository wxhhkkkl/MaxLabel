import type { LabelDoc } from '../../../../shared/domain/document'
import type { PrinterConfig } from '../../../../shared/domain/printer'

export interface AvailablePrinters {
  /** 本机已安装的 MaxLabel 内置驱动打印机名称。 */
  builtInNames: readonly string[]
  /** 本机 Windows 打印机队列（名称或显示名都可能与模板里保存的值一致）。 */
  systemPrinters: ReadonlyArray<{ name?: string; displayName?: string }>
  /** 本机当前默认打印机配置。 */
  defaultPrinter: PrinterConfig
}

/** Resolve an execution copy only. A direct port is a destination even when it has a model name. */
export function pruneUnavailablePrinter(doc: LabelDoc, available: AvailablePrinters): LabelDoc {
  const configured = doc.printer
  const name = configured?.printerName?.trim()
  if (!configured || configured.port.type !== 'driver' || !name) return doc
  const key = (value?: string) => value?.trim().toLowerCase()
  const wanted = key(name)
  if (available.builtInNames.some(entry => key(entry) === wanted)) return doc
  const queue = available.systemPrinters.find(item => key(item.name) === wanted)
    ?? available.systemPrinters.find(item => key(item.displayName) === wanted)
  if (!queue?.name) return { ...doc, printer: available.defaultPrinter }
  return key(queue.name) === wanted ? doc : {
    ...doc, printer: { ...configured, printerName: queue.name }
  }
}

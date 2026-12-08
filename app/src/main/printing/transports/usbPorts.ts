import { formatUsbPrinterPort, isRawPrinterPortName, usbPortName } from '../../../shared/domain/printer'

/** 「端口(O)」下拉的候选项：已安装队列与 PnP 设备两种来源。 */
export interface UsbPortEntry {
  /** 队列端口名（如 `USB002`），或 PnP InstanceId（如 `USBPRINT\...&USB004`）。 */
  port: string
  /** 队列名或设备 FriendlyName。 */
  device: string
}

/** 从 `USBPRINT\XPRINTERXP-424B\6&76D172F&0&USB004` 取出端口名 `USB004`。 */
function pnpPortName(instanceId: string): string {
  const tail = instanceId.trim().split(/[\\&]/).pop()?.trim() ?? ''
  return /^USB\d+$/i.test(tail) ? tail.toUpperCase() : ''
}

/**
 * 合并「已安装队列端口」与「仅在设备树里的 PnP USB 打印机端口」。
 *
 * 同一端口两者都有时以队列名为准（队列才能 RAW 写入，也是用户更熟悉的设备名）；
 * PnP 端口排在后面，选中后由渲染层补建 Generic / Text Only 队列。
 */
export function buildUsbPrinterPortList(queueEntries: readonly UsbPortEntry[], pnpEntries: readonly UsbPortEntry[]): string[] {
  const labels: string[] = []
  const seenLabels = new Set<string>()
  const queuedPorts = new Set<string>()
  for (const entry of queueEntries) {
    const port = entry.port.trim()
    if (!isRawPrinterPortName(port)) continue
    const label = formatUsbPrinterPort(port, entry.device)
    if (seenLabels.has(label)) continue
    seenLabels.add(label)
    queuedPorts.add(usbPortName(port))
    labels.push(label)
  }
  for (const entry of pnpEntries) {
    const port = pnpPortName(entry.port)
    if (!port || queuedPorts.has(port)) continue
    const label = formatUsbPrinterPort(port, entry.device)
    if (seenLabels.has(label)) continue
    seenLabels.add(label)
    queuedPorts.add(port)
    labels.push(label)
  }
  // USBxxx 排在前面；厂商端口（BYUSBC_*）紧随其后。
  return labels.sort((a, b) => {
    const au = /^USB\d+/i.test(a) ? 0 : 1
    const bu = /^USB\d+/i.test(b) ? 0 : 1
    return au - bu || a.localeCompare(b)
  })
}

export interface PortsSnapshot {
  comPorts: string[]
  usbPrinterPorts: string[]
  message?: string
  loadedAt: number
}

let snapshot: PortsSnapshot | null = null
let inflight: Promise<PortsSnapshot> | null = null

/** 已缓存的串口/USB 打印机端口（启动时预取）。 */
export function peekPorts(): PortsSnapshot | null {
  return snapshot
}

/**
 * 端口枚举缓存：主进程要跑 PowerShell（Get-Printer / Get-PnpDevice），单次可能数秒。
 * 启动时预取一次，新建标签、打印机设置、USB 打印解析都复用；
 * 只有用户点「刷新」时才 force 重新枚举。
 */
export function loadPorts(force = false): Promise<PortsSnapshot> {
  if (!force && snapshot) return Promise.resolve(snapshot)
  if (inflight) return inflight
  inflight = window.maxlabel
    .listPorts()
    .then((result) => {
      snapshot = {
        comPorts: result.comPorts ?? [],
        usbPrinterPorts: result.usbPrinterPorts ?? [],
        ...(result.message ? { message: result.message } : {}),
        loadedAt: Date.now()
      }
      return snapshot
    })
    .catch((error) => {
      const fallback: PortsSnapshot = snapshot ?? {
        comPorts: [],
        usbPrinterPorts: [],
        message: error instanceof Error ? error.message : String(error),
        loadedAt: Date.now()
      }
      return fallback
    })
    .finally(() => {
      inflight = null
    })
  return inflight
}

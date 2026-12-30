import { encodeGdi } from './printPacket'
import { execFile, spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { appendFile, rename, stat } from 'node:fs/promises'
import { join } from 'node:path'
import type { PrintTransportResult } from '../../shared/ipcContract'

let executable: string | undefined
let logFile: string | undefined
let logTail = Promise.resolve()
const pending = new Set<() => void>()

export function configureWindowsPrint(root: string, userData: string) {
  executable = join(root, 'MaxLabelPrint.exe')
  logFile = join(userData, 'native-print.jsonl')
}

/** Empty string means no default. Undefined requests the normal enumeration fallback. */
export function currentWindowsQueue(): Promise<string | undefined> {
  const file = executable
  if (!file || process.platform !== 'win32') return Promise.resolve(undefined)
  return new Promise(resolve => {
    execFile(file, ['--default-printer'], { encoding: 'buffer', windowsHide: true, timeout: 2500 },
      (error, stdout) => resolve(error ? undefined : stdout.toString('utf16le').trim()))
  })
}

// Probe creates a printer DC without starting a document or authorizing output.
export async function printableArea(name: string, widthMm: number, heightMm: number) {
  const file = executable
  if (!file || process.platform !== 'win32' || typeof name !== 'string' || name.length > 1024 ||
      name.includes('\0') || !Number.isFinite(widthMm) || !Number.isFinite(heightMm)) return null
  const printerName = name.trim() || await currentWindowsQueue()
  if (!printerName) return null
  const packet = encodeGdi({ printerName, widthMm, heightMm, pages: [{ ops: [] }] })
  const output = await new Promise<string>(resolve => {
    const child = execFile(file, ['--probe'], { windowsHide: true, timeout: 2500, encoding: 'utf8' },
      (error, stdout) => resolve(error ? '' : stdout))
    child.stdin?.on('error', () => resolve(''))
    child.stdin?.end(packet)
  })
  const match = /^AREA (\d+) (\d+) (\d+) (\d+) (\d+) (\d+)/m.exec(output)
  if (!match) return null
  const [x, y, w, h, dx, dy] = match.slice(1).map(Number)
  if (!w || !h || !dx || !dy) return null
  return { x: x * 25.4 / dx, y: y * 25.4 / dy, w: w * 25.4 / dx, h: h * 25.4 / dy }
}

export function closeWindowsPrint() {
  for (const abort of pending) abort()
}

// Only timings, stage names, counts and error codes. Never persist label text,
// images, printer names, filenames or RAW payloads in the diagnostic log.
function trace(entry: object) {
  const file = logFile
  if (!file) return
  const line = JSON.stringify({ time: new Date().toISOString(), ...entry }) + '\n'
  logTail = logTail.then(async () => {
    if (((await stat(file).catch(() => null))?.size ?? 0) > 1024 * 1024) await rename(file, file + '.old')
    await appendFile(file, line)
  }).catch(() => {})
}

export function runWindowsPrint(kind: 'gdi' | 'raw', packet: Buffer, expected: number, signal?: AbortSignal): Promise<PrintTransportResult> {
  const canceled: PrintTransportResult = { ok: false, status: 'canceled', canceled: true, message: '已取消打印' }
  if (signal?.aborted) return Promise.resolve(canceled)
  return new Promise(resolve => {
    const start = Date.now()
    if (!executable) return resolve({ ok: false, status: 'failed', message: '打印模块尚未初始化' })
    const child = spawn(executable, [], { windowsHide: true })
    let authorized = false
    let done = false
    let stage = 'Launch'
    let timer: NodeJS.Timeout
    const steps: [string, number][] = []
    const elapsed = () => Date.now() - start
    const finish = (result: PrintTransportResult, reason: string) => {
      if (done) return
      done = true
      clearTimeout(timer)
      pending.delete(abort)
      signal?.removeEventListener('abort', abort)
      if (!result.ok && child.exitCode === null && !child.killed) child.kill()
      trace({ kind, expected, stage, steps, ms: elapsed(), authorized, status: result.status, reason })
      resolve(result)
    }
    const fail = (reason: string) => {
      const detail = reason === 'timeout' ? '超时' : reason
      const message = reason.startsWith('NOQUEUE') ? '该 USB 端口没有可用的 Windows 打印队列'
        : reason.startsWith('PaperSize') ? '驱动未接受标签尺寸，请核对打印机纸张设置'
          : `原生打印 ${stage} · ${detail} (${elapsed()} ms)`
      finish({ ok: false, status: authorized ? 'unknown' : 'failed', message }, reason)
    }
    const abort = () => authorized ? fail('interrupted') : finish(canceled, 'canceled')
    const arm = () => {
      clearTimeout(timer)
      // Short total preparation deadline. After authorization, bound each
      // blocking driver operation separately so large batches can progress.
      timer = setTimeout(() => fail('timeout'), authorized ? 30000 : 8000)
    }
    pending.add(abort)
    signal?.addEventListener('abort', abort, { once: true })
    child.once('error', error => fail((error as NodeJS.ErrnoException).code || 'spawn'))
    child.stdin.on('error', () => fail('pipe'))
    child.stderr.resume()
    child.once('close', code => fail('exit ' + code))
    createInterface({ input: child.stdout }).on('line', line => {
      if (done) return
      if (/^STEP [A-Za-z0-9]+$/.test(line)) {
        stage = line.slice(5)
        if (steps.length < 32) steps.push([stage, elapsed()])
        if (authorized) arm()
      } else if (line === 'READY' && !authorized) {
        // No fallback from this point, even if the child dies before its next line.
        authorized = true
        stage = 'Submit'
        arm()
        child.stdin.end(Buffer.from([1]))
      } else if (authorized && line === 'OK ' + expected) {
        finish({ ok: true, status: 'accepted', ...(kind === 'raw' ? { bytesWritten: expected } : {}) }, 'ok')
      } else {
        fail(/^ERROR [a-zA-Z0-9+_-]+ \d+$/.test(line) ? line.slice(6) : 'protocol')
      }
    })
    arm()
    child.stdin.write(packet)
  })
}

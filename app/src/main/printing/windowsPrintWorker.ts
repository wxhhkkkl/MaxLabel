import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { createInterface } from 'node:readline'
import { gdiScript } from './gdiScript'
import { rawScript } from './rawScript'

// Only static code goes on the command line. Each request is data, never PowerShell source.
// ASCII framing keeps Unicode queue names and paths independent of the Windows code page.
const script = `
$ErrorActionPreference = 'Stop'
$utf8 = [Text.Encoding]::UTF8
${gdiScript}
${rawScript}
while ($null -ne ($line = [Console]::ReadLine())) {
  try {
    $request = $utf8.GetString([Convert]::FromBase64String($line)) | ConvertFrom-Json
    $result = switch ($request.kind) {
      'warm' { Send-Gdi $null; Initialize-Raw; 'READY' }
      'gdi' { Send-Gdi $request.path }
      'raw' { Send-Raw $request.port $request.path }
      default { throw 'Invalid print request' }
    }
    $reply = 'OK:' + [string]($result | Select-Object -Last 1)
  } catch {
    $reply = 'ERR:' + $_.Exception.Message
    $Error.Clear()
  }
  [Console]::WriteLine([Convert]::ToBase64String($utf8.GetBytes($reply)))
}
`

type Worker = {
  child: ChildProcessWithoutNullStreams
  finish?: (error?: Error, response?: string) => void
  idle?: NodeJS.Timeout
}

let worker: Worker | undefined
let tail = Promise.resolve()
let closing = false

function stop(current: Worker, error: Error) {
  if (worker === current) worker = undefined
  clearTimeout(current.idle)
  current.finish?.(error)
  if (current.child.exitCode === null && !current.child.killed) current.child.kill()
}

function start(): Worker {
  const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Sta', '-Command', script], { windowsHide: true })
  const current: Worker = { child }
  let detail = ''
  child.stderr.on('data', chunk => { detail = (detail + chunk).slice(-500) })
  child.once('error', error => stop(current, error))
  child.stdin.on('error', error => stop(current, error))
  child.once('close', () => stop(current, new Error(detail || '打印进程已退出')))
  createInterface({ input: child.stdout }).on('line', line => {
    const reply = Buffer.from(line, 'base64').toString('utf8')
    if (reply.startsWith('OK:')) current.finish?.(undefined, reply.slice(3))
    else stop(current, new Error(reply.startsWith('ERR:') ? reply.slice(4) : '打印进程响应无效'))
  })
  return current
}

// One in-flight request per process. Never replay an interrupted job, even if
// the next request has to create a replacement process.
export function runWindowsPrint(kind: 'gdi' | 'raw' | 'warm', path = '', port = '', signal?: AbortSignal): Promise<string> {
  const result = tail.then(() => new Promise<string>((resolve, reject) => {
    if (closing) return reject(new Error('打印进程已关闭'))
    if (signal?.aborted) return reject(Object.assign(new Error('已取消打印'), { stdout: 'BEFORE_WRITE:' }))
    const current = worker ??= start()
    clearTimeout(current.idle)
    const abort = () => stop(current, new Error('打印已中断，请检查队列'))
    const timer = setTimeout(() => stop(current, new Error('打印超时，请检查队列')), kind === 'gdi' ? 120000 : 30000)
    current.finish = (error, response) => {
      current.finish = undefined
      clearTimeout(timer)
      signal?.removeEventListener('abort', abort)
      if (error) return reject(error)
      current.idle = setTimeout(() => {
        if (worker === current) worker = undefined
        current.child.stdin.end()
      }, 15 * 60_000)
      resolve(response!)
    }
    signal?.addEventListener('abort', abort, { once: true })
    current.child.stdin.write(Buffer.from(JSON.stringify({ kind, path, port })).toString('base64') + '\n')
  }))
  tail = result.then(() => {}, () => {})
  return result
}

export function warmWindowsPrint() {
  if (process.platform === 'win32' && !worker) void runWindowsPrint('warm').catch(() => {})
}

export function closeWindowsPrint() {
  closing = true
  if (worker) stop(worker, new Error('打印进程已关闭'))
}

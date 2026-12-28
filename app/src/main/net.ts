// ---------- 极简 HTTP 工具（供主进程连接云服务器） ----------
import { request as httpRequest } from 'http'
import { request as httpsRequest } from 'https'
import { MAX_IMAGE_DECOMPRESSED_BYTES } from '../shared/print/limits'

type HttpMethod = 'GET' | 'POST' | 'PUT' | 'DELETE'

export function httpRequestJson(
  url: string,
  method: HttpMethod,
  payload?: unknown,
  headers: Record<string, string> = {},
  timeoutMs = 8000,
  maxResponseBytes = 16 * 1024 * 1024
): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    let settled = false
    const fail = (error: Error) => {
      if (settled) return
      settled = true
      reject(error)
    }
    const parsed = new URL(url)
    const requestFn = parsed.protocol === 'https:' ? httpsRequest : httpRequest
    const body = payload === undefined ? '' : JSON.stringify(payload)
    const req = requestFn(parsed, {
      method,
      headers: {
        Accept: 'application/json',
        ...(body ? { 'Content-Type': 'application/json', 'Content-Length': String(Buffer.byteLength(body)) } : {}),
        ...headers
      }
    }, (res) => {
      const chunks: Buffer[] = []
      let total = 0
      res.on('data', (chunk: Buffer) => {
        total += chunk.length
        if (total > maxResponseBytes) {
          const limitMb = Math.max(1, Math.round(maxResponseBytes / 1024 / 1024))
          fail(new Error(`服务器响应超过 ${limitMb} MB 限制`))
          res.destroy()
          return
        }
        chunks.push(chunk)
      })
      res.on('end', () => {
        if (settled) return
        settled = true
        resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf-8') })
      })
      res.on('error', (error) => fail(error instanceof Error ? error : new Error(String(error))))
    })
    req.setTimeout(timeoutMs, () => req.destroy(new Error('timeout')))
    req.on('error', (error) => fail(error instanceof Error ? error : new Error(String(error))))
    if (body) req.write(body)
    req.end()
  })
}

export function httpGet(
  url: string,
  timeoutMs = 3000
): Promise<{ status: number; body: string }> {
  return httpRequestJson(url, 'GET', undefined, {}, timeoutMs)
}

/** GET 二进制内容（云图片下载）；不跟随 3xx，响应体超过上限直接失败。 */
export function httpGetBinary(
  url: string,
  timeoutMs = 8000,
  maxResponseBytes = MAX_IMAGE_DECOMPRESSED_BYTES
): Promise<{ status: number; contentType?: string; body: Buffer }> {
  return new Promise((resolve, reject) => {
    let settled = false
    const fail = (error: Error) => {
      if (settled) return
      settled = true
      reject(error)
    }
    const parsed = new URL(url)
    const requestFn = parsed.protocol === 'https:' ? httpsRequest : httpRequest
    const req = requestFn(parsed, { method: 'GET', headers: { Accept: 'image/*' } }, (res) => {
      const limitMb = Math.max(1, Math.round(maxResponseBytes / 1024 / 1024))
      const chunks: Buffer[] = []
      let total = 0
      res.on('data', (chunk: Buffer) => {
        total += chunk.length
        if (total > maxResponseBytes) {
          fail(new Error(`响应超过 ${limitMb} MB 限制`))
          res.destroy()
          return
        }
        chunks.push(chunk)
      })
      res.on('end', () => {
        if (settled) return
        settled = true
        resolve({ status: res.statusCode ?? 0, contentType: res.headers['content-type'], body: Buffer.concat(chunks) })
      })
      res.on('error', (error: unknown) => fail(error instanceof Error ? error : new Error(String(error))))
    })
    req.setTimeout(timeoutMs, () => req.destroy(new Error('timeout')))
    req.on('error', (error: unknown) => fail(error instanceof Error ? error : new Error(String(error))))
    req.end()
  })
}

export function httpPostJson(
  url: string,
  payload: unknown,
  timeoutMs = 8000
): Promise<{ status: number; body: string }> {
  return httpRequestJson(url, 'POST', payload ?? {}, {}, timeoutMs)
}

/**
 * multipart/form-data 上传（共享内容：Excel / 图片）。
 * 只支持一个文件字段 + 若干文本字段。
 */
export function httpRequestMultipart(
  url: string,
  fields: Record<string, string>,
  file: { name: string; type: string; data: Buffer },
  headers: Record<string, string> = {},
  timeoutMs = 30000,
  maxResponseBytes = 16 * 1024 * 1024
): Promise<{ status: number; body: string }> {
  return httpRequestMultipartFiles(url, fields, [{ ...file, field: 'file' }], headers, timeoutMs, maxResponseBytes)
}

/** multipart/form-data 上传（支持多个文件字段 + 文本字段，打印快照用）。 */
export function httpRequestMultipartFiles(
  url: string,
  fields: Record<string, string>,
  files: Array<{ field: string; name: string; type?: string; data: Buffer }>,
  headers: Record<string, string> = {},
  timeoutMs = 30000,
  maxResponseBytes = 16 * 1024 * 1024
): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    let settled = false
    const fail = (error: Error) => {
      if (settled) return
      settled = true
      reject(error)
    }
    const boundary = `----maxlabel${Date.now()}${Math.random().toString(16).slice(2)}`
    const parts: Buffer[] = []
    for (const [key, value] of Object.entries(fields)) {
      parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${key}"\r\n\r\n${value}\r\n`, 'utf-8'))
    }
    for (const file of files) {
      parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${file.field.replace(/"/g, '')}"; filename="${file.name.replace(/"/g, '')}"\r\nContent-Type: ${file.type || 'application/octet-stream'}\r\n\r\n`, 'utf-8'))
      parts.push(file.data)
      parts.push(Buffer.from('\r\n', 'utf-8'))
    }
    parts.push(Buffer.from(`--${boundary}--\r\n`, 'utf-8'))
    const body = Buffer.concat(parts)
    const parsed = new URL(url)
    const requestFn = parsed.protocol === 'https:' ? httpsRequest : httpRequest
    const req = requestFn(parsed, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': `multipart/form-data; boundary=${boundary}`,
        'Content-Length': String(body.length),
        ...headers
      }
    }, (res) => {
      const chunks: Buffer[] = []
      let total = 0
      res.on('data', (chunk: Buffer) => {
        total += chunk.length
        if (total > maxResponseBytes) {
          const limitMb = Math.max(1, Math.round(maxResponseBytes / 1024 / 1024))
          fail(new Error(`服务器响应超过 ${limitMb} MB 限制`))
          res.destroy()
          return
        }
        chunks.push(chunk)
      })
      res.on('end', () => {
        if (settled) return
        settled = true
        resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf-8') })
      })
      res.on('error', (error) => fail(error instanceof Error ? error : new Error(String(error))))
    })
    req.setTimeout(timeoutMs, () => req.destroy(new Error('timeout')))
    req.on('error', (error) => fail(error instanceof Error ? error : new Error(String(error))))
    req.write(body)
    req.end()
  })
}

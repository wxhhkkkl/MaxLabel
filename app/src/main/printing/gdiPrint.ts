// ---------- Windows 原生 GDI 打印 ----------
//
// 不走 Chromium 的 HTML/SVG 打印页，而是把渲染层拆好的绘图操作交给
// System.Drawing.Printing（GDI/GDI+）直接画到打印机 DC。
// 文本用 GDI+ 单色 grid-fit 渲染，线框/圆原生绘制，条码/图片/表格用 1-bit 位图绘制。

import { execFile } from 'child_process'
import { mkdtemp, rm, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { promisify } from 'util'
import type { GdiPrintJob, GdiPrintResult } from '../../shared/print/gdiPrint'

const execFileAsync = promisify(execFile)
const MAX_PAGES = 500
const MAX_OPS = 20_000

/**
 * 显式选与当前进程位数一致的 Windows PowerShell：
 * - 32 位应用跑在 64 位 Win7 上时用 SysWOW64（32 位 PowerShell），否则会调用 64 位
 *   PowerShell 去加载 32 位打印机驱动，可能在 PrintDocument.Print 前卡住；
 * - 32 位系统 / 64 位应用走 System32。
 * 不走 PATH，避免被自定义 PATH 或同名程序劫持。
 */
const SYSTEM_ROOT = process.env.SystemRoot ?? process.env.windir ?? 'C:\\Windows'
const POWERSHELL_EXE = process.env.PROCESSOR_ARCHITEW6432
  ? join(SYSTEM_ROOT, 'SysWOW64', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  : join(SYSTEM_ROOT, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')

function validate(job: GdiPrintJob): string | undefined {
  if (!job || typeof job !== 'object') return 'GDI 打印任务无效'
  if (typeof job.printerName !== 'string' || !job.printerName.trim()) return '未指定打印机'
  if (!(job.widthMm > 0) || !(job.heightMm > 0) || job.widthMm > 1000 || job.heightMm > 1000) return '页面尺寸无效'
  if (!Array.isArray(job.pages) || !job.pages.length || job.pages.length > MAX_PAGES) return '页面数量无效'
  let ops = 0
  for (const page of job.pages) {
    if (!page || !Array.isArray(page.ops)) return '页面内容无效'
    ops += page.ops.length
    if (ops > MAX_OPS) return '绘图操作过多'
  }
  return undefined
}

const PS_SCRIPT = String.raw`
param([Parameter(Mandatory=$true)][string]$JobPath)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$job = Get-Content -LiteralPath $JobPath -Raw -Encoding UTF8 | ConvertFrom-Json
$printerName = [string]$job.printerName
# 模板里保存的是原版（LabelShop）的打印机显示名，不一定等于本机 Windows 队列名。
# 先做精确匹配；再允许“队列名是模板名的子串 / 模板名包含队列名”的唯一匹配
# （例如模板 Gprinter GP-9134T ↔ 本机队列 GP-9134T）。找不到/有歧义时快速报错，
# 不要直接交给 PrintDocument —— 无效名称/不可见驱动对话框会让打印看起来一直卡住。
$installed = @([System.Drawing.Printing.PrinterSettings]::InstalledPrinters)
$resolved = $installed | Where-Object { $_ -ieq $printerName } | Select-Object -First 1
if (-not $resolved) {
  $candidates = @($installed | Where-Object {
    ($_ -like ('*' + $printerName + '*')) -or ($printerName -like ('*' + $_ + '*'))
  })
  if ($candidates.Count -eq 1) { $resolved = $candidates[0] }
}
if (-not $resolved) {
  $list = ($installed -join '、')
  throw ('未找到打印机 "' + $printerName + '"（本机已安装：' + $list + '）；请在「打印机设置」中重新选择已安装的打印机')
}
$printerName = [string]$resolved
$doc = New-Object System.Drawing.Printing.PrintDocument
$doc.PrinterSettings.PrinterName = $printerName
$w = [int][Math]::Round(([double]$job.widthMm / 25.4) * 100)
$h = [int][Math]::Round(([double]$job.heightMm / 25.4) * 100)
$doc.DefaultPageSettings.PaperSize = New-Object System.Drawing.Printing.PaperSize('MaxLabel', $w, $h)
$doc.DefaultPageSettings.Margins = New-Object System.Drawing.Printing.Margins(0, 0, 0, 0)
$doc.OriginAtMargins = $false
$doc.PrintController = New-Object System.Drawing.Printing.StandardPrintController
$script:pageIndex = 0

$doc.add_PrintPage({
  param($sender, $e)
  $g = $e.Graphics
  $g.PageUnit = [System.Drawing.GraphicsUnit]::Millimeter
  $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::SingleBitPerPixelGridFit
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::None
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::Half
  if ([bool]$job.rotate180) {
    $g.TranslateTransform([single]$job.widthMm, [single]$job.heightMm)
    $g.RotateTransform(180)
  }
  $page = $job.pages[$script:pageIndex]

  foreach ($op in $page.ops) {
    $kind = [string]$op.kind
    switch ($kind) {
      'text' {
        $style = [System.Drawing.FontStyle]::Regular
        if ([bool]$op.bold) { $style = $style -bor [System.Drawing.FontStyle]::Bold }
        if ([bool]$op.italic) { $style = $style -bor [System.Drawing.FontStyle]::Italic }
        if ([bool]$op.underline) { $style = $style -bor [System.Drawing.FontStyle]::Underline }
        if ([bool]$op.strikeout) { $style = $style -bor [System.Drawing.FontStyle]::Strikeout }
        $font = New-Object System.Drawing.Font([string]$op.fontFamily, [single]$op.fontSizePt, $style, [System.Drawing.GraphicsUnit]::Point)
        $brush = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml([string]$op.color))
        $sf = New-Object System.Drawing.StringFormat
        $align = [string]$op.align
        if ($align -eq 'center') { $sf.Alignment = [System.Drawing.StringAlignment]::Center }
        elseif ($align -eq 'right') { $sf.Alignment = [System.Drawing.StringAlignment]::Far }
        else { $sf.Alignment = [System.Drawing.StringAlignment]::Near }
        $sf.LineAlignment = [System.Drawing.StringAlignment]::Near
        # 不裁剪/不省略：GDI+ 的字体度量略宽于画布时会吃掉行尾字符。
        $sf.FormatFlags = [System.Drawing.StringFormatFlags]::NoClip
        $sf.Trimming = [System.Drawing.StringTrimming]::None
        $sf.HotkeyPrefix = [System.Drawing.Text.HotkeyPrefix]::None
        $state = $g.Save()
        $g.TranslateTransform([single]$op.xMm, [single]$op.yMm)
        $g.RotateTransform([single]$op.rotation)
        if (-not [bool]$op.wrap) {
          # 单行文本不能给 DrawString 矩形，否则 GDI+ 会按框宽自动换行。
          # 点坐标重载下 Alignment 会把点当成文字中心/右边界；drawX 已按 align
          # 手算过一次，这里必须回到 Near，否则居中文案会被二次左移贴到纸最左边。
          $sf.Alignment = [System.Drawing.StringAlignment]::Near
          $textValue = [string]$op.text
          $spacingMm = [single]0
          if ($null -ne $op.charSpacingMm) { $spacingMm = [single]$op.charSpacingMm }
          if ($spacingMm -gt 0 -and $textValue.Length -gt 1) {
            # GDI+ 没有字符间距参数：逐字符用紧缩排版的 GenericTypographic 度量/绘制，
            # 以原 StringFormat 的整段宽度（含其边距）保持与不设字间距时同样的对齐口径。
            $sfTypo = [System.Drawing.StringFormat]::GenericTypographic.Clone()
            $fullWidth = $g.MeasureString($textValue, $font, [single]100000, $sf).Width
            $tightWidth = $g.MeasureString($textValue, $font, [single]100000, $sfTypo).Width
            $padding = [single][Math]::Max(0, $fullWidth - $tightWidth)
            $chars = @($textValue.ToCharArray())
            $totalWidth = [single]($fullWidth + $spacingMm * ($chars.Count - 1))
            $drawX = [single]0
            if ($align -eq 'center') { $drawX = [single](([single]$op.wMm - $totalWidth) / 2) }
            elseif ($align -eq 'right') { $drawX = [single]([single]$op.wMm - $totalWidth) }
            $cursorX = [single]($drawX + $padding / 2)
            foreach ($ch in $chars) {
              $g.DrawString([string]$ch, $font, $brush, $cursorX, [single]0, $sfTypo)
              $cursorX += [single]($g.MeasureString([string]$ch, $font, [single]100000, $sfTypo).Width + $spacingMm)
            }
            $sfTypo.Dispose()
          } else {
            $size = $g.MeasureString($textValue, $font, [single]100000, $sf)
            $drawX = [single]0
            if ($align -eq 'center') { $drawX = [single](([single]$op.wMm - $size.Width) / 2) }
            elseif ($align -eq 'right') { $drawX = [single]([single]$op.wMm - $size.Width) }
            $g.DrawString($textValue, $font, $brush, $drawX, [single]0, $sf)
          }
        } else {
          $rect = New-Object System.Drawing.RectangleF(0, 0, [single]$op.wMm, [single]$op.hMm)
          $g.DrawString([string]$op.text, $font, $brush, $rect, $sf)
        }
        $g.Restore($state)
        $brush.Dispose(); $font.Dispose(); $sf.Dispose()
      }
      'rect' {
        $color = [System.Drawing.ColorTranslator]::FromHtml([string]$op.color)
        $rect = New-Object System.Drawing.RectangleF([single]$op.xMm, [single]$op.yMm, [single]$op.wMm, [single]$op.hMm)
        if ([bool]$op.printBorder) {
          # 打印标签边框：按驱动实际可打印区域重新定位后内缩，避免先越界再被裁掉。
          # PrintableArea 单位是 1/100 英寸；Graphics 是毫米。
          $pa = $e.PageSettings.PrintableArea
          if ($pa.Width -gt 0 -and $pa.Height -gt 0) {
            $inset = 0.2
            if ($null -ne $op.insetMm) { $inset = [double]$op.insetMm }
            $px = [single]($pa.X * 25.4 / 100)
            $py = [single]($pa.Y * 25.4 / 100)
            $pw = [single]($pa.Width * 25.4 / 100)
            $ph = [single]($pa.Height * 25.4 / 100)
            $rect = New-Object System.Drawing.RectangleF(
              [single]($px + $inset),
              [single]($py + $inset),
              [single]([Math]::Max(0.1, $pw - $inset * 2)),
              [single]([Math]::Max(0.1, $ph - $inset * 2)))
          }
        }
        $radius = 0.0
        if ($null -ne $op.radiusMm) { $radius = [double]$op.radiusMm }
        if ($radius -gt 0) {
          # 圆角矩形必须原生描边：走位图会带白色背景，把框内已画好的内容整块盖掉。
          $r = [Math]::Min($radius, [Math]::Min($rect.Width, $rect.Height) / 2)
          $d = [single]($r * 2)
          $path = New-Object System.Drawing.Drawing2D.GraphicsPath
          $path.AddArc($rect.X, $rect.Y, $d, $d, 180, 90)
          $path.AddArc([single]($rect.Right - $d), $rect.Y, $d, $d, 270, 90)
          $path.AddArc([single]($rect.Right - $d), [single]($rect.Bottom - $d), $d, $d, 0, 90)
          $path.AddArc($rect.X, [single]($rect.Bottom - $d), $d, $d, 90, 90)
          $path.CloseFigure()
          if ([bool]$op.filled) {
            $brush = New-Object System.Drawing.SolidBrush($color)
            $g.FillPath($brush, $path)
            $brush.Dispose()
          } else {
            $pen = New-Object System.Drawing.Pen($color, [single]$op.strokeWidthMm)
            $g.DrawPath($pen, $path)
            $pen.Dispose()
          }
          $path.Dispose()
        } elseif ([bool]$op.filled) {
          $brush = New-Object System.Drawing.SolidBrush($color)
          $g.FillRectangle($brush, $rect)
          $brush.Dispose()
        } else {
          $pen = New-Object System.Drawing.Pen($color, [single]$op.strokeWidthMm)
          $g.DrawRectangle($pen, $rect.X, $rect.Y, $rect.Width, $rect.Height)
          $pen.Dispose()
        }
      }
      'line' {
        $pen = New-Object System.Drawing.Pen([System.Drawing.ColorTranslator]::FromHtml([string]$op.color), [single]$op.strokeWidthMm)
        if ($null -ne $op.dashMm -and $op.dashMm.Count -gt 1) {
          # Pen.DashPattern 的单位是画笔线宽倍数：把毫米节距换算成线宽倍数。
          $penWidthMm = [Math]::Max(0.01, [double]$op.strokeWidthMm)
          $dashPattern = @()
          foreach ($dashValue in $op.dashMm) {
            $dashPattern += [single]([Math]::Min(1000, [double]$dashValue / $penWidthMm))
          }
          $pen.DashPattern = [single[]]$dashPattern
        }
        $g.DrawLine($pen, [single]$op.x1Mm, [single]$op.y1Mm, [single]$op.x2Mm, [single]$op.y2Mm)
        $pen.Dispose()
      }
      'ellipse' {
        $color = [System.Drawing.ColorTranslator]::FromHtml([string]$op.color)
        $rect = New-Object System.Drawing.RectangleF([single]$op.xMm, [single]$op.yMm, [single]$op.wMm, [single]$op.hMm)
        if ([bool]$op.filled) {
          $brush = New-Object System.Drawing.SolidBrush($color)
          $g.FillEllipse($brush, $rect)
          $brush.Dispose()
        } else {
          $pen = New-Object System.Drawing.Pen($color, [single]$op.strokeWidthMm)
          $g.DrawEllipse($pen, $rect)
          $pen.Dispose()
        }
      }
      'image' {
        $dataUrl = [string]$op.dataUrl
        $comma = $dataUrl.IndexOf(',')
        if ($comma -lt 0) { throw 'Invalid bitmap data' }
        $bytes = [Convert]::FromBase64String($dataUrl.Substring($comma + 1))
        $ms = New-Object System.IO.MemoryStream(, $bytes)
        try {
          $img = [System.Drawing.Image]::FromStream($ms)
          $g.DrawImage($img, [single]$op.xMm, [single]$op.yMm, [single]$op.wMm, [single]$op.hMm)
          $img.Dispose()
        } finally {
          $ms.Dispose()
        }
      }
      default { throw ('Unknown drawing op: ' + $kind) }
    }
  }

  $script:pageIndex++
  $e.HasMorePages = $script:pageIndex -lt $job.pages.Count
})

$doc.Print()
Write-Output ('OK:' + $job.pages.Count)
`

export async function printGdiJob(job: GdiPrintJob): Promise<GdiPrintResult> {
  if (process.platform !== 'win32') return { ok: false, message: '原生 GDI 打印仅支持 Windows' }
  const invalid = validate(job)
  if (invalid) return { ok: false, message: invalid }
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-gdi-'))
  try {
    const jobPath = join(dir, 'job.json')
    const scriptPath = join(dir, 'print.ps1')
    await writeFile(jobPath, JSON.stringify(job), 'utf8')
    await writeFile(scriptPath, '﻿' + PS_SCRIPT, 'utf8')
    const { stdout } = await execFileAsync(
      POWERSHELL_EXE,
      ['-NoProfile', '-NonInteractive', '-Sta', '-ExecutionPolicy', 'Bypass', '-File', scriptPath, '-JobPath', jobPath],
      { timeout: 30000, windowsHide: true, maxBuffer: 1024 * 1024 }
    )
    const line = stdout.split(/\r?\n/).map((value) => value.trim()).filter(Boolean).pop() ?? ''
    if (line.startsWith('OK:')) return { ok: true, printedPages: Number(line.slice(3)) || job.pages.length }
    return { ok: false, message: line.slice(0, 500) || 'GDI 打印没有返回结果' }
  } catch (error) {
    const failure = error as { message?: string; stderr?: string | Buffer; stdout?: string | Buffer; killed?: boolean; signal?: string }
    if (failure.killed === true || failure.signal === 'SIGTERM') {
      return {
        ok: false,
        message: '原生 GDI 打印超时（打印机驱动 30 秒内没有响应）。请检查打印机是否在线/就绪、纸张尺寸与驱动是否匹配；打印程序会自动改用 Chromium 驱动重试。'
      }
    }
    const stderr = String(failure.stderr ?? '').trim()
    const stdout = String(failure.stdout ?? '').trim()
    const detail = stderr || stdout || failure.message || String(error)
    return { ok: false, message: detail.slice(0, 1500) }
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {})
  }
}

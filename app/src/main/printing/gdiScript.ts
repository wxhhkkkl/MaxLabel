export const gdiScript = String.raw`
function Send-Gdi($JobPath) {
  if (!('System.Drawing.Printing.PrintDocument' -as [type])) { Add-Type -AssemblyName System.Drawing }
  if ($JobPath) {
    $job = Get-Content -LiteralPath $JobPath -Raw -Encoding UTF8 | ConvertFrom-Json
  } else {
    # Prime the print classes during startup without calling Print().
    $job = @{widthMm=60; heightMm=40}
  }
  $doc = New-Object System.Drawing.Printing.PrintDocument
  try {
  if ($JobPath) { $doc.PrinterSettings.PrinterName = [string]$job.printerName }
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

  if (!$JobPath) { return }
  $doc.Print()
  Write-Output ('OK:' + $job.pages.Count)
  } finally { $doc.Dispose() }
}
`

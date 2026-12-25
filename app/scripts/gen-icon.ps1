Add-Type -AssemblyName System.Drawing
$out = Join-Path (Get-Location) "build"
if (!(Test-Path $out)) { New-Item -ItemType Directory -Path $out | Out-Null }
$px = 512
$bmp = [System.Drawing.Bitmap]::new($px, $px)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAlias
$g.Clear([System.Drawing.Color]::Transparent)
$rx = 16; $ry = 16; $rw = $px - 32; $rh = $px - 32
$radius = 90
$d = $radius * 2
$path = [System.Drawing.Drawing2D.GraphicsPath]::new()
$path.AddArc($rx, $ry, $d, $d, 180, 90)
$path.AddArc($rx + $rw - $d, $ry, $d, $d, 270, 90)
$path.AddArc($rx + $rw - $d, $ry + $rh - $d, $d, $d, 0, 90)
$path.AddArc($rx, $ry + $rh - $d, $d, $d, 90, 90)
$path.CloseFigure()
$c1 = [System.Drawing.Color]::FromArgb(255, 34, 189, 237)
$c2 = [System.Drawing.Color]::FromArgb(255, 18, 132, 175)
$fill = [System.Drawing.Drawing2D.LinearGradientBrush]::new([System.Drawing.Rectangle]::new($rx, $ry, $rw, $rh), $c1, $c2, 45.0)
$g.FillPath($fill, $path)
$pen = [System.Drawing.Pen]::new([System.Drawing.Color]::White, 20)
$g.DrawLine($pen, 140, 370, 140, 160)
$g.DrawLine($pen, 140, 160, 256, 310)
$g.DrawLine($pen, 256, 310, 372, 160)
$g.DrawLine($pen, 372, 160, 372, 370)
$bp = [System.Drawing.Pen]::new([System.Drawing.Color]::White, 14)
$y = 396
$xs = @(140, 170, 200, 230, 260, 290, 320, 350)
$ws2 = @(24, 14, 30, 18, 26, 14, 32, 16)
for ($i = 0; $i -lt $xs.Count; $i++) {
  $g.DrawLine($bp, $xs[$i], $y, $xs[$i] + $ws2[$i], $y)
}
$iconFile = Join-Path $out "icon.png"
$bmp.Save($iconFile, [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose(); $pen.Dispose(); $bp.Dispose(); $path.Dispose()
Write-Host "icon.png generated: $((Get-Item $iconFile).Length) bytes"


# Template document with a folded corner, brand mark and barcode.
$doc = [System.Drawing.Bitmap]::new($px, $px)
$g = [System.Drawing.Graphics]::FromImage($doc)
$g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$g.Clear([System.Drawing.Color]::Transparent)
$page = [System.Drawing.Drawing2D.GraphicsPath]::new()
$page.AddArc(60, 14, 60, 60, 180, 90)
$page.AddLine(90, 14, 322, 14)
$page.AddLine(322, 14, 452, 144)
$page.AddArc(392, 438, 60, 60, 0, 90)
$page.AddArc(60, 438, 60, 60, 90, 90)
$page.CloseFigure()
$paper = [System.Drawing.Drawing2D.LinearGradientBrush]::new($page.GetBounds(), [System.Drawing.Color]::White, [System.Drawing.Color]::FromArgb(216, 242, 255), 90.0)
$border = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(45, 134, 179), 12)
$border.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
$g.FillPath($paper, $page)
$g.DrawPath($border, $page)
$fold = [System.Drawing.Drawing2D.GraphicsPath]::new()
$fold.AddLine(317, 10, 456, 149)
$fold.AddArc(317, 101, 48, 48, 90, 90)
$fold.CloseFigure()
$g.FillPath($fill, $fold)
$mark = [System.Drawing.Pen]::new($fill, 33)
$mark.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
$g.DrawLines($mark, [System.Drawing.Point[]]@(
  [System.Drawing.Point]::new(142, 337), [System.Drawing.Point]::new(142, 184),
  [System.Drawing.Point]::new(256, 300), [System.Drawing.Point]::new(370, 184),
  [System.Drawing.Point]::new(370, 337)
))
$ink = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(12, 82, 131))
$x = 124
foreach ($width in @(25, 10, 17, 33, 14, 24, 10, 18, 25)) {
  $g.FillRectangle($ink, $x, 378, $width, 63)
  $x += $width + 11
}
$g.Dispose()
foreach ($resource in @($paper, $border, $page, $fold, $mark, $ink, $fill)) { $resource.Dispose() }

# Windows Vista and later accept PNG frames in ICO files.
function Write-MaxLabelIcon([System.Drawing.Bitmap]$source, [string]$file) {
  $sizes = @(16, 20, 24, 32, 40, 48, 64, 96, 128, 256)
  $stream = [System.IO.MemoryStream]::new()
  $writer = [System.IO.BinaryWriter]::new($stream)
  $writer.Write([uint16]0)
  $writer.Write([uint16]1)
  $writer.Write([uint16]$sizes.Count)
  $offset = 6 + 16 * $sizes.Count
  foreach ($size in $sizes) {
    $frame = [System.Drawing.Bitmap]::new($size, $size)
    $graphics = [System.Drawing.Graphics]::FromImage($frame)
    $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::Half
    $graphics.DrawImage($source, 0, 0, $size, $size)
    $graphics.Dispose()
    $png = [System.IO.MemoryStream]::new()
    $frame.Save($png, [System.Drawing.Imaging.ImageFormat]::Png)
    $frame.Dispose()
    $writer.Write([byte]($size % 256))
    $writer.Write([byte]($size % 256))
    $writer.Write([uint16]0)
    $writer.Write([uint16]1)
    $writer.Write([uint16]32)
    $writer.Write([uint32]$png.Length)
    $writer.Write([uint32]$offset)
    $next = $stream.Position
    $stream.Position = $offset
    $writer.Write($png.ToArray())
    $offset += $png.Length
    $stream.Position = $next
    $png.Dispose()
  }
  [System.IO.File]::WriteAllBytes($file, $stream.ToArray())
  $writer.Dispose()
  $stream.Dispose()
}
Write-MaxLabelIcon $doc (Join-Path $out 'msdx.ico')
$doc.Dispose()
$bmp.Dispose()

# 產生 App 圖示（紅底白色警告三角形）→ site/icons
param([string]$OutDir = "$PSScriptRoot\..\site\icons")
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$OutDir = (Resolve-Path $OutDir).Path

function New-Icon([int]$size, [double]$scale, [bool]$rounded, [string]$file) {
  $bmp = New-Object System.Drawing.Bitmap($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'; $g.PixelOffsetMode = 'HighQuality'
  $g.Clear([System.Drawing.Color]::Transparent)
  $red = [System.Drawing.Color]::FromArgb(255, 198, 40, 40)
  $bg = New-Object System.Drawing.SolidBrush($red)
  if ($rounded) {
    $r = [int]($size * 0.2); $d = $r * 2
    $p = New-Object System.Drawing.Drawing2D.GraphicsPath
    $p.AddArc(0, 0, $d, $d, 180, 90); $p.AddArc($size - $d - 1, 0, $d, $d, 270, 90)
    $p.AddArc($size - $d - 1, $size - $d - 1, $d, $d, 0, 90); $p.AddArc(0, $size - $d - 1, $d, $d, 90, 90); $p.CloseFigure()
    $g.FillPath($bg, $p)
  } else { $g.FillRectangle($bg, 0, 0, $size, $size) }

  # 三角形（圓角）
  $s = $size * $scale; $cx = $size / 2; $cy = $size / 2 + $s * 0.04
  $h = $s * 0.86
  $top = New-Object System.Drawing.PointF([float]$cx, [float]($cy - $h / 2))
  $bl = New-Object System.Drawing.PointF([float]($cx - $s / 2), [float]($cy + $h / 2))
  $br = New-Object System.Drawing.PointF([float]($cx + $s / 2), [float]($cy + $h / 2))
  $tri = New-Object System.Drawing.Drawing2D.GraphicsPath
  $tri.AddPolygon([System.Drawing.PointF[]]@($top, $br, $bl))
  $white = [System.Drawing.Color]::White
  $pen = New-Object System.Drawing.Pen($white, [float]($s * 0.09)); $pen.LineJoin = 'Round'
  $g.FillPath((New-Object System.Drawing.SolidBrush($white)), $tri); $g.DrawPath($pen, $tri)

  # 驚嘆號
  $rb = New-Object System.Drawing.SolidBrush($red)
  $w = $s * 0.11; $barTop = $cy - $h * 0.18; $barH = $h * 0.36
  $bar = New-Object System.Drawing.Drawing2D.GraphicsPath
  $rr = $w / 2
  $bar.AddArc([float]($cx - $w / 2), [float]$barTop, [float]$w, [float]$w, 180, 180)
  $bar.AddLine([float]($cx + $w / 2), [float]($barTop + $rr), [float]($cx + $w * 0.35), [float]($barTop + $barH))
  $bar.AddLine([float]($cx - $w * 0.35), [float]($barTop + $barH), [float]($cx - $w / 2), [float]($barTop + $rr))
  $bar.CloseFigure()
  $g.FillPath($rb, $bar)
  $dot = $w * 1.0
  $g.FillEllipse($rb, [float]($cx - $dot / 2), [float]($barTop + $barH + $h * 0.06), [float]$dot, [float]$dot)

  $g.Dispose()
  $path = Join-Path $OutDir $file
  $bmp.Save($path, [System.Drawing.Imaging.ImageFormat]::Png); $bmp.Dispose()
  "$file ${size}x${size}"
}
New-Icon 192 0.66 $true  'icon-192.png'
New-Icon 512 0.66 $true  'icon-512.png'
New-Icon 512 0.52 $false 'icon-maskable-512.png'
New-Icon 180 0.62 $false 'apple-touch-icon.png'

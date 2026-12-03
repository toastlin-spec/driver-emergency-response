# 證件影像處理：運送證遮蔽個資、桶槽證轉正裁切壓縮
# 原始檔放在專案上一層資料夾（不進 Git）；輸出到 site/files/certs
# 用法：powershell -File tools\process-images.ps1
param(
  [string]$SrcDir = (Resolve-Path "$PSScriptRoot\..\..").Path,
  [string]$OutDir = "$PSScriptRoot\..\site\files\certs",
  [string]$PdfImgDir = "$env:TEMP\eapp-pdfimg"
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
New-Item -ItemType Directory -Force -Path $OutDir, $PdfImgDir | Out-Null

$codec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }
function Save-Jpeg($bmp, $path, [int]$q = 80) {
  $ep = New-Object System.Drawing.Imaging.EncoderParameters(1)
  $ep.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter([System.Drawing.Imaging.Encoder]::Quality, [long]$q)
  $bmp.Save($path, $codec, $ep)
}
function Load-Bitmap($path) {
  # 讀進記憶體再開，避免鎖住原檔
  $bytes = [IO.File]::ReadAllBytes($path)
  $ms = New-Object IO.MemoryStream(, $bytes)
  $img = [System.Drawing.Image]::FromStream($ms)
  $bmp = New-Object System.Drawing.Bitmap($img)
  $img.Dispose(); $ms.Dispose()
  $bmp
}
function Crop-Resize($bmp, $x, $y, $w, $h, [int]$maxSide = 1400, [double]$up = 1.0) {
  $w = [math]::Min($w, $bmp.Width - $x); $h = [math]::Min($h, $bmp.Height - $y)
  $s = [math]::Min($up, $maxSide / [math]::Max($w, $h))
  $nw = [int]($w * $s); $nh = [int]($h * $s)
  $out = New-Object System.Drawing.Bitmap($nw, $nh)
  $g = [System.Drawing.Graphics]::FromImage($out)
  $g.InterpolationMode = 'HighQualityBicubic'; $g.SmoothingMode = 'HighQuality'; $g.PixelOffsetMode = 'HighQuality'
  $g.DrawImage($bmp, (New-Object System.Drawing.Rectangle(0, 0, $nw, $nh)), (New-Object System.Drawing.Rectangle($x, $y, $w, $h)), 'Pixel')
  $g.Dispose()
  $out
}

# ---------- 危險物品運送人員訓練證明書：遮蔽 身分證、出生日期、住址 ----------
# masks：遮蔽框 [x, y, w, h]，座標以「裁切後、放大前」的圖為準
# crop（選填）：原圖是手機拍照、含其他證件時，先裁出證明書 [x, y, w, h]
# scale（選填，預設 3）：小圖放大倍數；font（選填）：「已遮蔽」字級（像素）
$drivers = @(
  @{ src = '陳健明危險物品運送合格證.png';  out = 'driver-chen.jpg'; masks = @(@(52, 27, 80, 32), @(52, 91, 80, 32), @(52, 126, 282, 18)) },
  @{ src = '吳泰霖危險物品運送合格證.jfif'; out = 'driver-wu.jpg';   masks = @(@(54, 27, 66, 21), @(54, 68, 66, 30), @(54, 98, 233, 17)) },
  @{ src = '葉瑞麟危險物品運送合格證.jfif'; out = 'driver-yeh.jpg';  masks = @(@(45, 42, 92, 32), @(44, 107, 93, 34), @(44, 139, 311, 22)) },
  @{ src = '賴熠頡危險物品運送合格證.jpg';  out = 'driver-lai.jpg';  crop = @(180, 170, 1112, 800); scale = 1; font = 30
     masks = @(@(168, 190, 276, 95), @(168, 350, 276, 95), @(168, 446, 917, 50)) }
)
foreach ($d in $drivers) {
  $bmp = Load-Bitmap (Join-Path $SrcDir $d.src)
  if ($d.crop) { $c = $d.crop; $cropped = Crop-Resize $bmp $c[0] $c[1] $c[2] $c[3] 99999; $bmp.Dispose(); $bmp = $cropped }
  $scale = $(if ($d.scale) { $d.scale } else { 3 })   # 小圖放大讓手機上看得清楚
  $fontPx = [float]$(if ($d.font) { $d.font } else { 9 * $scale })
  $big2 = New-Object System.Drawing.Bitmap(($bmp.Width * $scale), ($bmp.Height * $scale))
  $g = [System.Drawing.Graphics]::FromImage($big2)
  $g.InterpolationMode = 'HighQualityBicubic'; $g.PixelOffsetMode = 'HighQuality'
  $g.DrawImage($bmp, 0, 0, $big2.Width, $big2.Height)
  $brush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 38, 50, 56))
  $font = New-Object System.Drawing.Font('Microsoft JhengHei', $fontPx, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
  $fb = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::White)
  foreach ($m in $d.masks) {
    $r = New-Object System.Drawing.Rectangle(($m[0] * $scale), ($m[1] * $scale), ($m[2] * $scale), ($m[3] * $scale))
    $g.FillRectangle($brush, $r)
    $g.DrawString('已遮蔽', $font, $fb, [float]($r.X + 6), [float]($r.Y + ($r.Height - $fontPx) / 2 - 2))
  }
  $g.Dispose()
  Save-Jpeg $big2 (Join-Path $OutDir $d.out) 82
  "driver -> $($d.out)  $($big2.Width)x$($big2.Height)"
  $big2.Dispose(); $bmp.Dispose()
}

# ---------- 桶槽合格證 ----------
# rot: 0 不轉；270 = 逆時針 90 度（原圖卡片頂端在右側）
$pdfs = @('HBA-3260', 'HBA-3287', 'HBA3276')
foreach ($p in $pdfs) {
  $pdf = Join-Path $SrcDir "桶槽合格證$p.pdf"
  & "$PSScriptRoot\pdf-to-images.ps1" -Pdf $pdf -OutDir $PdfImgDir -Width 2400 -Prefix ($p.Replace('-', '').ToLower() + '_') | Out-Null
}
$tanks = @(
  @{ src = "$PdfImgDir\hba3260_1.jpg";  out = 'tank-hba3260.jpg'; crop = @(1650, 0, 750, 1068); rot = 270 },
  @{ src = "$PdfImgDir\hba3287_1.jpg";  out = 'tank-hba3287.jpg'; crop = @(1530, 99, 870, 618);  rot = 0 },
  @{ src = "$PdfImgDir\hba3276_1.jpg";  out = 'tank-hba3276.jpg'; crop = @(897, 183, 1503, 1074); rot = 0 },
  # HBA-3286：115.04.14 新證（手機翻拍、解析度低，放大 3 倍讓手機全螢幕看得清楚）
  @{ src = (Join-Path $SrcDir '桶槽合格證汽油HBA3286_118.png'); out = 'tank-hba3286.jpg'; crop = @(0, 0, 303, 225); rot = 0; up = 3 },
  @{ src = (Join-Path $SrcDir '桶槽合格證汽油275D.jpg');   out = 'tank-275d.jpg';    crop = @(40, 30, 1060, 1440); rot = 270 },
  @{ src = (Join-Path $SrcDir '桶槽合格證汽油HC073.jpg');  out = 'tank-hc073.jpg';   crop = @(90, 395, 960, 665);  rot = 0 },
  @{ src = (Join-Path $SrcDir '桶槽合格證柴油185D.jpg');   out = 'tank-185d.jpg';    crop = @(190, 25, 995, 680);  rot = 0 },
  @{ src = (Join-Path $SrcDir '桶槽合格證柴油205D.jpg');   out = 'tank-205d.jpg';    crop = @(30, 455, 1030, 725); rot = 0 },
  @{ src = (Join-Path $SrcDir '桶槽合格證柴油HC082.jpg');  out = 'tank-hc082.jpg';   crop = @(100, 590, 910, 640); rot = 0 }
)
foreach ($t in $tanks) {
  $bmp = Load-Bitmap $t.src
  $c = $t.crop
  $out = Crop-Resize $bmp $c[0] $c[1] $c[2] $c[3] 1400 $(if ($t.up) { [double]$t.up } else { 1.0 })
  if ($t.rot -eq 270) { $out.RotateFlip([System.Drawing.RotateFlipType]::Rotate270FlipNone) }
  if ($t.rot -eq 90) { $out.RotateFlip([System.Drawing.RotateFlipType]::Rotate90FlipNone) }
  Save-Jpeg $out (Join-Path $OutDir $t.out) 78
  "tank -> $($t.out)  $($out.Width)x$($out.Height)"
  $out.Dispose(); $bmp.Dispose()
}

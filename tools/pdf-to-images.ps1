# PDF 每頁轉成 JPG（使用 Windows 內建 Windows.Data.Pdf，不需安裝其他軟體）
# 用法：powershell -File pdf-to-images.ps1 -Pdf "C:\a.pdf" -OutDir "C:\out" [-Width 1400] [-Prefix p] [-Quality 82]
param(
  [Parameter(Mandatory)] [string]$Pdf,
  [Parameter(Mandatory)] [string]$OutDir,
  [int]$Width = 1400,
  [string]$Prefix = 'p',
  [int]$Quality = 82
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
Add-Type -AssemblyName System.Drawing
$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
$null = [Windows.Data.Pdf.PdfDocument, Windows.Data.Pdf, ContentType = WindowsRuntime]
$null = [Windows.Data.Pdf.PdfPageRenderOptions, Windows.Data.Pdf, ContentType = WindowsRuntime]
$null = [Windows.Storage.Streams.InMemoryRandomAccessStream, Windows.Storage.Streams, ContentType = WindowsRuntime]

$ext = [System.WindowsRuntimeSystemExtensions].GetMethods()
$asTaskOp = $ext | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' } | Select-Object -First 1
$asTaskAct = $ext | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncAction' } | Select-Object -First 1
function Wait-Op($op, [Type]$t) { $task = $asTaskOp.MakeGenericMethod($t).Invoke($null, @($op)); $task.Wait(-1) | Out-Null; $task.Result }
function Wait-Act($op) { $task = $asTaskAct.Invoke($null, @($op)); $task.Wait(-1) | Out-Null }

$Pdf = (Resolve-Path -LiteralPath $Pdf).Path
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$file = Wait-Op ([Windows.Storage.StorageFile]::GetFileFromPathAsync($Pdf)) ([Windows.Storage.StorageFile])
$doc = Wait-Op ([Windows.Data.Pdf.PdfDocument]::LoadFromFileAsync($file)) ([Windows.Data.Pdf.PdfDocument])

$codec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }
$ep = New-Object System.Drawing.Imaging.EncoderParameters(1)
$ep.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter([System.Drawing.Imaging.Encoder]::Quality, [long]$Quality)

for ($i = 0; $i -lt $doc.PageCount; $i++) {
  $page = $doc.GetPage($i)
  $opts = New-Object Windows.Data.Pdf.PdfPageRenderOptions
  $opts.DestinationWidth = [uint32]$Width
  $opts.DestinationHeight = [uint32][math]::Round($Width * $page.Size.Height / $page.Size.Width)
  $ras = New-Object Windows.Storage.Streams.InMemoryRandomAccessStream
  Wait-Act ($page.RenderToStreamAsync($ras, $opts))
  $net = [System.IO.WindowsRuntimeStreamExtensions]::AsStream($ras)
  $net.Position = 0
  $png = [System.Drawing.Image]::FromStream($net)
  # 透明底改白底
  $bmp = New-Object System.Drawing.Bitmap($png.Width, $png.Height)
  $g = [System.Drawing.Graphics]::FromImage($bmp); $g.Clear([System.Drawing.Color]::White); $g.DrawImage($png, 0, 0, $png.Width, $png.Height); $g.Dispose()
  $out = Join-Path $OutDir ('{0}{1}.jpg' -f $Prefix, ($i + 1))
  $bmp.Save($out, $codec, $ep)
  "{0}  {1}x{2}" -f $out, $bmp.Width, $bmp.Height
  $bmp.Dispose(); $png.Dispose(); $net.Dispose(); $page.Dispose()
}

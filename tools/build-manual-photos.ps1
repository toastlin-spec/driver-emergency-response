# 運務員手冊（Q2T002）照片：從 PDF 頁面自動裁出每一步的照片（保留紅圈），把臉打馬賽克，存到 site/files/manual/
# 用法：powershell -ExecutionPolicy Bypass -File tools\build-manual-photos.ps1 [-Pdf 路徑] [-Check 資料夾]
#   -Pdf    預設找上一層資料夾檔名含 Q2T002 的 PDF
#   -Check  另存「標出偵測框的整頁圖」與「未打馬賽克的照片」到這個資料夾，方便用眼睛檢查
# 手冊改版時：確認下面 $Pages 的頁碼與張數，跑一次 -Check，再依新照片調整 $Faces 的馬賽克位置
param([string]$Pdf, [string]$Check)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
Add-Type -AssemblyName System.Drawing
$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
$null = [Windows.Data.Pdf.PdfDocument, Windows.Data.Pdf, ContentType = WindowsRuntime]
$null = [Windows.Data.Pdf.PdfPageRenderOptions, Windows.Data.Pdf, ContentType = WindowsRuntime]
$null = [Windows.Storage.Streams.InMemoryRandomAccessStream, Windows.Storage.Streams, ContentType = WindowsRuntime]

Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;

public static class ManualPhotos {
  static byte[] Pixels(Bitmap b, out int stride) {
    var d = b.LockBits(new Rectangle(0, 0, b.Width, b.Height), ImageLockMode.ReadOnly, PixelFormat.Format24bppRgb);
    stride = d.Stride;
    var a = new byte[stride * b.Height];
    Marshal.Copy(d.Scan0, a, 0, a.Length);
    b.UnlockBits(d);
    return a;
  }

  // 找出頁面上的照片：以 cell×cell 小方塊計算「非白色」比例，連成一塊的大區域就是照片。
  // 表格線、文字太細，不會被當成照片；同一格裡被亮部切開的碎片再合併。
  // 回傳 [x, y, w, h]，順序為由上而下、先左後右（和手冊步驟順序相同）
  public static List<int[]> Find(Bitmap b, int cell, double fill, int minSide) {
    int st; var a = Pixels(b, out st);
    int W = b.Width, H = b.Height, gx = W / cell, gy = H / cell;
    var dense = new bool[gx, gy];
    for (int by = 0; by < gy; by++)
      for (int bx = 0; bx < gx; bx++) {
        int n = 0;
        for (int y = by * cell; y < (by + 1) * cell; y++) {
          int o = y * st + bx * cell * 3;
          for (int x = 0; x < cell; x++, o += 3) if (a[o] + a[o + 1] + a[o + 2] < 660) n++;
        }
        dense[bx, by] = n >= fill * cell * cell;
      }
    var seen = new bool[gx, gy];
    var parts = new List<int[]>();
    var stack = new Stack<int>();
    for (int y0 = 0; y0 < gy; y0++)
      for (int x0 = 0; x0 < gx; x0++) {
        if (!dense[x0, y0] || seen[x0, y0]) continue;
        int x1 = x0, x2 = x0, y1 = y0, y2 = y0, cnt = 0;
        seen[x0, y0] = true; stack.Push(y0 * gx + x0);
        while (stack.Count > 0) {
          int p = stack.Pop(), px = p % gx, py = p / gx; cnt++;
          if (px < x1) x1 = px; if (px > x2) x2 = px; if (py < y1) y1 = py; if (py > y2) y2 = py;
          for (int dy = -1; dy <= 1; dy++)
            for (int dx = -1; dx <= 1; dx++) {
              int nx = px + dx, ny = py + dy;
              if (nx < 0 || ny < 0 || nx >= gx || ny >= gy || seen[nx, ny] || !dense[nx, ny]) continue;
              seen[nx, ny] = true; stack.Push(ny * gx + nx);
            }
        }
        if (cnt >= 12) parts.Add(new int[] { x1 * cell, y1 * cell, (x2 + 1) * cell, (y2 + 1) * cell });
      }
    // 同一欄（左半／右半）且上下重疊或很接近的碎片合併
    int mid = W / 2;
    bool merged = true;
    while (merged) {
      merged = false;
      for (int i = 0; i < parts.Count && !merged; i++)
        for (int j = i + 1; j < parts.Count && !merged; j++) {
          int[] p = parts[i], q = parts[j];
          bool sameSide = ((p[0] + p[2]) / 2 < mid) == ((q[0] + q[2]) / 2 < mid);
          int vgap = Math.Max(p[1], q[1]) - Math.Min(p[3], q[3]);
          if (sameSide && vgap < 30) {
            parts[i] = new int[] { Math.Min(p[0], q[0]), Math.Min(p[1], q[1]), Math.Max(p[2], q[2]), Math.Max(p[3], q[3]) };
            parts.RemoveAt(j); merged = true;
          }
        }
    }
    var res = new List<int[]>();
    foreach (var p in parts) {
      int l = p[0], t = p[1], r = p[2], btm = p[3];
      // 框內若有表格的橫線（例如誤併到下一列的粗體字），在線上切開，只留最大的一段
      Cut(a, st, ref t, ref btm, W / 10, W * 9 / 10, true);
      if (r - l < minSide || btm - t < minSide) continue;
      // 往外擴張到照片邊緣：下一條線若幾乎全白（照片和表格線之間的留白）或是表格線，就停
      for (int k = 0; k < 40 && t > 0 && !Edge(a, st, l, r, t - 1, true); k++) t--;
      for (int k = 0; k < 40 && btm < H - 1 && !Edge(a, st, l, r, btm, true); k++) btm++;
      for (int k = 0; k < 40 && l > 0 && !Edge(a, st, t, btm, l - 1, false); k++) l--;
      for (int k = 0; k < 40 && r < W - 1 && !Edge(a, st, t, btm, r, false); k++) r++;
      res.Add(new int[] { l, t, r - l, btm - t });
    }
    res.Sort((p, q) => {
      int cy = (p[1] + p[3] / 2) - (q[1] + q[3] / 2);
      if (Math.Abs(cy) > 80) return cy;
      return p[0] - q[0];
    });
    return res;
  }

  static bool Dark(byte[] a, int st, int from, int to, int at, bool row) {
    if (at < 0 || (row ? (at + 1) * st > a.Length : at * 3 + 2 >= st)) return false;
    int n = 0, k = 0;
    for (int i = from; i < to; i++) {
      int o = row ? at * st + i * 3 : i * st + at * 3;
      n++; if (a[o] + a[o + 1] + a[o + 2] < 300) k++;
    }
    return n > 0 && k >= n * 0.8;
  }

  // lo～hi 之間遇到表格線就切開，保留最長的一段。表格線橫跨整個表格（from～to 取頁面中間 80%），
  // 照片裡的暗線不會連到另一欄的留白，所以不會被誤判
  static void Cut(byte[] a, int st, ref int lo, ref int hi, int from, int to, bool row) {
    int bestLo = lo, bestHi = hi, bestLen = -1, segLo = lo;
    for (int i = lo; i <= hi; i++) {
      bool line = i == hi || Dark(a, st, from, to, i, row);
      if (!line) continue;
      if (i - segLo > bestLen) { bestLen = i - segLo; bestLo = segLo; bestHi = i; }
      segLo = i + 1;
    }
    lo = bestLo; hi = bestHi;
  }

  // 這條線是否為照片外緣：幾乎全白（留白）或幾乎全黑（表格線）
  static bool Edge(byte[] a, int st, int from, int to, int at, bool row) {
    int n = 0, w = 0, k = 0;
    for (int i = from; i < to; i++) {
      int o = row ? at * st + i * 3 : i * st + at * 3;
      int s = a[o] + a[o + 1] + a[o + 2];
      n++; if (s >= 735) w++; else if (s < 300) k++;
    }
    return n == 0 || w >= n * 0.95 || k >= n * 0.8;
  }

  // 把 (x0,y0)-(x1,y1)（0～1 的比例）範圍打馬賽克
  public static void Pixelate(Bitmap b, double fx0, double fy0, double fx1, double fy1, int block) {
    int x0 = (int)(fx0 * b.Width), y0 = (int)(fy0 * b.Height), x1 = (int)Math.Ceiling(fx1 * b.Width), y1 = (int)Math.Ceiling(fy1 * b.Height);
    x0 = Math.Max(0, x0); y0 = Math.Max(0, y0); x1 = Math.Min(b.Width, x1); y1 = Math.Min(b.Height, y1);
    var d = b.LockBits(new Rectangle(0, 0, b.Width, b.Height), ImageLockMode.ReadWrite, PixelFormat.Format24bppRgb);
    int st = d.Stride; var a = new byte[st * b.Height];
    Marshal.Copy(d.Scan0, a, 0, a.Length);
    for (int by = y0; by < y1; by += block)
      for (int bx = x0; bx < x1; bx += block) {
        int ey = Math.Min(by + block, y1), ex = Math.Min(bx + block, x1), n = 0; long s0 = 0, s1 = 0, s2 = 0;
        for (int y = by; y < ey; y++) for (int x = bx; x < ex; x++) { int o = y * st + x * 3; s0 += a[o]; s1 += a[o + 1]; s2 += a[o + 2]; n++; }
        if (n == 0) continue;
        for (int y = by; y < ey; y++) for (int x = bx; x < ex; x++) { int o = y * st + x * 3; a[o] = (byte)(s0 / n); a[o + 1] = (byte)(s1 / n); a[o + 2] = (byte)(s2 / n); }
      }
    Marshal.Copy(a, 0, d.Scan0, a.Length);
    b.UnlockBits(d);
  }
}
'@

# PDF 頁碼（從 1 起算）→ 檔名前綴與照片張數（順序同手冊步驟）
$Pages = @(
  @{ page = 13; prefix = 'm23-';  n = 4; first = 1 },  # 2.3 C 級防護衣著裝 ①～④
  @{ page = 14; prefix = 'm23-';  n = 8; first = 5 },  # 2.3 ⑤～⑫
  @{ page = 15; prefix = 'm24-';  n = 5; first = 1 },  # 2.4 C 級防護衣脫除
  @{ page = 26; prefix = 'm71u-'; n = 6; first = 1 },  # 7.1 上曳引車駕駛室
  @{ page = 27; prefix = 'm71d-'; n = 5; first = 1 },  # 7.1 下曳引車駕駛室
  @{ page = 28; prefix = 'm72u-'; n = 4; first = 1 },  # 7.2 上曳引車工作平台
  @{ page = 29; prefix = 'm72d-'; n = 5; first = 1 },  # 7.2 下曳引車工作平台
  @{ page = 30; prefix = 'm73u-'; n = 6; first = 1 },  # 7.3 上貨櫃平台
  @{ page = 31; prefix = 'm73d-'; n = 6; first = 1 }   # 7.3 下貨櫃平台
)

# 臉部馬賽克：檔名 → 一或多個範圍 @(x0, y0, x1, y1)（照片寬高的比例 0～1）
# 背對鏡頭、看不到臉的照片不列。防毒面具的照片只遮眼睛以上，面具和護目鏡外框要看得到
$Faces = @{
  'm23-2.jpg'  = @(, @(0.60, 0.20, 0.88, 0.38))
  'm23-3.jpg'  = @(, @(0.12, 0.06, 0.36, 0.24))
  'm23-4.jpg'  = @(, @(0.20, 0.50, 0.80, 0.66))
  'm23-6.jpg'  = @(, @(0.24, 0.12, 0.76, 0.42))
  'm23-7.jpg'  = @(, @(0.24, 0.08, 0.78, 0.40))
  'm23-8.jpg'  = @(, @(0.30, 0.15, 0.70, 0.45))
  'm23-9.jpg'  = @(@(0.15, 0.42, 0.37, 0.56), @(0.62, 0.36, 0.83, 0.56))
  'm23-10.jpg' = @(@(0.13, 0.22, 0.28, 0.37), @(0.67, 0.22, 0.82, 0.37))
  'm23-12.jpg' = @(, @(0.30, 0.38, 0.66, 0.50))
  'm24-1.jpg'  = @(@(0.15, 0.13, 0.31, 0.30), @(0.64, 0.24, 0.79, 0.37))
  'm24-2.jpg'  = @(@(0.10, 0.12, 0.22, 0.27), @(0.46, 0.12, 0.58, 0.27), @(0.79, 0.12, 0.92, 0.28))
  'm71u-4.jpg' = @(, @(0.66, 0.14, 0.78, 0.29))
  'm71u-5.jpg' = @(, @(0.65, 0.18, 0.79, 0.33))
  'm71d-1.jpg' = @(, @(0.30, 0.18, 0.48, 0.42))
  'm71d-2.jpg' = @(, @(0.32, 0.20, 0.43, 0.33))
  'm72u-1.jpg' = @(, @(0.57, 0.06, 0.68, 0.20))
  'm72u-3.jpg' = @(, @(0.42, 0.06, 0.53, 0.17))
  'm72d-1.jpg' = @(, @(0.58, 0.12, 0.67, 0.23))
  'm72d-2.jpg' = @(, @(0.54, 0.18, 0.64, 0.29))
  'm72d-3.jpg' = @(, @(0.54, 0.40, 0.61, 0.52))
  'm72d-4.jpg' = @(, @(0.59, 0.33, 0.67, 0.45))
  'm72d-5.jpg' = @(, @(0.59, 0.35, 0.67, 0.48))
  'm73u-1.jpg' = @(, @(0.07, 0.67, 0.20, 0.81))
  'm73u-2.jpg' = @(, @(0.22, 0.41, 0.33, 0.55))
  'm73u-3.jpg' = @(, @(0.18, 0.28, 0.27, 0.40))
  'm73u-6.jpg' = @(, @(0.38, 0.22, 0.47, 0.33))
  'm73d-1.jpg' = @(, @(0.47, 0.20, 0.56, 0.33))
  'm73d-3.jpg' = @(, @(0.27, 0.19, 0.35, 0.30))
  'm73d-4.jpg' = @(, @(0.28, 0.14, 0.37, 0.27))
  'm73d-6.jpg' = @(, @(0.22, 0.23, 0.31, 0.34))
}

$Width = 1300      # 頁面算圖寬度（手冊內嵌照片原始只有約 200 px，再大也不會更清楚）
$MaxW = 460        # 輸出照片最大寬度
$Quality = 80

$root = (Resolve-Path "$PSScriptRoot\..").Path
if (-not $Pdf) {
  $Pdf = Get-ChildItem (Split-Path $root -Parent) -Filter '*Q2T002*.pdf' | Sort-Object LastWriteTime -Descending | Select-Object -First 1 -ExpandProperty FullName
  if (-not $Pdf) { throw '上一層資料夾找不到檔名含 Q2T002 的 PDF' }
}
$out = Join-Path $root 'site\files\manual'
New-Item -ItemType Directory -Force -Path $out | Out-Null
if ($Check) { New-Item -ItemType Directory -Force -Path $Check | Out-Null }

$ext = [System.WindowsRuntimeSystemExtensions].GetMethods()
$asTaskOp = $ext | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' } | Select-Object -First 1
$asTaskAct = $ext | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncAction' } | Select-Object -First 1
function Wait-Op($op, [Type]$t) { $task = $asTaskOp.MakeGenericMethod($t).Invoke($null, @($op)); $task.Wait(-1) | Out-Null; $task.Result }
function Wait-Act($op) { $task = $asTaskAct.Invoke($null, @($op)); $task.Wait(-1) | Out-Null }

$file = Wait-Op ([Windows.Storage.StorageFile]::GetFileFromPathAsync((Resolve-Path -LiteralPath $Pdf).Path)) ([Windows.Storage.StorageFile])
$doc = Wait-Op ([Windows.Data.Pdf.PdfDocument]::LoadFromFileAsync($file)) ([Windows.Data.Pdf.PdfDocument])
$codec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }
function Save-Jpg($bmp, $path) {
  $ep = New-Object System.Drawing.Imaging.EncoderParameters(1)
  $ep.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter([System.Drawing.Imaging.Encoder]::Quality, [long]$Quality)
  $bmp.Save($path, $codec, $ep)
}

$total = 0
foreach ($pg in $Pages) {
  $page = $doc.GetPage($pg.page - 1)
  $opts = New-Object Windows.Data.Pdf.PdfPageRenderOptions
  $opts.DestinationWidth = [uint32]$Width
  $opts.DestinationHeight = [uint32][math]::Round($Width * $page.Size.Height / $page.Size.Width)
  $ras = New-Object Windows.Storage.Streams.InMemoryRandomAccessStream
  Wait-Act ($page.RenderToStreamAsync($ras, $opts))
  $net = [System.IO.WindowsRuntimeStreamExtensions]::AsStream($ras); $net.Position = 0
  $png = [System.Drawing.Image]::FromStream($net)
  $bmp = New-Object System.Drawing.Bitmap($png.Width, $png.Height, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp); $g.Clear([System.Drawing.Color]::White); $g.DrawImage($png, 0, 0, $png.Width, $png.Height); $g.Dispose()
  $png.Dispose(); $net.Dispose(); $page.Dispose()

  $boxes = [ManualPhotos]::Find($bmp, 6, 0.6, 140)
  if ($Check) {
    $dbg = $bmp.Clone(); $g = [System.Drawing.Graphics]::FromImage($dbg)
    $pen = New-Object System.Drawing.Pen([System.Drawing.Color]::Lime, 4)
    $font = New-Object System.Drawing.Font('Arial', 28, [System.Drawing.FontStyle]::Bold)
    for ($i = 0; $i -lt $boxes.Count; $i++) {
      $b = $boxes[$i]; $g.DrawRectangle($pen, $b[0], $b[1], $b[2], $b[3])
      $g.DrawString([string]($pg.first + $i), $font, [System.Drawing.Brushes]::Magenta, $b[0] + 6, $b[1] + 6)
    }
    $g.Dispose(); Save-Jpg $dbg (Join-Path $Check ("page{0}.jpg" -f $pg.page)); $dbg.Dispose()
  }
  if ($boxes.Count -ne $pg.n) { Write-Warning ("第 {0} 頁找到 {1} 張照片，應為 {2} 張（用 -Check 看偵測框）" -f $pg.page, $boxes.Count, $pg.n) }

  for ($i = 0; $i -lt $boxes.Count; $i++) {
    $b = $boxes[$i]
    $name = '{0}{1}.jpg' -f $pg.prefix, ($pg.first + $i)
    $crop = $bmp.Clone((New-Object System.Drawing.Rectangle($b[0], $b[1], $b[2], $b[3])), [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
    if ($crop.Width -gt $MaxW) {
      $h = [int][math]::Round($crop.Height * $MaxW / $crop.Width)
      $small = New-Object System.Drawing.Bitmap($MaxW, $h, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
      $g = [System.Drawing.Graphics]::FromImage($small); $g.InterpolationMode = 'HighQualityBicubic'; $g.DrawImage($crop, 0, 0, $MaxW, $h); $g.Dispose()
      $crop.Dispose(); $crop = $small
    }
    if ($Check) { Save-Jpg $crop (Join-Path $Check ('raw-' + $name)) }
    $blk = [math]::Max(6, [int]($crop.Width / 28))
    if ($Faces.ContainsKey($name)) { foreach ($f in $Faces[$name]) { [ManualPhotos]::Pixelate($crop, $f[0], $f[1], $f[2], $f[3], $blk) } }
    Save-Jpg $crop (Join-Path $out $name)
    $crop.Dispose(); $total++
  }
  $bmp.Dispose()
}
$size = (Get-ChildItem $out -Filter 'm*.jpg' | Measure-Object Length -Sum).Sum
"完成：{0} 張照片 → {1}（共 {2:N0} KB）" -f $total, $out, ($size / 1KB)

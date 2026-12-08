# 國道里程換算資料：下載交通部高速公路局「路段」與「路段線型」開放資料 → site/data/fwy.json
# 用法：powershell -ExecutionPolicy Bypass -File tools\build-fwy.ps1（需要網路；之後再執行 tools\build.ps1）
# 高公局改線、新增交流道時重跑一次即可。-Tol：線型簡化容許誤差（公尺），越大檔案越小、越不準
param([string]$Url = 'https://tisvcloud.freeway.gov.tw/history/motc20/', [double]$Tol = 6)
$ErrorActionPreference = 'Stop'
$tmp = Join-Path $env:TEMP 'eapp-fwy'
New-Item -ItemType Directory -Force $tmp | Out-Null
foreach ($f in 'Section.xml', 'SectionShape.xml') {
  Invoke-WebRequest -Uri ($Url + $f) -OutFile (Join-Path $tmp $f) -UseBasicParsing -TimeoutSec 120
}
[xml]$sx = [IO.File]::ReadAllText((Join-Path $tmp 'Section.xml'), [Text.Encoding]::UTF8)
[xml]$hx = [IO.File]::ReadAllText((Join-Path $tmp 'SectionShape.xml'), [Text.Encoding]::UTF8)

# 線型簡化（Douglas-Peucker）＋差分編碼（座標 ×100000 取整數）
Add-Type -TypeDefinition @'
using System; using System.Collections.Generic; using System.Globalization; using System.Text;
public static class FwyShape {
  public static string Encode(string wkt, double tol, out int kept) {
    string[] parts = wkt.Split(',');
    int n = parts.Length; double[] x = new double[n], y = new double[n];
    for (int i = 0; i < n; i++) {
      string[] p = parts[i].Trim().Split(' ');
      x[i] = double.Parse(p[0], CultureInfo.InvariantCulture); y[i] = double.Parse(p[1], CultureInfo.InvariantCulture);
    }
    double kx = Math.Cos(y[0] * Math.PI / 180) * 111320, ky = 110574;
    bool[] keep = new bool[n]; keep[0] = true; keep[n - 1] = true;
    Stack<int[]> st = new Stack<int[]>(); st.Push(new int[] { 0, n - 1 });
    while (st.Count > 0) {
      int[] r = st.Pop(); int a = r[0], b = r[1];
      if (b <= a + 1) continue;
      double ax = x[a] * kx, ay = y[a] * ky, dx = x[b] * kx - ax, dy = y[b] * ky - ay, l2 = dx * dx + dy * dy, md = -1; int mi = -1;
      for (int i = a + 1; i < b; i++) {
        double px = x[i] * kx, py = y[i] * ky;
        double t = l2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0; if (t < 0) t = 0; if (t > 1) t = 1;
        double ex = ax + t * dx - px, ey = ay + t * dy - py, d = Math.Sqrt(ex * ex + ey * ey);
        if (d > md) { md = d; mi = i; }
      }
      if (md > tol) { keep[mi] = true; st.Push(new int[] { a, mi }); st.Push(new int[] { mi, b }); }
    }
    StringBuilder sb = new StringBuilder(); long lx = 0, ly = 0; kept = 0;
    for (int i = 0; i < n; i++) {
      if (!keep[i]) continue;
      long X = (long)Math.Round(x[i] * 1e5), Y = (long)Math.Round(y[i] * 1e5);
      if (kept > 0 && X == lx && Y == ly) continue;
      if (kept > 0) sb.Append(',');
      sb.Append(X - lx).Append(',').Append(Y - ly); lx = X; ly = Y; kept++;
    }
    return sb.ToString();
  }
}
'@

$geo = @{}
foreach ($h in $hx.SectionShapeList.SectionShapes.SectionShape) { $geo[$h.SectionID] = ($h.Geometry -replace '^\s*LINESTRING\s*\(|\)\s*$', '') }
$rename = @{ '國道1號汐止五股高架道路' = '國道1號高架' }
$km = { param($s) if ($s -match '(\d+)K\+(\d+)') { [math]::Round([int]$Matches[1] + [int]$Matches[2] / 1000, 3) } else { throw "里程格式不符：$s" } }
$js = { param($s) '"' + ($s -replace '\\', '\\' -replace '"', '\"') + '"' }

$roads = New-Object System.Collections.Generic.List[string]
$rows = New-Object System.Collections.Generic.List[string]
$pts = 0; $raw = 0
foreach ($s in $sx.SectionList.Sections.Section) {
  $g = $geo[$s.SectionID]
  if (-not $g -or $g.Split(',').Count -lt 2) { continue }
  $name = $s.RoadName; if ($rename[$name]) { $name = $rename[$name] }
  $ri = $roads.IndexOf($name); if ($ri -lt 0) { $roads.Add($name); $ri = $roads.Count - 1 }
  $kept = 0
  $enc = [FwyShape]::Encode($g, $Tol, [ref]$kept)
  $pts += $kept; $raw += $g.Split(',').Count
  $rows.Add(('[{0},"{1}",{2},{3},{4},{5},[{6}]]' -f $ri, $s.RoadDirection, (& $js $s.RoadSection.Start), (& $js $s.RoadSection.End),
    (& $km $s.SectionMile.StartKM), (& $km $s.SectionMile.EndKM), $enc))
}

$ut = [datetime]$sx.SectionList.UpdateTime
$updated = '{0}.{1:00}.{2:00}' -f ($ut.Year - 1911), $ut.Month, $ut.Day
$json = '{"updated":"' + $updated + '","source":"交通部高速公路局 路段與路段線型開放資料（版本 ' + $sx.SectionList.LinkVersion + '）",' +
  '"roads":[' + (($roads | ForEach-Object { & $js $_ }) -join ',') + "],`n" +
  '"secs":[' + "`n" + ($rows -join ",`n") + "`n]}`n"
$out = Join-Path $PSScriptRoot '..\site\data\fwy.json'
[IO.File]::WriteAllText($out, $json, (New-Object Text.UTF8Encoding($false)))
"fwy.json：$($rows.Count) 個路段、$($roads.Count) 條道路，座標點 $raw → $pts，$([math]::Round((Get-Item $out).Length / 1KB)) KB（資料日期 $updated）"

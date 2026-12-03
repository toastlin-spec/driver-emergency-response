# 本機預覽伺服器（只給自己電腦測試用）：http://localhost:8080/
# -NoPin：本機測試時略過通行碼（只影響這台電腦的預覽，不會改到檔案或線上網站）
param([int]$Port = 8080, [string]$Root = "$PSScriptRoot\..\site", [switch]$NoPin)
$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path $Root).Path
# 與線上相同的 Content-Security-Policy（從 netlify.toml 讀取），本機就能發現被擋的資源
$csp = ''
$toml = Join-Path $PSScriptRoot '..\netlify.toml'
if (Test-Path $toml) { $m = Select-String -Path $toml -Pattern 'Content-Security-Policy\s*=\s*"([^"]+)"' | Select-Object -First 1; if ($m) { $csp = $m.Matches[0].Groups[1].Value } }
$mime = @{
  '.html' = 'text/html; charset=utf-8'; '.css' = 'text/css; charset=utf-8'; '.js' = 'text/javascript; charset=utf-8'
  '.json' = 'application/json; charset=utf-8'; '.webmanifest' = 'application/manifest+json; charset=utf-8'
  '.png' = 'image/png'; '.jpg' = 'image/jpeg'; '.svg' = 'image/svg+xml'; '.pdf' = 'application/pdf'; '.txt' = 'text/plain; charset=utf-8'
}
$l = New-Object Net.HttpListener
$l.Prefixes.Add("http://localhost:$Port/")
$l.Start()
"Serving $Root at http://localhost:$Port/"
while ($l.IsListening) {
  $ctx = $l.GetContext()
  $res = $ctx.Response
  try {
    $path = [Uri]::UnescapeDataString($ctx.Request.Url.AbsolutePath).TrimStart('/')
    if ($path -eq '' -or $path.EndsWith('/')) { $path += 'index.html' }
    $full = [IO.Path]::GetFullPath((Join-Path $Root $path))
    if (-not $full.StartsWith($Root, [StringComparison]::OrdinalIgnoreCase) -or -not (Test-Path -LiteralPath $full -PathType Leaf)) {
      $res.StatusCode = 404; $b = [Text.Encoding]::UTF8.GetBytes('404'); $res.OutputStream.Write($b, 0, $b.Length)
    } else {
      $ext = [IO.Path]::GetExtension($full).ToLower()
      $res.ContentType = $(if ($mime[$ext]) { $mime[$ext] } else { 'application/octet-stream' })
      $res.Headers.Add('Cache-Control', 'no-cache')
      if ($csp) { $res.Headers.Add('Content-Security-Policy', $csp) }
      $b = [IO.File]::ReadAllBytes($full)
      if ($NoPin -and $path -eq 'data/app.json') {
        $t = [Text.Encoding]::UTF8.GetString($b) -replace '"pinHash"\s*:\s*"[^"]*"', '"pinHash": ""'
        $b = [Text.Encoding]::UTF8.GetBytes($t)
      }
      $res.ContentLength64 = $b.Length
      $res.OutputStream.Write($b, 0, $b.Length)
    }
    "$($ctx.Request.HttpMethod) /$path $($res.StatusCode)"
  } catch { "ERR $($_.Exception.Message)" }
  finally { try { $res.OutputStream.Close() } catch {} }
}

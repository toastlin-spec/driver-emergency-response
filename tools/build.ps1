# 更新資料後執行：產生離線快取清單（寫進 site/sw.js）與版本號（site/data/build.json）
# 用法：powershell -ExecutionPolicy Bypass -File tools\build.ps1 [-Contacts]
#   -Contacts  先從上一層資料夾的 Q3M00701 Excel 重新產生 contacts.json
param([switch]$Contacts)
$ErrorActionPreference = 'Stop'
$site = (Resolve-Path "$PSScriptRoot\..\site").Path
if ($Contacts) { & "$PSScriptRoot\build-contacts.ps1" }

# JSON 格式檢查
Get-ChildItem "$site\data" -Filter *.json | Where-Object Name -ne 'build.json' | ForEach-Object {
  try { $null = [IO.File]::ReadAllText($_.FullName, [Text.Encoding]::UTF8) | ConvertFrom-Json }
  catch { throw "JSON 格式錯誤：$($_.Name) → $($_.Exception.Message)" }
}

# 要預先快取的檔案（原始 SDS PDF 不預存，開啟時才下載）
$skip = @('sw.js', 'robots.txt', '_headers', '_redirects', 'data/build.json')
$files = Get-ChildItem $site -Recurse -File | ForEach-Object {
  $rel = $_.FullName.Substring($site.Length + 1).Replace('\', '/')
  if ($skip -contains $rel) { return }
  if ($rel -like 'files/sds/*.pdf') { return }
  if ($rel -like '.*' -or $rel -like '*/.*') { return }
  $rel
} | Sort-Object

# 版本號 = 所有快取檔案內容的雜湊
$sha = [Security.Cryptography.SHA256]::Create()
$ms = New-Object IO.MemoryStream
foreach ($f in $files) {
  $b = [Text.Encoding]::UTF8.GetBytes($f); $ms.Write($b, 0, $b.Length)
  $h = $sha.ComputeHash([IO.File]::ReadAllBytes((Join-Path $site $f))); $ms.Write($h, 0, $h.Length)
}
$version = (($sha.ComputeHash($ms.ToArray()) | ForEach-Object { $_.ToString('x2') }) -join '').Substring(0, 10)
$built = Get-Date -Format 'yyyy-MM-dd HH:mm'

$assets = @('./') + $files + @('data/build.json')
$list = ($assets | ForEach-Object { "  '$_'" }) -join ",`n"
$block = "// @@BUILD_START`nconst VERSION = '$version';`nconst ASSETS = [`n$list`n];`n// @@BUILD_END"
$swPath = Join-Path $site 'sw.js'
$sw = [IO.File]::ReadAllText($swPath, [Text.Encoding]::UTF8)
$sw = [regex]::Replace($sw, '(?s)// @@BUILD_START.*?// @@BUILD_END', { param($m) $block })
$utf8 = New-Object Text.UTF8Encoding($false)
[IO.File]::WriteAllText($swPath, $sw, $utf8)
[IO.File]::WriteAllText((Join-Path $site 'data\build.json'), "{ `"version`": `"$version`", `"built`": `"$built`" }`n", $utf8)

$size = ($files | ForEach-Object { (Get-Item (Join-Path $site $_)).Length } | Measure-Object -Sum).Sum
"版本 $version：快取 $($assets.Count) 個檔案，約 $([math]::Round($size / 1MB, 1)) MB"

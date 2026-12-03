# 設定／更換通行碼（寫入 site/data/app.json 的 pinHash；只存雜湊，不存明碼）
# 用法：powershell -ExecutionPolicy Bypass -File tools\set-pin.ps1 -Pin 1234
#       powershell -ExecutionPolicy Bypass -File tools\set-pin.ps1 -Off      （取消通行碼）
# 換碼後所有手機下次開啟都要重新輸入。注意：通行碼只是防止路人誤用，不是真正的資安保護。
param([string]$Pin = '', [switch]$Off)
$ErrorActionPreference = 'Stop'
$path = (Resolve-Path "$PSScriptRoot\..\site\data\app.json").Path
if ($Off) { $hash = '' }
else {
  if ($Pin -notmatch '^\d{4,12}$') { throw '通行碼請用 4～12 位數字' }
  $sha = [Security.Cryptography.SHA256]::Create()
  $hash = (($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes("eapp:$Pin")) | ForEach-Object { $_.ToString('x2') }) -join '')
}
$t = [IO.File]::ReadAllText($path, [Text.Encoding]::UTF8)
$t = [regex]::Replace($t, '"pinHash"\s*:\s*"[^"]*"', "`"pinHash`": `"$hash`"")
[IO.File]::WriteAllText($path, $t, (New-Object Text.UTF8Encoding($false)))
if ($Off) { '已取消通行碼' } else { '通行碼已更新，記得執行 tools\build.ps1 再上傳' }

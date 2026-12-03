# 緊急應變電話一覽表（Q3M00701 xlsx）→ site/data/contacts.json
# 更新電話時：改 Excel → 執行 tools\build.ps1（會呼叫本腳本）
param(
  [string]$Xlsx = '',
  [string]$Out = "$PSScriptRoot\..\site\data\contacts.json"
)
$ErrorActionPreference = 'Stop'
if (-not $Xlsx) {
  $Xlsx = Get-ChildItem (Resolve-Path "$PSScriptRoot\..\..").Path -Filter '*Q3M00701*.xlsx' | Sort-Object LastWriteTime -Descending | Select-Object -First 1 -ExpandProperty FullName
}
if (-not $Xlsx -or -not (Test-Path -LiteralPath $Xlsx)) { throw "找不到電話表 xlsx（檔名需含 Q3M00701）" }
Add-Type -AssemblyName System.IO.Compression.FileSystem

# ---------- 讀 xlsx ----------
$zip = [System.IO.Compression.ZipFile]::OpenRead($Xlsx)
function Read-Entry($name) {
  $e = $zip.GetEntry($name); if (-not $e) { return $null }
  $sr = New-Object IO.StreamReader($e.Open(), [Text.Encoding]::UTF8); $t = $sr.ReadToEnd(); $sr.Close(); [xml]$t
}
$S = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
$ss = Read-Entry 'xl/sharedStrings.xml'
$nm = New-Object Xml.XmlNamespaceManager($ss.NameTable); $nm.AddNamespace('s', $S)
$strings = @($ss.SelectNodes('//s:si', $nm) | ForEach-Object { ($_.SelectNodes('.//s:t', $nm) | ForEach-Object { $_.InnerText }) -join '' })
$wb = Read-Entry 'xl/workbook.xml'
$rels = Read-Entry 'xl/_rels/workbook.xml.rels'
$relMap = @{}; foreach ($r in $rels.Relationships.Relationship) { $relMap[$r.Id] = $r.Target }
function Get-Sheet($sheetName) {
  $sh = $wb.workbook.sheets.sheet | Where-Object { $_.name -eq $sheetName }
  if (-not $sh) { Write-Warning "找不到工作表：$sheetName"; return @() }
  $rid = $sh.GetAttribute('id', 'http://schemas.openxmlformats.org/officeDocument/2006/relationships')
  $ws = Read-Entry ('xl/' + $relMap[$rid].TrimStart('/').Replace('xl/', ''))
  $wm = New-Object Xml.XmlNamespaceManager($ws.NameTable); $wm.AddNamespace('s', $S)
  $rows = New-Object System.Collections.ArrayList
  foreach ($row in $ws.SelectNodes('//s:sheetData/s:row', $wm)) {
    $h = @{ _r = [int]$row.GetAttribute('r') }
    foreach ($c in $row.SelectNodes('s:c', $wm)) {
      $v = $c.SelectSingleNode('s:v', $wm); $is = $c.SelectSingleNode('s:is', $wm)
      $val = ''
      if ($c.GetAttribute('t') -eq 's' -and $v) { $val = $strings[[int]$v.InnerText] }
      elseif ($is) { $val = $is.InnerText } elseif ($v) { $val = $v.InnerText }
      $val = ($val -replace '\s+', ' ').Trim()
      if ($val) { $h[($c.GetAttribute('r') -replace '\d', '')] = $val }
    }
    if ($h.Count -gt 1) { [void]$rows.Add($h) }
  }
  , $rows
}

# ---------- 縣市正規化 ----------
$counties = @('基隆市','臺北市','新北市','桃園市','新竹市','新竹縣','苗栗縣','臺中市','彰化縣','南投縣','雲林縣','嘉義市','嘉義縣','臺南市','高雄市','屏東縣','宜蘭縣','花蓮縣','臺東縣','澎湖縣','金門縣','連江縣')
function Norm([string]$s) { if (-not $s) { return '' }; $s.Replace('台北', '臺北').Replace('台中', '臺中').Replace('台南', '臺南').Replace('台東', '臺東').Replace('桃園縣', '桃園市') }
function Find-Counties([string]$text) {
  $t = Norm $text
  $found = New-Object System.Collections.ArrayList
  if ($t -match '新竹縣市') { [void]$found.Add('新竹縣'); [void]$found.Add('新竹市') }
  # 依出現位置排序，取第一個（地址開頭的縣市）
  $hits = foreach ($c in $counties) { $i = $t.IndexOf($c); if ($i -ge 0) { [pscustomobject]@{ c = $c; i = $i } } }
  # 「嘉義縣/嘉義市」「新竹縣/新竹市」短名（如 嘉義縣朴子市）已涵蓋
  $hits | Sort-Object i | ForEach-Object { if (-not $found.Contains($_.c)) { [void]$found.Add($_.c) } }
  , @($found)
}
function First-County([string]$text) { $f = Find-Counties $text; if ($f.Count) { , @($f[0]) } else { , @() } }
function Union($a, $b) { $r = New-Object System.Collections.ArrayList; foreach ($x in @($a) + @($b)) { if ($x -and -not $r.Contains($x)) { [void]$r.Add($x) } }; , @($r) }

# ---------- 各工作表 ----------
$cats = New-Object System.Collections.ArrayList

function Add-Cat($id, $name, $icon, $items, $note = '') {
  [void]$cats.Add([ordered]@{ id = $id; name = $name; icon = $icon; note = $note; count = @($items).Count; items = @($items) })
}

# 醫院：A 名稱 B 縣市 C 電話 D 地址
$items = foreach ($r in (Get-Sheet '醫院')) {
  if ($r._r -le 2 -or -not $r.A -or -not $r.C) { continue }
  $cs = Union (Find-Counties $r.B) (First-County $r.D)
  [ordered]@{ name = $r.A; tel = $r.C; addr = (Norm $r.D); counties = $cs }
}
Add-Cat 'hospital' '醫院' '🏥' $items '資料來源較舊，部分醫院名稱或電話可能已異動'

# 消防：A 名稱 B 地址 C 電話
$items = foreach ($r in (Get-Sheet '消防')) {
  if ($r._r -le 2 -or -not $r.A -or -not $r.C) { continue }
  $cs = Union (First-County $r.A) (First-County $r.B)
  [ordered]@{ name = (Norm $r.A); tel = $r.C; addr = (Norm $r.B); counties = $cs }
}
Add-Cat 'fire' '消防局' '🚒' $items '緊急狀況請直接撥 119'

# 環保局
$items = foreach ($r in (Get-Sheet '環保局')) {
  if ($r._r -le 2 -or -not $r.A -or -not $r.C) { continue }
  $cs = Union (First-County $r.A) (First-County $r.B)
  [ordered]@{ name = (Norm $r.A); tel = $r.C; addr = (Norm $r.B); counties = $cs }
}
Add-Cat 'epb' '環保局' '🌿' $items '危害性化學品洩漏：事發 30 分鐘內須通報事故所在地縣市環保局（由主管通報）'

# 職安（全部顯示，不分縣市）
$oshUrl = ''
$items = foreach ($r in (Get-Sheet '職安')) {
  if ($r._r -le 2 -or -not $r.A) { continue }
  if ($r.A -match '(https?://\S+)') { $oshUrl = $Matches[1]; continue }
  if (-not $r.C) { continue }
  [ordered]@{ name = (Norm $r.A); tel = $r.C; addr = (Norm $r.B); counties = @() }
}
Add-Cat 'osh' '職安／勞檢' '⚠️' $items "重大職災：事故後 8 小時內通報（由駐區管理課辦理）。網路通報：$oshUrl"

# 吊車：A 地區 B 名稱 C 電話1 D 電話2 E 地址 F 備註
function Vendor-Sheet($sheet, $id, $name, $icon, $map) {
  $region = ''
  $list = foreach ($r in (Get-Sheet $sheet)) {
    if ($r._r -le 2) { continue }
    if ($r.A) { $region = $r.A }
    $n = $r[$map.name]; $tel = $r[$map.tel]
    if (-not $n -or -not $tel) { continue }
    $addr = Norm $r[$map.addr]
    $cs = Union (Find-Counties $region) (First-County $addr)
    $o = [ordered]@{ name = $n; tel = $tel }
    if ($map.tel2 -and $r[$map.tel2]) { $o.tel2 = $r[$map.tel2] }
    $o.addr = $addr
    if ($map.note -and $r[$map.note]) { $o.note = $r[$map.note] }
    $o.counties = $cs
    $o
  }
  Add-Cat $id $name $icon $list
}
Vendor-Sheet '吊車' 'crane' '吊車' '🏗️' @{ name = 'B'; tel = 'C'; tel2 = 'D'; addr = 'E'; note = 'F' }
Vendor-Sheet '堆高機' 'forklift' '堆高機' '🚜' @{ name = 'B'; tel = 'C'; addr = 'E' }
Vendor-Sheet '除污清運' 'cleanup' '除污清運' '🧹' @{ name = 'B'; tel = 'D'; addr = 'C' }

# 山隆各單位：A 單位 B 職稱 C 姓名 D 行動 E 電話
$updated = ''
$company = foreach ($r in (Get-Sheet '山隆各單位')) {
  if ($r._r -eq 1 -and $r.A -match '更新日期[:：]\s*([\d\.]+)') { $updated = $Matches[1] }
  if ($r._r -le 2 -or -not $r.C) { continue }
  $o = [ordered]@{ unit = $r.A; title = $r.B; name = $r.C; mobile = $r.D }
  if ($r.E) { $o.tel = $r.E }
  $o
}
# 爆胎
$tire = foreach ($r in (Get-Sheet '爆胎')) {
  if ($r._r -le 1 -or -not $r.B) { continue }
  [ordered]@{ type = $r.A; name = $r.B; tel = $r.C }
}
$zip.Dispose()

$result = [ordered]@{
  source     = [IO.Path]::GetFileName($Xlsx)
  updated    = $updated
  counties   = $counties
  company    = @($company)
  tire       = @($tire)
  categories = @($cats)
}
$json = $result | ConvertTo-Json -Depth 8
New-Item -ItemType Directory -Force -Path (Split-Path $Out) | Out-Null
[IO.File]::WriteAllText((Join-Path (Resolve-Path (Split-Path $Out)).Path (Split-Path $Out -Leaf)), $json, (New-Object Text.UTF8Encoding($false)))
"contacts.json：" + (($cats | ForEach-Object { "$($_.name) $($_.count)" }) -join '、') + "；公司 $(@($company).Count)；爆胎 $(@($tire).Count)"

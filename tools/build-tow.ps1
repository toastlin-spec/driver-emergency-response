# 國道特約拖救廠商：上一層資料夾最新的「國道特約拖救廠商清單-YYYY-MM-DD.csv」→ site/data/tow.json
# 用法：powershell -ExecutionPolicy Bypass -File tools\build-tow.ps1（之後再執行 tools\build.ps1）
param([string]$SrcDir = (Resolve-Path "$PSScriptRoot\..\..").Path)
$ErrorActionPreference = 'Stop'
$csv = Get-ChildItem $SrcDir -Filter '國道特約拖救廠商清單*.csv' | Sort-Object Name | Select-Object -Last 1
if (-not $csv) { throw "找不到 $SrcDir\國道特約拖救廠商清單*.csv" }

# 區段起迄（交通部高速公路局「國道車輛拖救服務申請登記須知」，行政院公報 115.09.03）
# 各區段放寬上、下游各一交流道為緩衝區，鄰近區段拖救車可共同執行
$sections = @(
  [ordered]@{ n = 1; roads = @('國道1號 基隆端～林口交流道', '國道1號高架 汐止～機場系統交流道', '國道3號 基金～土城交流道（含台2己線、南港聯絡道）', '國道3甲 全線') },
  [ordered]@{ n = 2; roads = @('國道1號 林口～新竹系統交流道', '國道1號高架 環北交流道～楊梅', '國道2號、國道2甲 全線', '國道3號 土城～香山交流道') },
  [ordered]@{ n = 3; roads = @('國道1號 新竹系統～台中交流道', '國道3號 香山～和美交流道', '國道4號 全線') },
  [ordered]@{ n = 4; roads = @('國道1號 台中～大林交流道', '國道3號 和美～古坑系統交流道', '國道6號 全線') },
  [ordered]@{ n = 5; roads = @('國道1號 大林～永康交流道', '國道3號 古坑系統～關廟交流道', '國道8號 全線') },
  [ordered]@{ n = 6; roads = @('國道1號 永康交流道～高雄端', '國道3號 關廟交流道～大鵬灣端', '國道10號 全線') },
  [ordered]@{ n = 7; roads = @('國道5號（廠商資料為 110 年舊版，待核對）') }
)

$items = foreach ($r in (Import-Csv $csv.FullName -Encoding UTF8)) {
  if (-not $r.company) { continue }
  $secs = [int[]]@(($r.districts -split '、') | ForEach-Object { if ($_ -match '^\s*([1-7])') { [int]$Matches[1] } })
  $note = ($r.notes -replace '但你傳的第7區段檔是', '但第7區段資料來自').Trim()
  [ordered]@{
    name  = $r.company.Trim()
    county = $r.county.Trim()
    addr  = $r.address.Trim()
    tel   = $r.phone.Trim()
    free  = $r.toll_free.Trim()
    small = ($r.small -eq 'Y')
    large = ($r.large -eq 'Y')
    secs  = $secs
    note  = $note
  }
}

$updated = if ($csv.Name -match '(\d{4})-(\d{2})-(\d{2})') { '{0}.{1}.{2}' -f ([int]$Matches[1] - 1911), $Matches[2], $Matches[3] } else { '' }
$out = [ordered]@{
  updated  = $updated
  source   = '交通部高速公路局 國道特約拖救廠商（114 年版；第 7 區段為 110 年版）'
  rule     = '國道車輛拖救服務申請登記須知（行政院公報 115.09.03）'
  sections = $sections
  items    = @($items)
}
$json = $out | ConvertTo-Json -Depth 6
$path = Join-Path $PSScriptRoot '..\site\data\tow.json'
[IO.File]::WriteAllText($path, $json, (New-Object Text.UTF8Encoding($false)))
"tow.json：$(@($items).Count) 家（$($csv.Name)，更新 $updated）"

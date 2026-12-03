# SDS：原始 PDF 複製到 site/files/sds/<id>.pdf，並將每頁轉成圖片 site/files/sds/<id>/p1.jpg...
# 更新 SDS 時：把新的 PDF 放到專案上一層資料夾、檔名對應下表，再執行本腳本
param([string]$SrcDir = (Resolve-Path "$PSScriptRoot\..\..").Path)
$ErrorActionPreference = 'Stop'
$out = Join-Path $PSScriptRoot '..\site\files\sds'
$map = [ordered]@{
  'g92'    = '115台塑92.pdf'
  'g95'    = '115台塑95plus.pdf'
  'g98'    = '115台塑98.pdf'
  'diesel' = '115台塑柴油.pdf'
}
foreach ($id in $map.Keys) {
  $pdf = Join-Path $SrcDir $map[$id]
  $dir = Join-Path $out $id
  if (Test-Path $dir) { Remove-Item -Recurse -Force $dir }
  New-Item -ItemType Directory -Force -Path $dir | Out-Null
  Copy-Item -LiteralPath $pdf -Destination (Join-Path $out "$id.pdf") -Force
  $pages = & "$PSScriptRoot\pdf-to-images.ps1" -Pdf $pdf -OutDir $dir -Width 1100 -Prefix 'p' -Quality 72
  "$id : $(@($pages).Count) pages"
}

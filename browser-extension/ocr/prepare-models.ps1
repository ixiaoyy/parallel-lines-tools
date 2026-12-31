[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$spec = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'models.json') -Encoding utf8 -Raw | ConvertFrom-Json
$cache = Join-Path (Split-Path -Parent $PSScriptRoot) "dist/ocr-model-cache/$($spec.revision)"
New-Item -ItemType Directory -Path $cache -Force | Out-Null
foreach ($file in $spec.files.PSObject.Properties) {
    $path = Join-Path $cache $file.Name
    if ((Test-Path -LiteralPath $path -PathType Leaf) -and (Get-Item -LiteralPath $path).Length -eq $file.Value) { continue }
    # 构建前只下载锁定的语言数据与许可，不使用任何截图或用户数据。
    $pending = "$path.download"
    $url = "https://raw.githubusercontent.com/tesseract-ocr/tessdata_fast/$($spec.revision)/$($file.Name)"
    Invoke-WebRequest -Uri $url -OutFile $pending -TimeoutSec 45
    if ((Get-Item -LiteralPath $pending).Length -ne $file.Value) { throw "Incomplete OCR model asset: $($file.Name)" }
    Move-Item -LiteralPath $pending -Destination $path -Force
}
Write-Output "OCR model assets prepared: $($spec.revision)"

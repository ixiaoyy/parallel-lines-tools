$ErrorActionPreference = 'Stop'
$inputPath = Join-Path $PSScriptRoot 'generated-sample.docx'
$pdfPath = Join-Path $PSScriptRoot 'generated-sample.pdf'
$word = $null
$document = $null
try {
    # 仅创建本次验收使用的独立隐藏实例；不获取或操控正在运行的 Word / 用户文档。
    $word = New-Object -ComObject Word.Application
    $word.Visible = $false
    $word.DisplayAlerts = 0
    $word.AutomationSecurity = 3
    $document = $word.Documents.Open($inputPath, $false, $true, $false)
    $document.Repaginate()
    $pageCount = $document.ComputeStatistics(2)
    $document.ExportAsFixedFormat($pdfPath, 17)
    Write-Output ('WORD_PAGES=' + $pageCount)
    Write-Output ('PDF=' + $pdfPath)
} finally {
    # Close 失败时也要释放自己创建的 Word 实例；不使用进程名终止其他实例。
    try {
        if ($null -ne $document) {
            $document.Close(0)
            [void][System.Runtime.InteropServices.Marshal]::FinalReleaseComObject($document)
        }
    } finally {
        if ($null -ne $word) {
            $word.Quit(0)
            [void][System.Runtime.InteropServices.Marshal]::FinalReleaseComObject($word)
        }
    }
}

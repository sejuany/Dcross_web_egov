$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot

try {
    $pythonPath = $env:NEWCAR_OCR_PYTHON
    if (-not $pythonPath) {
        $pythonPath = Join-Path $PSScriptRoot '.venv\Scripts\python.exe'
        if (-not (Test-Path -LiteralPath $pythonPath -PathType Leaf)) {
            $pythonPath = Join-Path $PSScriptRoot 'runtime\python.exe'
        }
        if (-not (Test-Path -LiteralPath $pythonPath -PathType Leaf)) {
            $pythonPath = Join-Path $env:USERPROFILE 'ocr-local-test\runtime\python.exe'
        }
    }
    if (-not (Test-Path -LiteralPath $pythonPath -PathType Leaf)) { throw 'OCR Python was not found.' }
    $port = 18080
    if ($env:NEWCAR_OCR_PORT) { $port = [int]$env:NEWCAR_OCR_PORT }
    if ($port -lt 1 -or $port -gt 65535) { throw 'Invalid OCR port.' }

    $configPath = Join-Path $PSScriptRoot 'local.env'
    $token = $env:NEWCAR_OCR_TOKEN
    if (-not $token -and (Test-Path -LiteralPath $configPath)) {
        $config = ConvertFrom-StringData (Get-Content -LiteralPath $configPath -Raw -Encoding UTF8)
        $token = $config['newcar.ocr.token']
    }
    if (-not $token) {
        $bytes = New-Object byte[] 32
        $random = [System.Security.Cryptography.RandomNumberGenerator]::Create()
        try { $random.GetBytes($bytes) } finally { $random.Dispose() }
        $token = ([BitConverter]::ToString($bytes)).Replace('-', '')
    }
    if ($token -cnotmatch '^[A-Za-z0-9_-]{32,128}$') { throw 'Invalid OCR token.' }
    $settings = "newcar.ocr.enabled=true`nnewcar.ocr.url=http://127.0.0.1:$port`nnewcar.ocr.token=$token`n"
    [System.IO.File]::WriteAllText($configPath, $settings, (New-Object System.Text.UTF8Encoding $false))
    $env:NEWCAR_OCR_TOKEN = $token
    Write-Host 'Local OCR settings are ready. Restart Java once after starting this BAT.'
    Write-Host 'Keep this window open while testing. Stop OCR with Ctrl+C.'
    & $pythonPath (Join-Path $PSScriptRoot 'newcar_ocr.py')
    exit $LASTEXITCODE
} catch {
    Write-Host ('OCR startup failed: ' + $_.Exception.Message)
    exit 1
}

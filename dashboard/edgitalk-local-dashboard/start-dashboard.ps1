param(
    [int]$Port = 8088,
    [string]$DeepSeekBaseUrl = "https://api.deepseek.com/chat/completions"
)

$ErrorActionPreference = "Stop"
$ProjectDir = Split-Path -Parent $MyInvocation.MyCommand.Path

# =========================
# Local configuration
# =========================
# Fill your API key here if you want AI analysis enabled.
# Example:
# $DeepSeekApiKey = "sk-xxxxxxxxxxxxxxxx"
$DeepSeekApiKey = "sk-fb7d11e908f94ec69485e24f7b966e63"

# Keep the model name internal. The web page will not display it.
$DeepSeekModel = "deepseek-v4-flash"

Write-Host "Edgi-Talk local dashboard" -ForegroundColor Cyan
Write-Host "Project: $ProjectDir"
Write-Host "Port: $Port"

$listeners = Get-NetTCPConnection -LocalPort $Port -ErrorAction SilentlyContinue |
    Where-Object { $_.State -eq "Listen" }

foreach ($listener in $listeners) {
    $pidToStop = $listener.OwningProcess
    if ($pidToStop -and $pidToStop -ne $PID) {
        Write-Host "Stopping existing process on port ${Port}: PID $pidToStop" -ForegroundColor Yellow
        Stop-Process -Id $pidToStop -Force
    }
}

$env:PORT = [string]$Port

if ($DeepSeekApiKey) {
    $env:DEEPSEEK_API_KEY = $DeepSeekApiKey
    $env:DEEPSEEK_BASE_URL = $DeepSeekBaseUrl
    $env:DEEPSEEK_MODEL = $DeepSeekModel
    Write-Host "AI analysis: enabled" -ForegroundColor Green
} elseif ($env:DEEPSEEK_API_KEY) {
    $env:DEEPSEEK_BASE_URL = $DeepSeekBaseUrl
    $env:DEEPSEEK_MODEL = $DeepSeekModel
    Write-Host "AI analysis: enabled from existing environment variable" -ForegroundColor Green
} else {
    Write-Host "AI analysis: local fallback mode, no API key configured" -ForegroundColor Yellow
}

Set-Location $ProjectDir

Write-Host ""
Write-Host "Open: http://localhost:$Port" -ForegroundColor Cyan
Write-Host "Press Ctrl+C to stop the server."
Write-Host ""

node server.js

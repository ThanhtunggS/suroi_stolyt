# Suroi Aim Assist Build Script (PowerShell)
# Usage: .\build.ps1

Write-Host "Executing Python Build Tool..." -ForegroundColor Cyan
python -B "$PSScriptRoot\build.py"
if ($LASTEXITCODE -ne 0) {
    Write-Host "Build failed with exit code $LASTEXITCODE" -ForegroundColor Red
    exit $LASTEXITCODE
}
Write-Host "Build finished successfully." -ForegroundColor Green

#Requires -Version 5.1
<#
  HanyuAI — Xuat du lieu PostgreSQL cuc bo & day thang len Neon PostgreSQL
  Cach dung:
    powershell -NoProfile -ExecutionPolicy Bypass -File "d:\nam\DATN\hanyu-ai\deploy\migrate-to-neon.ps1" -NeonUrl "postgresql://..."
#>

param(
  [string]$NeonUrl = ''
)

$ErrorActionPreference = 'Stop'

$projectRoot = Split-Path -Parent $PSScriptRoot
$serverEnv   = Join-Path $projectRoot 'server\.env'
$backupsDir  = Join-Path $PSScriptRoot 'backups'
if (-not (Test-Path $backupsDir)) { New-Item -ItemType Directory -Path $backupsDir -Force | Out-Null }

# Tim pg_dump & psql tu dong (doc tu Windows Service ImagePath + thu muc pho bien)
$pgBinCandidates = @()
$svcImg = (Get-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Services\postgresql-x64-16' -ErrorAction SilentlyContinue).ImagePath
if ($svcImg -match '"([^"]+\\bin)\\pg_ctl\.exe"') {
  $pgBinCandidates += $Matches[1]
}
$pgBinCandidates += @(
  'D:\PostgreSQL\16\bin',
  'C:\Program Files\PostgreSQL\16\bin',
  'C:\Program Files\PostgreSQL\17\bin',
  'C:\Program Files\PostgreSQL\15\bin'
)
$pgBin = $pgBinCandidates | Where-Object { $_ -and (Test-Path (Join-Path $_ 'pg_dump.exe')) } | Select-Object -First 1
if (-not $pgBin) {
  throw 'Khong tim thay pg_dump.exe / psql.exe cua PostgreSQL.'
}
$pgDump = Join-Path $pgBin 'pg_dump.exe'
$psql   = Join-Path $pgBin 'psql.exe'

# Doc DATABASE_URL cuc bo tu server\.env
$localUrl = ''
if (Test-Path $serverEnv) {
  foreach ($line in Get-Content $serverEnv -Encoding UTF8) {
    if ($line -match '^\s*DATABASE_URL\s*=\s*(.+)$') {
      $localUrl = $Matches[1].Trim().Trim('"').Trim("'")
      break
    }
  }
}
if (-not $localUrl) { throw "Khong doc duoc DATABASE_URL tu $serverEnv." }
# Bo query ?schema=public vi pg_dump/psql khong nhan tham so Prisma ?schema=public
$localPgUrl = ($localUrl -replace '\?schema=[^&]+&?', '?') -replace '\?$', ''

$stamp    = (Get-Date).ToString('yyyyMMdd-HHmmss')
$dumpFile = Join-Path $backupsDir "hanyuai-neon-ready-$stamp.sql"

Write-Host ''
Write-Host '[1/2] Dang xuat toan bo du lieu PostgreSQL cuc bo (clean + no-owner)...' -ForegroundColor Yellow
& $pgDump --no-owner --no-acl --clean --if-exists --encoding=UTF8 --dbname="$localPgUrl" --file="$dumpFile"
if ($LASTEXITCODE -ne 0) { throw 'pg_dump that bai.' }
$sizeMb = [math]::Round((Get-Item $dumpFile).Length / 1MB, 2)
Write-Host "[1/2] Da xuat thanh cong: $dumpFile ($sizeMb MB)" -ForegroundColor Green

if (-not $NeonUrl) {
  Write-Host ''
  $NeonUrl = (Read-Host 'Dan chuoi DATABASE_URL cua Neon (hoac nhan Enter de chi xuat file SQL)').Trim()
}

if (-not $NeonUrl) {
  Write-Host "Da luu file SQL san sang de nap len Neon tai: $dumpFile" -ForegroundColor Cyan
  exit 0
}

$cleanNeonUrl = ($NeonUrl.Trim('"').Trim("'") -replace '\?schema=[^&]+&?', '?') -replace '\?$', ''

Write-Host '[2/2] Dang nap toan bo bang & du lieu len Neon PostgreSQL...' -ForegroundColor Yellow
& $psql --dbname="$cleanNeonUrl" --set=ON_ERROR_STOP=1 --file="$dumpFile"
if ($LASTEXITCODE -ne 0) { throw 'Nap du lieu len Neon that bai.' }

Write-Host ''
Write-Host '====================================================================' -ForegroundColor Green
Write-Host '  DA CHUYEN TOAN BO DU LIEU HANYUAI LEN NEON POSTGRESQL THANH CONG!' -ForegroundColor Green
Write-Host '  Buoc tiep theo: Gan DATABASE_URL tren Vercel Environment Variables' -ForegroundColor White
Write-Host '  (KHONG dung tien to VITE_) va Redeploy!' -ForegroundColor White
Write-Host '====================================================================' -ForegroundColor Green

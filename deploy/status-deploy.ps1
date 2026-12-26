$ErrorActionPreference = 'Continue'
. (Join-Path $PSScriptRoot 'common.ps1')

Write-Host ''
Write-Host '============================================================' -ForegroundColor Cyan
Write-Host '  HanyuAI — Trang thai Server 24/7 tren may Windows nay' -ForegroundColor Cyan
Write-Host '============================================================' -ForegroundColor Cyan

$pgSvc = Get-Service -Name 'postgresql-x64-16' -ErrorAction SilentlyContinue
$tsSvc = Get-Service -Name 'Tailscale' -ErrorAction SilentlyContinue
$task  = Get-ScheduledTask -TaskName 'HanyuAI-Deploy' -ErrorAction SilentlyContinue
$lanIp = (Get-NetIPAddress -AddressFamily IPv4 | Where-Object {
  $_.IPAddress -match '^(192\.168\.|10\.)' -and $_.InterfaceAlias -notlike '*vEthernet*'
} | Select-Object -First 1 -ExpandProperty IPAddress)

Write-Host ("  1. PostgreSQL 16  : " + ($(if ($pgSvc) { "$($pgSvc.Status) ($($pgSvc.StartType))" } else { 'Khong tim thay' }))) -ForegroundColor $(if ($pgSvc -and $pgSvc.Status -eq 'Running') { 'Green' } else { 'Red' })
Write-Host ("  2. HanyuAI Task   : " + ($(if ($task) { "$($task.State)" } else { 'Chua dang ky' }))) -ForegroundColor $(if ($task -and $task.State -eq 'Running') { 'Green' } else { 'Yellow' })
Write-Host ("  3. Tailscale      : " + ($(if ($tsSvc) { "$($tsSvc.Status) ($($tsSvc.StartType))" } else { 'Chua cai' }))) -ForegroundColor $(if ($tsSvc -and $tsSvc.Status -eq 'Running') { 'Green' } else { 'Yellow' })

try {
  $loc = Invoke-WebRequest -Uri 'http://127.0.0.1:4000/api/health' -UseBasicParsing -TimeoutSec 4
  Write-Host "  4. Local (:4000)  : OK ($($loc.StatusCode)) -> http://localhost:4000" -ForegroundColor Green
} catch {
  Write-Host "  4. Local (:4000)  : LOI ($($_.Exception.Message))" -ForegroundColor Red
}

if ($lanIp) {
  Write-Host "  5. Mang LAN/Wi-Fi : http://$lanIp`:4000" -ForegroundColor Cyan
}

$tsExe = (Get-Command tailscale -ErrorAction SilentlyContinue).Source
if (-not $tsExe -and (Test-Path 'C:\Program Files\Tailscale\tailscale.exe')) {
  $tsExe = 'C:\Program Files\Tailscale\tailscale.exe'
}
if ($tsExe -and $tsSvc -and $tsSvc.Status -eq 'Running') {
  try {
    $tsObj = (& $tsExe status --json 2>$null | Out-String) | ConvertFrom-Json
    if ($tsObj.BackendState -eq 'Running' -and $tsObj.Self.DNSName) {
      $tsUrl = "https://$($tsObj.Self.DNSName.TrimEnd('.'))"
      $pub = Invoke-WebRequest -Uri "$tsUrl/api/health" -UseBasicParsing -TimeoutSec 6
      Write-Host "  6. Public HTTPS   : OK ($($pub.StatusCode)) -> $tsUrl" -ForegroundColor Green
    }
  } catch {
    Write-Host "  6. Public HTTPS   : Chua mo Funnel hoac chua dang nhap Tailscale" -ForegroundColor Yellow
  }
}

Write-Host '============================================================' -ForegroundColor Cyan
Write-Host ''
Read-Host 'Nhan Enter de dong'

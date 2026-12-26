$ErrorActionPreference = 'SilentlyContinue'
. (Join-Path $PSScriptRoot 'common.ps1')

$pidsPath  = Join-Path $PSScriptRoot '.pids.json'
$taskName  = 'HanyuAI-Deploy'
$pgSvcName = 'postgresql-x64-16'

Write-Host ''
Write-Host '============================================================' -ForegroundColor Cyan
Write-Host '  HanyuAI - Dung cac tien trinh Deploy' -ForegroundColor Cyan
Write-Host '============================================================' -ForegroundColor Cyan
Write-Host ''

$bootTask = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
if ($bootTask -and $bootTask.State -eq 'Running') {
  Stop-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
  Start-Sleep -Milliseconds 800
  Write-Host "[OK] Da dung Scheduled Task '$taskName'." -ForegroundColor Green
}

$cfProcs = Get-Process -Name 'cloudflared' -ErrorAction SilentlyContinue
if ($cfProcs) {
  $cfProcs | Stop-Process -Force
  Write-Host '[OK] Da dung cloudflared tunnel.' -ForegroundColor Green
} else {
  Write-Host '[--] cloudflared khong dang chay cuc bo.' -ForegroundColor DarkGray
}

$pids = $null
if (Test-Path $pidsPath) {
  try {
    $pids = Get-Content -Path $pidsPath -Raw | ConvertFrom-Json
  } catch { }
}

if ($pids -and $pids.serverPid) {
  $p = Get-Process -Id ([int]$pids.serverPid) -ErrorAction SilentlyContinue
  if ($p) {
    Stop-Process -Id $p.Id -Force
    Write-Host "[OK] Da dung HanyuAI Server (PID $($p.Id))." -ForegroundColor Green
  }
}

$port4000 = Get-NetTCPConnection -LocalPort 4000 -State Listen -ErrorAction SilentlyContinue
foreach ($conn in $port4000) {
  if ($conn.OwningProcess -gt 0) {
    Stop-Process -Id $conn.OwningProcess -Force -ErrorAction SilentlyContinue
    Write-Host "[OK] Da dung tien trinh tren port 4000 (PID $($conn.OwningProcess))." -ForegroundColor Green
  }
}

$stopPg = Read-Host 'Co dung luon PostgreSQL 16 (port 5433) khong? [y/N]'
if ($stopPg -match '^[yY]') {
  $pgService = Get-Service -Name $pgSvcName -ErrorAction SilentlyContinue
  if ($pgService) {
    if ($pgService.Status -eq 'Running') {
      Stop-Service -Name $pgSvcName -Force:$false
      Write-Host "[OK] Da dung an toan Windows Service '$pgSvcName'." -ForegroundColor Green
    } else {
      Write-Host "[--] Service '$pgSvcName' khong dang chay." -ForegroundColor DarkGray
    }
  } else {
    if ($pids -and $pids.pgPid) {
      Stop-Process -Id ([int]$pids.pgPid) -Force -ErrorAction SilentlyContinue
    }
    $port5433 = Get-NetTCPConnection -LocalPort 5433 -State Listen -ErrorAction SilentlyContinue
    foreach ($conn in $port5433) {
      if ($conn.OwningProcess -gt 0) {
        Stop-Process -Id $conn.OwningProcess -Force -ErrorAction SilentlyContinue
        Write-Host "[OK] Da dung PostgreSQL (PID $($conn.OwningProcess))." -ForegroundColor Green
      }
    }
  }
}

if (Test-Path $pidsPath) {
  Remove-Item -Path $pidsPath -Force -ErrorAction SilentlyContinue
}

Write-Host ''
Write-Host 'Hoan tat dung he thong.' -ForegroundColor Cyan
Read-Host 'Nhan Enter de dong'
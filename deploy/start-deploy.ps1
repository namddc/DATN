param(
  [switch]$Rebuild,
  [switch]$WithLocalTunnel,
  [switch]$NoPause
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'common.ps1')

$projectRoot = Get-ProjectRoot
$clientDir   = Join-Path $projectRoot 'client'
$serverDir   = Join-Path $projectRoot 'server'
$logsDir     = Join-Path $PSScriptRoot 'logs'
$pidsPath    = Join-Path $PSScriptRoot '.pids.json'
$envPath     = Join-Path $PSScriptRoot '.cloudflare.env'
$taskName    = 'HanyuAI-Deploy'
$pgSvcName   = 'postgresql-x64-16'

if (-not (Test-Path $logsDir)) {
  New-Item -ItemType Directory -Path $logsDir -Force | Out-Null
}

Write-Host ''
Write-Host '============================================================' -ForegroundColor Cyan
Write-Host '  HanyuAI - Khoi chay Production (PostgreSQL 16 Service)' -ForegroundColor Cyan
Write-Host '============================================================' -ForegroundColor Cyan
Write-Host ''

$clientIndex = Join-Path $clientDir 'dist\index.html'
$serverEntry = Join-Path $serverDir 'dist\index.js'

if ($Rebuild -or -not (Test-Path $clientIndex)) {
  Write-Host '[1/4] Dang build Frontend (Vite React)...' -ForegroundColor Yellow
  Push-Location $clientDir
  try {
    & npm run build
    if ($LASTEXITCODE -ne 0) { throw 'Frontend build that bai.' }
  } finally {
    Pop-Location
  }
} else {
  Write-Host '[1/4] Frontend dist da san sang.' -ForegroundColor Green
}

if ($Rebuild -or -not (Test-Path $serverEntry)) {
  Write-Host '[2/4] Dang build Backend (TypeScript)...' -ForegroundColor Yellow
  Push-Location $serverDir
  try {
    & npm run build
    if ($LASTEXITCODE -ne 0) { throw 'Backend build that bai.' }
  } finally {
    Pop-Location
  }
} else {
  Write-Host '[2/4] Backend dist da san sang.' -ForegroundColor Green
}

$pids = @{}
if (Test-Path $pidsPath) {
  try {
    $oldPids = Get-Content -Path $pidsPath -Raw | ConvertFrom-Json
    if ($oldPids.pgPid) { $pids.pgPid = [int]$oldPids.pgPid }
    if ($oldPids.serverPid) { $pids.serverPid = [int]$oldPids.serverPid }
  } catch { }
}

$pgService = Get-Service -Name $pgSvcName -ErrorAction SilentlyContinue
if ($pgService) {
  if ($pgService.Status -ne 'Running') {
    Write-Host "[3/4] Dang khoi dong Windows Service '$pgSvcName'..." -ForegroundColor Yellow
    Start-Service -Name $pgSvcName
  }
  $pgReady = $false
  for ($i = 0; $i -lt 60; $i++) {
    if (Test-TcpPort -Port 5433) { $pgReady = $true; break }
    Start-Sleep -Milliseconds 500
  }
  if (-not $pgReady) {
    throw "PostgreSQL service '$pgSvcName' khong mo duoc port 5433 trong 30 giay."
  }
  $pids.pgService = $pgSvcName
  Write-Host "[3/4] PostgreSQL 16 Service dang chay tren port 5433." -ForegroundColor Green
} elseif (-not (Test-TcpPort -Port 5433)) {
  Write-Host '[3/4] Khong thay Windows Service, fallback sang start-local-pg.mjs...' -ForegroundColor Yellow
  $pgProc = Start-Process -FilePath 'node' `
    -ArgumentList 'scripts/start-local-pg.mjs' `
    -WorkingDirectory $serverDir `
    -WindowStyle Hidden `
    -RedirectStandardOutput (Join-Path $logsDir 'pg.out.log') `
    -RedirectStandardError (Join-Path $logsDir 'pg.err.log') `
    -PassThru
  $pids.pgPid = $pgProc.Id

  $pgReady = $false
  for ($i = 0; $i -lt 50; $i++) {
    if (Test-TcpPort -Port 5433) { $pgReady = $true; break }
    Start-Sleep -Milliseconds 500
  }
  if (-not $pgReady) {
    throw 'PostgreSQL khong mo duoc port 5433 trong 25 giay. Kiem tra deploy\logs\pg.err.log.'
  }
  Write-Host "      PostgreSQL san sang (PID $($pgProc.Id))." -ForegroundColor Green
} else {
  Write-Host '[3/4] PostgreSQL dang chay tren port 5433.' -ForegroundColor Green
}

$bootTask = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
if ($Rebuild) {
  if ($bootTask -and $bootTask.State -eq 'Running') {
    Stop-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
    Start-Sleep -Milliseconds 800
  }
  Get-NetTCPConnection -LocalPort 4000 -State Listen -ErrorAction SilentlyContinue | ForEach-Object {
    if ($_.OwningProcess -gt 0) {
      Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue
    }
  }
  Start-Sleep -Milliseconds 600
}

if (-not (Test-TcpPort -Port 4000)) {
  if ($bootTask) {
    Write-Host "[4/4] Dang kich hoat Scheduled Task '$taskName' (port 4000)..." -ForegroundColor Yellow
    Start-ScheduledTask -TaskName $taskName
  } else {
    Write-Host '[4/4] Dang khoi dong Express Production Server (port 4000)...' -ForegroundColor Yellow
    $prevNodeEnv = $env:NODE_ENV
    $env:NODE_ENV = 'production'
    try {
      $srvProc = Start-Process -FilePath 'node' `
        -ArgumentList 'dist/index.js' `
        -WorkingDirectory $serverDir `
        -WindowStyle Hidden `
        -RedirectStandardOutput (Join-Path $logsDir 'server.out.log') `
        -RedirectStandardError (Join-Path $logsDir 'server.err.log') `
        -PassThru
    } finally {
      if ($null -eq $prevNodeEnv) {
        Remove-Item Env:NODE_ENV -ErrorAction SilentlyContinue
      } else {
        $env:NODE_ENV = $prevNodeEnv
      }
    }
    $pids.serverPid = $srvProc.Id
  }

  $srvReady = $false
  for ($i = 0; $i -lt 50; $i++) {
    try {
      $resp = Invoke-WebRequest -Uri 'http://127.0.0.1:4000/api/health' -UseBasicParsing -TimeoutSec 2
      if ($resp.StatusCode -eq 200) { $srvReady = $true; break }
    } catch { }
    Start-Sleep -Milliseconds 500
  }
  if (-not $srvReady) {
    throw 'Backend Express khong phan hoi /api/health. Kiem tra deploy\logs\server.err.log.'
  }
  Write-Host '[4/4] Backend + Frontend Production san sang tren port 4000.' -ForegroundColor Green
} else {
  Write-Host '[4/4] HanyuAI Server dang chay tren port 4000.' -ForegroundColor Green
}

$pids | ConvertTo-Json | Set-Content -Path $pidsPath -Encoding UTF8

$cfEnv = Read-DeployEnv -EnvPath $envPath
$publicDomain = $cfEnv['PUBLIC_DOMAIN']
$tunnelToken  = $cfEnv['CLOUDFLARE_TUNNEL_TOKEN']

Write-Host ''
Write-Host '------------------------------------------------------------' -ForegroundColor DarkGray
Write-Host '  Noi bo  : http://127.0.0.1:4000' -ForegroundColor White
if ($publicDomain) {
  Write-Host "  Hoc vien: https://$publicDomain" -ForegroundColor Green
  Write-Host "  Quan tri: https://$publicDomain/admin/login" -ForegroundColor Green
}
$cfSvc = Get-Service -Name 'cloudflared' -ErrorAction SilentlyContinue
if ($cfSvc -and $cfSvc.Status -eq 'Running') {
  Write-Host '  Cloudflare Tunnel Service dang chay 24/7 ngay tren may Windows nay.' -ForegroundColor Cyan
} elseif ($cfSvc) {
  Write-Host '  Cloudflare Tunnel Service dang dung -> hay chay setup-this-pc-as-server.bat de bat lai.' -ForegroundColor Yellow
} else {
  Write-Host '  Chua cai Cloudflare Tunnel Service -> hay chay setup-this-pc-as-server.bat (1 click).' -ForegroundColor Yellow
}
Write-Host '------------------------------------------------------------' -ForegroundColor DarkGray
Write-Host ''

if ($WithLocalTunnel) {
  $cf = Resolve-CloudflaredPath
  if (-not $cf) {
    throw 'Chua tim thay cloudflared.exe tren may nay.'
  }
  if ($tunnelToken) {
    Write-Host 'Dang ket noi Cloudflare Named Tunnel cuc bo (bang Token)...' -ForegroundColor Cyan
    & $cf tunnel --no-autoupdate run --token $tunnelToken
    exit $LASTEXITCODE
  } else {
    Write-Host 'Dang mo Quick Tunnel tro ve http://127.0.0.1:4000 ...' -ForegroundColor Cyan
    & $cf tunnel --no-autoupdate --url http://127.0.0.1:4000
    exit $LASTEXITCODE
  }
}

if (-not $NoPause) {
  Write-Host 'He thong dang chay nen an toan. Ban co the dong cua so nay.' -ForegroundColor Green
}
exit 0
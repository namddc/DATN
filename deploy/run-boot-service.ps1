$ErrorActionPreference = 'Continue'

$projectRoot = Split-Path -Parent $PSScriptRoot
$serverDir   = Join-Path $projectRoot 'server'
$logsDir     = Join-Path $PSScriptRoot 'logs'
$pidsPath    = Join-Path $PSScriptRoot '.pids.json'
$watchdogLog = Join-Path $logsDir 'boot-watchdog.log'
$nodeExe     = 'C:\Program Files\nodejs\node.exe'

if (-not (Test-Path $logsDir)) {
  New-Item -ItemType Directory -Path $logsDir -Force | Out-Null
}

function Write-WatchdogLog([string]$msg) {
  $ts = (Get-Date).ToString('yyyy-MM-dd HH:mm:ss')
  Add-Content -Path $watchdogLog -Value "[$ts] $msg" -Encoding UTF8
}

function Test-LocalPort([int]$Port) {
  $client = New-Object System.Net.Sockets.TcpClient
  try {
    $ar = $client.BeginConnect('127.0.0.1', $Port, $null, $null)
    $ok = $ar.AsyncWaitHandle.WaitOne(600, $false)
    if (-not $ok) { return $false }
    $client.EndConnect($ar)
    return $true
  } catch {
    return $false
  } finally {
    $client.Dispose()
  }
}

function Ensure-PostgresService {
  $svc = Get-Service -Name 'postgresql-x64-16' -ErrorAction SilentlyContinue
  if ($svc -and $svc.Status -ne 'Running') {
    Write-WatchdogLog 'Starting Windows service postgresql-x64-16...'
    try {
      Start-Service -Name 'postgresql-x64-16' -ErrorAction Stop
    } catch {
      Write-WatchdogLog "Start-Service postgresql-x64-16 error: $($_.Exception.Message)"
    }
  }
  for ($i = 0; $i -lt 120; $i++) {
    if (Test-LocalPort -Port 5433) { return $true }
    Start-Sleep -Seconds 1
  }
  return $false
}

function Ensure-TailscaleService {
  $tsSvc = Get-Service -Name 'Tailscale' -ErrorAction SilentlyContinue
  if ($tsSvc -and $tsSvc.Status -ne 'Running') {
    Write-WatchdogLog 'Starting Windows service Tailscale...'
    try {
      Start-Service -Name 'Tailscale' -ErrorAction Stop
    } catch {
      Write-WatchdogLog "Start-Service Tailscale error: $($_.Exception.Message)"
    }
  }
}

Write-WatchdogLog 'Boot service watchdog started.'

if (-not (Ensure-PostgresService)) {
  Write-WatchdogLog 'ERROR: PostgreSQL port 5433 did not become ready within 120s.'
}
Ensure-TailscaleService

Get-NetTCPConnection -LocalPort 4000 -State Listen -ErrorAction SilentlyContinue | ForEach-Object {
  if ($_.OwningProcess -gt 0) {
    Write-WatchdogLog "Stopping stale listener PID $($_.OwningProcess) on port 4000."
    Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue
  }
}

while ($true) {
  if (-not (Test-LocalPort -Port 5433)) {
    [void](Ensure-PostgresService)
  }
  Ensure-TailscaleService

  $prevNodeEnv = $env:NODE_ENV
  $env:NODE_ENV = 'production'
  try {
    $srvProc = Start-Process -FilePath $nodeExe `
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

  @{ serverPid = $srvProc.Id; pgService = 'postgresql-x64-16' } | ConvertTo-Json | Set-Content -Path $pidsPath -Encoding UTF8
  Write-WatchdogLog "Started HanyuAI Express Backend (PID $($srvProc.Id))."

  $srvProc.WaitForExit()
  $exitCode = $srvProc.ExitCode
  Write-WatchdogLog "HanyuAI Express Backend exited with code $exitCode. Restarting in 5s..."
  Start-Sleep -Seconds 5
}
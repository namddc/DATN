Set-StrictMode -Version Latest

function Get-ProjectRoot {
  return (Split-Path -Parent $PSScriptRoot)
}

function Resolve-CloudflaredPath {
  $cmd = Get-Command cloudflared -ErrorAction SilentlyContinue
  if ($cmd -and $cmd.Source -and (Test-Path $cmd.Source)) {
    return $cmd.Source
  }

  $candidates = @(
    (Join-Path $PSScriptRoot 'bin\cloudflared.exe'),
    (Join-Path ${env:ProgramFiles(x86)} 'cloudflared\cloudflared.exe'),
    (Join-Path $env:ProgramFiles 'cloudflared\cloudflared.exe'),
    (Join-Path $env:LOCALAPPDATA 'Microsoft\WinGet\Links\cloudflared.exe'),
    (Join-Path $env:USERPROFILE 'scoop\shims\cloudflared.exe')
  )

  foreach ($p in $candidates) {
    if ($p -and (Test-Path $p)) {
      return $p
    }
  }

  return $null
}

function Test-TcpPort {
  param(
    [string]$HostName = '127.0.0.1',
    [int]$Port,
    [int]$TimeoutMs = 600
  )

  $client = New-Object System.Net.Sockets.TcpClient
  try {
    $async = $client.BeginConnect($HostName, $Port, $null, $null)
    $ok = $async.AsyncWaitHandle.WaitOne($TimeoutMs, $false)
    if (-not $ok) {
      return $false
    }
    $client.EndConnect($async)
    return $true
  } catch {
    return $false
  } finally {
    $client.Dispose()
  }
}

function Read-DeployEnv {
  param([string]$EnvPath)
  $map = @{}
  if (-not (Test-Path $EnvPath)) {
    return $map
  }
  foreach ($line in Get-Content -Path $EnvPath -Encoding UTF8) {
    $trimmed = $line.Trim()
    if (-not $trimmed -or $trimmed.StartsWith('#')) { continue }
    $idx = $trimmed.IndexOf('=')
    if ($idx -le 0) { continue }
    $key = $trimmed.Substring(0, $idx).Trim()
    $val = $trimmed.Substring($idx + 1).Trim()
    if ($val.StartsWith('"') -and $val.EndsWith('"') -and $val.Length -ge 2) {
      $val = $val.Substring(1, $val.Length - 2)
    }
    $map[$key] = $val
  }
  return $map
}

function Save-DeployEnv {
  param(
    [string]$EnvPath,
    [hashtable]$Values
  )
  $lines = @(
    '# HanyuAI Cloudflare Tunnel Configuration (auto-generated, kept local via .gitignore)'
  )
  foreach ($k in ($Values.Keys | Sort-Object)) {
    $v = [string]$Values[$k]
    if ($v) {
      $lines += "$k=$v"
    }
  }
  Set-Content -Path $EnvPath -Value $lines -Encoding UTF8
}

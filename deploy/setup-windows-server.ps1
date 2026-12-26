#Requires -Version 5.1
param(
  [switch]$NoPause
)

$ErrorActionPreference = 'Continue'
. (Join-Path $PSScriptRoot 'common.ps1')

$logsDir  = Join-Path $PSScriptRoot 'logs'
if (-not (Test-Path $logsDir)) { New-Item -ItemType Directory -Path $logsDir -Force | Out-Null }
$setupLog = Join-Path $logsDir 'setup-windows-server.log'
Start-Transcript -Path $setupLog -Force | Out-Null

try {
  $isAdmin = ([Security.Principal.WindowsPrincipal] [Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole(
    [Security.Principal.WindowsBuiltInRole]::Administrator
  )
  if (-not $isAdmin) {
    Write-Host '[LOI] Can chay voi quyen Administrator.' -ForegroundColor Red
    exit 1
  }

  $bootScript = Join-Path $PSScriptRoot 'run-boot-service.ps1'
  $taskName   = 'HanyuAI-Deploy'
  $pgSvcName  = 'postgresql-x64-16'

  Write-Host ''
  Write-Host '====================================================================' -ForegroundColor Cyan
  Write-Host '  HanyuAI — Cau hinh May nay lam Server 24/7 (LAN + HTTPS Public)' -ForegroundColor Cyan
  Write-Host '====================================================================' -ForegroundColor Cyan
  Write-Host ''

  # 1. PostgreSQL 16 (port 5433)
  try {
    $pgSvc = Get-Service -Name $pgSvcName -ErrorAction Stop
    Set-Service -Name $pgSvcName -StartupType Automatic -ErrorAction SilentlyContinue
    if ($pgSvc.Status -ne 'Running') { Start-Service -Name $pgSvcName -ErrorAction Stop }
    Write-Host '[1/5] PostgreSQL 16 (port 5433): DANG CHAY (Automatic).' -ForegroundColor Green
  } catch {
    Write-Host "[1/5] CANH BAO PostgreSQL: $($_.Exception.Message)" -ForegroundColor Yellow
  }

  # 2. HanyuAI-Deploy SYSTEM Watchdog (port 4000)
  try {
    $existingTask = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
    if (-not $existingTask) {
      $action    = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$bootScript`""
      $trigger   = New-ScheduledTaskTrigger -AtStartup
      $principal = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
      $settings  = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Days 0) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)
      Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
    }
    Stop-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
    Start-Sleep -Milliseconds 800
    Get-NetTCPConnection -LocalPort 4000 -State Listen -ErrorAction SilentlyContinue | ForEach-Object {
      if ($_.OwningProcess -gt 0) { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }
    }
    Start-Sleep -Milliseconds 500
    Start-ScheduledTask -TaskName $taskName

    $localOk = $false
    for ($i = 0; $i -lt 30; $i++) {
      try {
        $resp = Invoke-WebRequest -Uri 'http://127.0.0.1:4000/api/health' -UseBasicParsing -TimeoutSec 2
        if ($resp.StatusCode -eq 200) { $localOk = $true; break }
      } catch { }
      Start-Sleep -Milliseconds 500
    }
    if ($localOk) {
      Write-Host '[2/5] HanyuAI Server (port 4000): DANG CHAY 24/7 (SYSTEM Watchdog).' -ForegroundColor Green
    } else {
      Write-Host '[2/5] CANH BAO: Port 4000 chua phan hoi sau 15s.' -ForegroundColor Yellow
    }
  } catch {
    Write-Host "[2/5] LOI HanyuAI-Deploy: $($_.Exception.Message)" -ForegroundColor Red
  }

  # 3. Mo Windows Firewall Inbound TCP 4000 (dung netsh cho on dinh 100% tren moi phien ban Windows)
  $lanIp = '127.0.0.1'
  try {
    $ruleName = 'HanyuAI Server TCP 4000'
    & netsh advfirewall firewall delete rule name="$ruleName" 2>$null | Out-Null
    & netsh advfirewall firewall add rule name="$ruleName" dir=in action=allow protocol=TCP localport=4000 profile=any | Out-Null
    $foundIp = (Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue | Where-Object {
      $_.IPAddress -match '^(192\.168\.|10\.)' -and $_.InterfaceAlias -notlike '*vEthernet*'
    } | Select-Object -First 1 -ExpandProperty IPAddress)
    if ($foundIp) { $lanIp = $foundIp }
    Write-Host "[3/5] Firewall LAN TCP 4000: DA MO -> http://$lanIp`:4000" -ForegroundColor Green
  } catch {
    Write-Host "[3/5] CANH BAO Firewall: $($_.Exception.Message)" -ForegroundColor Yellow
  }

  # 4. Tat Sleep/Hibernate khi cam dien
  try {
    & powercfg /change standby-timeout-ac 0 | Out-Null
    & powercfg /change hibernate-timeout-ac 0 | Out-Null
    Write-Host '[4/5] Nguon dien Server: Da tat Sleep/Hibernate khi cam dien.' -ForegroundColor Green
  } catch {
    Write-Host "[4/5] CANH BAO powercfg: $($_.Exception.Message)" -ForegroundColor Yellow
  }

  # 5. Bat Tailscale Service & mo Tailscale Funnel HTTPS cong khai -> port 4000
  $tsUrl = $null
  try {
    $tsSvc = Get-Service -Name 'Tailscale' -ErrorAction SilentlyContinue
    $tsExe = (Get-Command tailscale -ErrorAction SilentlyContinue).Source
    if (-not $tsExe -and (Test-Path 'C:\Program Files\Tailscale\tailscale.exe')) {
      $tsExe = 'C:\Program Files\Tailscale\tailscale.exe'
    }

    if ($tsSvc -and $tsExe) {
      Set-Service -Name 'Tailscale' -StartupType Automatic -ErrorAction SilentlyContinue
      if ($tsSvc.Status -ne 'Running') {
        Write-Host '[5/5] Dang bat Tailscale Service...' -ForegroundColor Yellow
        Start-Service -Name 'Tailscale' -ErrorAction Stop
        Start-Sleep -Seconds 4
      }
      $tsStatusJson = (& $tsExe status --json 2>$null | Out-String)
      $tsObj = $tsStatusJson | ConvertFrom-Json
      if ($tsObj -and $tsObj.BackendState -eq 'Running' -and $tsObj.Self.DNSName) {
        $dns = $tsObj.Self.DNSName.TrimEnd('.')
        Write-Host "[5/5] Dang mo Tailscale Funnel HTTPS -> port 4000..." -ForegroundColor Yellow
        & $tsExe funnel --bg 4000 2>&1 | Out-Host
        $tsUrl = "https://$dns"
        Write-Host "[5/5] Tailscale Funnel HTTPS: $tsUrl" -ForegroundColor Green
      } else {
        Write-Host "[5/5] Tailscale dang chay nhung trang thai la: $($tsObj.BackendState). Hay mo app Tailscale -> Log in." -ForegroundColor Yellow
      }
    } else {
      Write-Host '[5/5] Khong tim thay Tailscale tren may.' -ForegroundColor Yellow
    }
  } catch {
    Write-Host "[5/5] LOI Tailscale: $($_.Exception.Message)" -ForegroundColor Yellow
  }

  Write-Host ''
  Write-Host '====================================================================' -ForegroundColor Green
  Write-Host '  HOAN TAT CAU HINH SERVER HANYUAI 24/7!' -ForegroundColor Green
  Write-Host '--------------------------------------------------------------------' -ForegroundColor DarkGray
  Write-Host '  Tren may nay    : http://localhost:4000' -ForegroundColor White
  Write-Host "  Cung mang Wi-Fi : http://$lanIp`:4000" -ForegroundColor Cyan
  if ($tsUrl) {
    Write-Host "  Public HTTPS    : $tsUrl" -ForegroundColor Green
    Write-Host "  Admin HTTPS     : $tsUrl/admin/login" -ForegroundColor Green
  }
  Write-Host '====================================================================' -ForegroundColor Green
  Write-Host ''
} finally {
  Stop-Transcript -ErrorAction SilentlyContinue | Out-Null
  if (-not $NoPause) {
    Read-Host 'Nhan Enter de dong cua so nay'
  }
}

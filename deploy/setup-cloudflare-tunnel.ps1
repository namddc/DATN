$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'common.ps1')

$projectRoot = Get-ProjectRoot
$envPath = Join-Path $PSScriptRoot '.cloudflare.env'
$cf = Resolve-CloudflaredPath

Write-Host ''
Write-Host '============================================================' -ForegroundColor Cyan
Write-Host '  HanyuAI - Cau hinh Cloudflare Named Tunnel (Domain rieng)' -ForegroundColor Cyan
Write-Host '============================================================' -ForegroundColor Cyan
Write-Host ''

if (-not $cf) {
  Write-Host '[LOI] Chua tim thay cloudflared tren may.' -ForegroundColor Red
  Write-Host 'Hay cai dat bang lenh:' -ForegroundColor Yellow
  Write-Host '  winget install --id Cloudflare.cloudflared --exact' -ForegroundColor White
  Read-Host 'Nhan Enter de thoat'
  exit 1
}

Write-Host "Da tim thay cloudflared: $cf" -ForegroundColor Green
& $cf --version
Write-Host ''
Write-Host 'Chon cach ket noi Cloudflare Tunnel:' -ForegroundColor Yellow
Write-Host '  [1] Dan Tunnel Token tu Cloudflare Zero Trust Dashboard (Khuyen dung)'
Write-Host '  [2] Dang nhap va tao Named Tunnel bang CLI (cloudflared tunnel login)'
Write-Host ''
$choice = Read-Host 'Nhap lua chon (1 hoac 2, mac dinh 1)'
if (-not $choice) { $choice = '1' }

if ($choice -eq '1') {
  Write-Host ''
  Write-Host '--- HUONG DAN LAY TUNNEL TOKEN ---' -ForegroundColor Cyan
  Write-Host '1. Mo: https://one.dash.cloudflare.com/'
  Write-Host '2. Vao Networks -> Tunnels -> Create a tunnel -> Chon Cloudflared'
  Write-Host '3. Dat ten tunnel (vi du: hanyuai)'
  Write-Host '4. O buoc Public Hostname:'
  Write-Host '   - Subdomain / Domain: chon domain cua ban (vd: hanyuai.tenmiencuaban.com)'
  Write-Host '   - Service Type: HTTP'
  Write-Host '   - Service URL : 127.0.0.1:4000'
  Write-Host '5. Copy chuoi Token (doan ma dai sau chu --token ...) va dan vao day.'
  Write-Host ''

  $token = (Read-Host 'Dan CLOUDFLARE_TUNNEL_TOKEN').Trim()
  if ($token -match '--token\s+([^\s]+)') {
    $token = $Matches[1]
  }
  if (-not $token) {
    Write-Host '[LOI] Token khong duoc de trong.' -ForegroundColor Red
    Read-Host 'Nhan Enter de thoat'
    exit 1
  }

  $domain = (Read-Host 'Nhap ten mien ban vua gan (vd: hanyuai.example.com)').Trim()
  $domain = $domain -replace '^https?://', '' -replace '/.*$', ''

  Save-DeployEnv -EnvPath $envPath -Values @{
    CLOUDFLARE_TUNNEL_TOKEN = $token
    PUBLIC_DOMAIN           = $domain
  }

  Write-Host ''
  Write-Host "[OK] Da luu cau hinh vao $envPath" -ForegroundColor Green
  Write-Host 'Buoc tiep theo: Bam dup file start-deploy.bat de chay website online!' -ForegroundColor Cyan
  Write-Host ''
  Read-Host 'Nhan Enter de hoan tat'
  exit 0
}
elseif ($choice -eq '2') {
  $cfDir = Join-Path $env:USERPROFILE '.cloudflared'
  $certFile = Join-Path $cfDir 'cert.pem'

  if (-not (Test-Path $certFile)) {
    Write-Host ''
    Write-Host 'Trinh duyet se mo trang dang nhap Cloudflare de cap quyen cho may nay...' -ForegroundColor Yellow
    & $cf tunnel login
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path $certFile)) {
      Write-Host '[LOI] Dang nhap Cloudflare that bai hoac chua co cert.pem.' -ForegroundColor Red
      Read-Host 'Nhan Enter de thoat'
      exit 1
    }
  } else {
    Write-Host "Da co chung chi dang nhap Cloudflare tai $certFile" -ForegroundColor Green
  }

  $tunnelName = (Read-Host 'Nhap ten tunnel (mac dinh: hanyuai)').Trim()
  if (-not $tunnelName) { $tunnelName = 'hanyuai' }

  $hostname = (Read-Host 'Nhap ten mien day du muon tro (vd: hanyuai.example.com)').Trim()
  $hostname = $hostname -replace '^https?://', '' -replace '/.*$', ''
  if (-not $hostname) {
    Write-Host '[LOI] Ten mien khong duoc de trong.' -ForegroundColor Red
    Read-Host 'Nhan Enter de thoat'
    exit 1
  }

  $existingJson = & $cf tunnel list --output json 2>$null | ConvertFrom-Json
  $foundTunnel = $null
  if ($existingJson) {
    $foundTunnel = $existingJson | Where-Object { $_.name -eq $tunnelName -and -not $_.deleted_at } | Select-Object -First 1
  }

  if (-not $foundTunnel) {
    Write-Host "Dang tao tunnel '$tunnelName'..." -ForegroundColor Yellow
    & $cf tunnel create $tunnelName
    if ($LASTEXITCODE -ne 0) {
      Write-Host '[LOI] Khong the tao tunnel.' -ForegroundColor Red
      Read-Host 'Nhan Enter de thoat'
      exit 1
    }
    $existingJson = & $cf tunnel list --output json 2>$null | ConvertFrom-Json
    $foundTunnel = $existingJson | Where-Object { $_.name -eq $tunnelName -and -not $_.deleted_at } | Select-Object -First 1
  } else {
    Write-Host "Su dung tunnel co san '$tunnelName' ($($foundTunnel.id))." -ForegroundColor Green
  }

  if (-not $foundTunnel -or -not $foundTunnel.id) {
    Write-Host '[LOI] Khong lay duoc Tunnel ID.' -ForegroundColor Red
    Read-Host 'Nhan Enter de thoat'
    exit 1
  }

  $credFile = Join-Path $cfDir "$($foundTunnel.id).json"
  if (-not (Test-Path $credFile)) {
    Write-Host "[LOI] Khong tim thay file credentials: $credFile" -ForegroundColor Red
    Read-Host 'Nhan Enter de thoat'
    exit 1
  }

  $configPath = Join-Path $cfDir 'config.yml'
  $yamlLines = @(
    "tunnel: $($foundTunnel.id)",
    "credentials-file: $credFile",
    '',
    'ingress:',
    "  - hostname: $hostname",
    '    service: http://127.0.0.1:4000',
    '  - service: http_status:404'
  )
  Set-Content -Path $configPath -Value $yamlLines -Encoding UTF8
  Write-Host "[OK] Da ghi $configPath" -ForegroundColor Green

  Write-Host "Dang tro DNS $hostname -> tunnel $tunnelName..." -ForegroundColor Yellow
  & $cf tunnel route dns $tunnelName $hostname
  if ($LASTEXITCODE -ne 0) {
    Write-Host '[CANH BAO] Chua tu dong tao duoc ban ghi DNS (co the ban ghi da ton tai). Hay kiem tra muc DNS tren Cloudflare.' -ForegroundColor Yellow
  }

  Save-DeployEnv -EnvPath $envPath -Values @{
    CLOUDFLARE_TUNNEL_NAME = $tunnelName
    PUBLIC_DOMAIN          = $hostname
  }

  Write-Host ''
  Write-Host "[OK] Hoan tat! Da luu cau hinh vao $envPath" -ForegroundColor Green
  Write-Host 'Buoc tiep theo: Bam dup file start-deploy.bat de chay website online!' -ForegroundColor Cyan
  Write-Host ''
  Read-Host 'Nhan Enter de hoan tat'
  exit 0
}
else {
  Write-Host '[LOI] Lua chon khong hop le.' -ForegroundColor Red
  Read-Host 'Nhan Enter de thoat'
  exit 1
}

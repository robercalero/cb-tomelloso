# Proceso persistente del backend para desarrollo local.
# Por que no usar Start-Job con -KeepUp: los jobs mueren con la sesion
# de PowerShell que los creo. Este script usa Start-Process -PassThru
# y guarda el PID en .dev-backend.pid para poder pararlo despues.
#
# Uso:
#   powershell -ExecutionPolicy Bypass -File scripts\dev-backend.ps1 start  [-Port 3000]
#   powershell -ExecutionPolicy Bypass -File scripts\dev-backend.ps1 status [-Port 3000]
#   powershell -ExecutionPolicy Bypass -File scripts\dev-backend.ps1 stop
#
param(
  [ValidateSet('start', 'stop', 'status', 'restart')]
  [string]$Action = 'status',
  [int]$Port = 3000
)

$ErrorActionPreference = 'Stop'
$BackendDir = Split-Path -Parent $PSScriptRoot
$PidFile = Join-Path $BackendDir '.dev-backend.pid'
$OutLog = Join-Path $BackendDir 'dev-backend.log'
$ErrLog = Join-Path $BackendDir 'dev-backend.err'

function Get-PortOwner($port) {
  $lines = netstat -ano -p TCP | Select-String ":$port\s"
  foreach ($l in $lines) {
    if ($l.Line -match 'LISTENING\s+(\d+)\s*$') { return [int]$Matches[1] }
  }
  return $null
}

function Get-SavedPid() {
  if (Test-Path -LiteralPath $PidFile) {
    $raw = (Get-Content -LiteralPath $PidFile -TotalCount 1).Trim()
    $id = 0
    if ([int]::TryParse($raw, [ref]$id)) { return $id }
  }
  return $null
}

function Test-Alive($id) {
  try { $p = Get-Process -Id $id -ErrorAction Stop; return $true } catch { return $false }
}

if ($Action -eq 'stop') {
  $id = Get-SavedPid
  if ($id -and (Test-Alive $id)) {
    Write-Host ("Deteniendo backend PID " + $id + "...")
    Stop-Process -Id $id -Force
    Start-Sleep -Seconds 2
  } else { Write-Host 'No hay PID guardado o ya no esta vivo.' }
  $owner = Get-PortOwner $Port
  if ($owner) {
    Write-Host ("Puerto " + $Port + " aun ocupado por PID " + $owner + " - forzando parada...")
    Stop-Process -Id $owner -Force -ErrorAction SilentlyContinue
    Start-Sleep -Seconds 2
  }
  if (Test-Path -LiteralPath $PidFile) { Remove-Item -LiteralPath $PidFile -Force }
  Write-Host 'Backend detenido.'
  exit 0
}

if ($Action -eq 'status') {
  $id = Get-SavedPid
  $owner = Get-PortOwner $Port
  Write-Host ("PidFile: " + $id + " | Puerto " + $Port + " owner: " + $owner)
  try {
    $r = Invoke-WebRequest -Uri ("http://localhost:" + $Port + "/api/v1/health") -TimeoutSec 5 -UseBasicParsing
    Write-Host ("Health: " + $r.StatusCode + " " + $r.Content)
  } catch { Write-Host 'Health: SIN RESPUESTA' }
  exit 0
}

# start / restart
if ($Action -eq 'restart') {
  & powershell -ExecutionPolicy Bypass -File $PSCommandPath stop -Port $Port
}

$owner = Get-PortOwner $Port
if ($owner) { throw ("El puerto " + $Port + " ya esta ocupado por PID " + $owner + ". Usa stop primero.") }

Write-Host 'Compilando backend (npm run build)...'
Push-Location $BackendDir
try {
  npm run build
  if ($LASTEXITCODE -ne 0) { throw ("npm run build fallo con codigo " + $LASTEXITCODE) }
} finally { Pop-Location }

foreach ($f in @($OutLog, $ErrLog)) {
  if (Test-Path -LiteralPath $f) { Remove-Item -LiteralPath $f -Force }
}

# El hijo hereda $env del padre: asi evitamos "cmd /c set ... &&".
$env:PORT = "$Port"
$env:BASE_URL = "http://localhost:$Port"
$proc = Start-Process -FilePath "node" -ArgumentList "dist/main" `
  -WorkingDirectory $BackendDir `
  -RedirectStandardOutput $OutLog -RedirectStandardError $ErrLog `
  -WindowStyle Hidden -PassThru
$proc.Id | Set-Content -LiteralPath $PidFile -Encoding Ascii
Write-Host ("Backend arrancado: PID " + $proc.Id + " en puerto " + $Port + " (PID guardado en .dev-backend.pid)")

$healthUrl = "http://localhost:$Port/api/v1/health"
$deadline = (Get-Date).AddSeconds(60)
$ready = $false
while ((Get-Date) -lt $deadline) {
  if ($proc.HasExited) {
    Write-Host 'El proceso termino antes de estar listo. Ultimas lineas:'
    Get-Content -LiteralPath $OutLog -Tail 20 -ErrorAction SilentlyContinue
    Get-Content -LiteralPath $ErrLog -Tail 20 -ErrorAction SilentlyContinue
    throw 'Arranque fallido.'
  }
  try {
    $r = Invoke-WebRequest -Uri $healthUrl -TimeoutSec 5 -UseBasicParsing
    if ($r.StatusCode -eq 200) { $ready = $true; break }
  } catch { Start-Sleep -Seconds 2 }
}
if (-not $ready) { throw 'Timeout esperando /api/v1/health.' }
Write-Host 'Backend listo y persistente (sobrevive al cierre de esta sesion).'

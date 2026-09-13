# Diagnostico seguro del backend CB Tomelloso.
# Sustituye al patron problematico:
#   Start-Process cmd "/c set PORT=3001 && node dist/main" -WindowStyle Hidden -Redirect...
# que dejaba un node.exe huerfano (sin PID guardado), con el puerto 3001 ocupado
# y diag.log/diag.err bloqueados para siempre.
#
# Uso:
#   powershell -ExecutionPolicy Bypass -File scripts\diag-backend.ps1 [-Port 3001] [-TimeoutSec 60] [-KeepUp] [-SkipBuild]
#
param(
  [int]$Port = 3001,
  [int]$TimeoutSec = 60,
  [switch]$KeepUp,
  [switch]$SkipBuild
)

$ErrorActionPreference = 'Stop'
$BackendDir = Split-Path -Parent $PSScriptRoot
$DiagLog = Join-Path $BackendDir 'diag.log'
$DiagErr = Join-Path $BackendDir 'diag.err'

function Get-PortOwner($port) {
  $lines = netstat -ano -p TCP | Select-String ":$port\s"
  foreach ($l in $lines) {
    if ($l.Line -match 'LISTENING\s+(\d+)\s*$') { return [int]$Matches[1] }
  }
  return $null
}

# 1. Liberar el puerto antes de arrancar (mata huerfanos de diagnosticos anteriores).
$owner = Get-PortOwner $Port
if ($owner) {
  Write-Host ("Puerto " + $Port + " ocupado por PID " + $owner + " - deteniendo proceso anterior...")
  try { Stop-Process -Id $owner -Force -ErrorAction Stop } catch { Write-Warning ("No se pudo detener PID " + $owner) }
  Start-Sleep -Seconds 2
  if (Get-PortOwner $Port) { throw ("El puerto " + $Port + " sigue ocupado tras intentar liberarlo. Abortado.") }
}

# 2. Limpiar logs antiguos (antes estaban bloqueados por el huerfano).
foreach ($f in @($DiagLog, $DiagErr)) {
  if (Test-Path -LiteralPath $f) { Remove-Item -LiteralPath $f -Force }
}

# 3. Recompilar para que dist/main refleje src (antes se arrancaba un dist posiblemente obsoleto).
if (-not $SkipBuild) {
  Write-Host 'Compilando backend (npm run build)...'
  Push-Location $BackendDir
  try {
    npm run build
    if ($LASTEXITCODE -ne 0) { throw ("npm run build fallo con codigo " + $LASTEXITCODE) }
  } finally { Pop-Location }
}

# 4. Arrancar con Start-Job (con Job Id con seguimiento, sin ventana oculta sin control).
#    Se alinean PORT + BASE_URL para no mezclar :3001 con URLs de :3000.
Write-Host ("Arrancando backend en puerto " + $Port + " (job con seguimiento, timeout " + $TimeoutSec + "s)...")
$job = Start-Job -Name ("cb-backend-diag-" + $Port) -ScriptBlock {
  param($dir, $port)
  $env:PORT = "$port"
  $env:BASE_URL = "http://localhost:$port"
  Set-Location -LiteralPath $dir
  node dist/main 2>&1
} -ArgumentList $BackendDir, $Port

try {
  # 5. Esperar readiness con polling y TIMEOUT DURO (esto es lo que evita quedarse pillado).
  $healthUrl = "http://localhost:$Port/api/v1/health"
  $ready = $false
  $deadline = (Get-Date).AddSeconds($TimeoutSec)
  while ((Get-Date) -lt $deadline) {
    if ($job.State -eq 'Failed') { break }
    try {
      $r = Invoke-WebRequest -Uri $healthUrl -TimeoutSec 5 -UseBasicParsing
      if ($r.StatusCode -eq 200) { $ready = $true; break }
    } catch { Start-Sleep -Seconds 2; continue }
    Start-Sleep -Seconds 2
  }

  # 6. Volcar salida del job a diag.log/diag.err (sin bloquear ficheros).
  $out = Receive-Job -Job $job -Keep 2>&1 | Out-String
  $out | Set-Content -LiteralPath $DiagLog -Encoding UTF8
  if ($job.State -eq 'Failed') {
    $job.ChildJobs[0].JobStateInfo.Reason | Out-String | Set-Content -LiteralPath $DiagErr -Encoding UTF8
  } else {
    '' | Set-Content -LiteralPath $DiagErr -Encoding UTF8
  }

  if (-not $ready) {
    throw ("El backend no respondio en " + $healthUrl + " tras " + $TimeoutSec + "s. Job state: " + $job.State + ". Ver diag.log.")
  }
  Write-Host 'Backend listo.'

  # 7. Smoke tests efectivos (no solo "arranco").
  $checks = @(
    @{ Url = "http://localhost:$Port/api/v1"; Expect = 200 },
    @{ Url = "http://localhost:$Port/api/v1/health"; Expect = 200 },
    @{ Url = "http://localhost:$Port/api/docs"; Expect = 200 }
  )
  $failed = 0
  foreach ($c in $checks) {
    try {
      $r = Invoke-WebRequest -Uri $c.Url -TimeoutSec 10 -UseBasicParsing
      if ($r.StatusCode -eq $c.Expect) {
        Write-Host ("OK   " + $c.Url + " -> " + $r.StatusCode)
      } else {
        Write-Host ("FAIL " + $c.Url + " -> " + $r.StatusCode)
        $failed++
      }
    } catch {
      Write-Host ("FAIL " + $c.Url)
      $failed++
    }
  }

  # Refrescar diag.log con la salida completa hasta ahora.
  Receive-Job -Job $job -Keep 2>&1 | Out-String | Set-Content -LiteralPath $DiagLog -Encoding UTF8

  if ($failed -gt 0) { throw ("Fallaron " + $failed + " smoke checks. Ver diag.log.") }
  Write-Host 'Diagnostico OK: health + root + swagger responden.'

  if ($KeepUp) {
    Write-Host ("KeepUp activo: el backend sigue corriendo en el job " + $job.Name + " (Id " + $job.Id + "). Para detenerlo usa Stop-Job y Remove-Job con ese Id.")
  }
} finally {
  if (-not $KeepUp) {
    Stop-Job -Job $job -ErrorAction SilentlyContinue
    # Volcado final antes de eliminar el job.
    try { Receive-Job -Job $job -Keep 2>&1 | Out-String | Set-Content -LiteralPath $DiagLog -Encoding UTF8 } catch {}
    Remove-Job -Job $job -Force -ErrorAction SilentlyContinue
    Write-Host 'Job detenido y limpiado (sin huerfanos).'
  }
}

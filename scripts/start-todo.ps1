# Lanzador: abre DOS ventanas PowerShell VISIBLES (backend :3000 + frontend :4200).
# Retorna al instante: NO espera, NO hace polling, NO se queda pensando.
# Uso: powershell -ExecutionPolicy Bypass -File scripts\start-todo.ps1
$ErrorActionPreference = 'SilentlyContinue'
$RootDir = Split-Path -Parent $PSScriptRoot
$BackendDir = Join-Path $RootDir 'backend'

function Stop-PortOwner($port) {
  $lines = netstat -ano -p TCP | Select-String ":$port\s"
  foreach ($l in $lines) {
    if ($l.Line -match 'LISTENING\s+(\d+)\s*$') {
      $id = [int]$Matches[1]
      Write-Host ("Liberando puerto " + $port + " (PID " + $id + ")...")
      Stop-Process -Id $id -Force
    }
  }
}

# 1. Parar backend oculto del metodo antiguo si existe.
$PidFile = Join-Path $BackendDir '.dev-backend.pid'
if (Test-Path -LiteralPath $PidFile) {
  $raw = (Get-Content -LiteralPath $PidFile -TotalCount 1).Trim()
  $id = 0
  if ([int]::TryParse($raw, [ref]$id)) { Stop-Process -Id $id -Force }
  Remove-Item -LiteralPath $PidFile -Force
}
# 2. Liberar puertos por si quedo algo colgado.
Stop-PortOwner 3000
Stop-PortOwner 4200
Start-Sleep -Seconds 2

# 3. Abrir ventanas VISIBLES. Start-Process retorna al instante.
$be = Start-Process -FilePath 'powershell.exe' -ArgumentList '-NoExit','-ExecutionPolicy','Bypass','-File',(Join-Path $BackendDir 'scripts\run-backend-visible.ps1') -WorkingDirectory $BackendDir -WindowStyle Normal -PassThru
$fe = Start-Process -FilePath 'powershell.exe' -ArgumentList '-NoExit','-ExecutionPolicy','Bypass','-File',(Join-Path $RootDir 'scripts\run-frontend-visible.ps1') -WorkingDirectory $RootDir -WindowStyle Normal -PassThru
Write-Host ("OK: ventanas abiertas. Backend window PID " + $be.Id + ", Frontend window PID " + $fe.Id)

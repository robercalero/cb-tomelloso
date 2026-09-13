# Ventana VISIBLE: Backend CB Tomelloso (puerto 3000).
# Cierra esta ventana para parar el backend.
# La salida se duplica a dev-backend.log para diagnosticar sin pedir pantallazos.
$Host.UI.RawUI.WindowTitle = 'CB Tomelloso - Backend :3000'
$BackendDir = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $BackendDir
$env:PORT = '3000'
$env:BASE_URL = 'http://localhost:3000'
$LogFile = Join-Path $BackendDir 'dev-backend.log'
Write-Host '=== Backend CB Tomelloso :3000 ==='
# El node hijo sobrevive si se cierra su ventana: buscar el proceso exacto
# (node dist/main del backend) y esperar a que el puerto quede libre.
$leftovers = Get-CimInstance Win32_Process -Filter "name='node.exe'" |
  Where-Object { $_.CommandLine -like '*cb-tomelloso-web*backend*dist/main*' }
foreach ($p in $leftovers) {
  Write-Host ("Deteniendo resto anterior PID " + $p.ProcessId + "...")
  Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue
}
for ($i = 0; $i -lt 15; $i++) {
  $busy = netstat -ano -p TCP | Select-String ":3000\s.*LISTENING"
  if (-not $busy) { break }
  Start-Sleep -Seconds 1
}
Write-Host 'Compilando...'
npm run build 2>&1 | Tee-Object -FilePath $LogFile
if ($LASTEXITCODE -ne 0) {
  Write-Host 'BUILD FALLO. La ventana queda abierta para revisar el error.'
} else {
  Write-Host 'Arrancando node dist/main... (cierra esta ventana para parar)'
  node dist/main 2>&1 | Tee-Object -FilePath $LogFile -Append
}

# Ventana VISIBLE: Frontend CB Tomelloso (puerto 4200).
# Cierra esta ventana para parar el frontend.
$Host.UI.RawUI.WindowTitle = 'CB Tomelloso - Frontend :4200'
$RootDir = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $RootDir
Write-Host '=== Frontend CB Tomelloso :4200 ==='
Write-Host 'Compilando con ng serve (la primera vez tarda 1-3 min, mira el progreso aqui)...'
npx ng serve --port 4200 --host localhost

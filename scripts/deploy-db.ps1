# ============================================================
# deploy-db.ps1 — Reconstruye la BD LOCAL MariaDB/MySQL
# CB Tomelloso — USO LOCAL. No toca Aiven/Render.
# Orden canónico: schema.sql → seeds → migrations 001→003
# Los seeds TS (news/teams/...) los siembra el backend al arrancar (dev).
# ============================================================
param(
    [string]$DbHost = "127.0.0.1",
    [string]$DbPort = "3306",
    [string]$DbUser = "root",
    [string]$DbPass = "123",
    [string]$DbName = "cbtomelloso",
    [string]$MysqlExe = "C:\Program Files\MariaDB 12.3\bin\mysql.exe",
    [switch]$Force
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot

if (-not $Force) {
    $ans = Read-Host "Se va a BORRAR y reconstruir la BD local '$DbName' en ${DbHost}:${DbPort}. Escribe SI para continuar"
    if ($ans -ne "SI") { Write-Host "Cancelado."; exit 0 }
}

if (-not (Test-Path $MysqlExe)) { Write-Host "ERROR: no existe $MysqlExe (ajusta -MysqlExe)"; exit 1 }

$dt = Get-Date -Format "yyyyMMdd_HHmmss"
$backup = "$root\backup_cbtomelloso_$dt.sql"
$dumpExe = Join-Path (Split-Path -Parent $MysqlExe) "mysqldump.exe"
Write-Host "=== 0. Backup previo ===> $backup"
if (Test-Path $dumpExe) {
    & $dumpExe -h $DbHost -P $DbPort -u $DbUser -p"$DbPass" $DbName --result-file="$backup" 2>&1
    if ($LASTEXITCODE -ne 0) { Write-Host "ERROR en backup"; exit 1 }
} else {
    Write-Host "  (mysqldump no encontrado, se continúa sin backup)"
}

function Invoke-SqlFile([string]$file) {
    if (-not (Test-Path $file)) { Write-Host "  (omitido, no existe: $file)"; return }
    Write-Host "=== Aplicando: $file"
    Get-Content $file -Raw | & $MysqlExe -h $DbHost -P $DbPort -u $DbUser -p"$DbPass" $DbName 2>&1
    if ($LASTEXITCODE -ne 0) { Write-Host "ERROR aplicando $file"; exit 1 }
}

Write-Host "=== 1. Drop + create"
& $MysqlExe -h $DbHost -P $DbPort -u $DbUser -p"$DbPass" -e "DROP DATABASE IF EXISTS \`$DbName\`; CREATE DATABASE \`$DbName\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;" 2>&1
if ($LASTEXITCODE -ne 0) { Write-Host "ERROR recreando BD"; exit 1 }

Invoke-SqlFile "$root\database\schema.sql"
Invoke-SqlFile "$root\database\seeds\001_initial_data.sql"
Invoke-SqlFile "$root\database\migrations\001_create_admin_user.sql"
Invoke-SqlFile "$root\database\migrations\002_add_junior_u19_category.sql"
Invoke-SqlFile "$root\database\migrations\003_add_soft_delete_and_media.sql"

Write-Host "=== 2. Verificando"
& $MysqlExe -h $DbHost -P $DbPort -u $DbUser -p"$DbPass" $DbName -e "SHOW TABLES; SELECT COUNT(*) AS users FROM users;" 2>&1
Write-Host "=== LISTO. Arranca el backend para que siembre news/teams/shop (dev) ==="

# Plan de pruebas con MySQL 8.4

Objetivo: que los e2e se ejecuten contra el mismo motor/versión que producción (MySQL 8.4.13) y que exista una fase que valide de verdad `schema.sql` + migraciones, no solo `synchronize`.

## Imagen y evidencia

- Imagen elegida: **`mysql:8.4.13`**.
- Etiqueta verificada en Docker Hub:
  - `GET https://hub.docker.com/v2/repositories/library/mysql/tags/8.4.13` → `200`
  - `name`: `8.4.13`
  - `last_updated`: `2026-12-08T02:02:58.386686Z`
  - `digest`: `sha256:32e5836cf9530d670b55a27114f647c7d6bca27efacb87b47f83b41e7362c378`
- La etiqueta `8.4` tiene el mismo digest, así que `mysql:8.4` es equivalente si 8.4.13 no estuviera disponible.
- En este entorno **Docker no está instalado** (`docker` no se reconoce). Las pruebas de esta fase se hicieron contra MariaDB 12.3 local; MySQL 8.4 queda **PENDIENTE EN MYSQL 8.4**.

## Requisitos

- Docker Desktop con WSL2 (Windows) o Docker Engine + Compose.
- Puerto `3307` libre.
- `backend/.env` con credenciales locales o variables de entorno exportadas.

## Arranque

```powershell
docker compose -f database/docker-compose.test.yml up -d --wait
docker compose -f database/docker-compose.test.yml ps
```

El contenedor usa:

- `utf8mb4` / `utf8mb4_0900_ai_ci` (igual que `collation_server` de Aiven).
- `TZ=UTC` y `--default-time-zone=+00:00`.
- `--sql-mode` con el valor exacto de Aiven documentado en `database/test-sql-mode.txt`.
- Datos efímeros en `tmpfs`.

## Variables para los tests

```powershell
$env:DB_HOST='127.0.0.1'
$env:DB_PORT='3307'
$env:DB_USERNAME='root'
$env:DB_PASSWORD='cbtomelloso_test_root'   # o MYSQL_ROOT_PASSWORD
$env:DB_NAME='cbtomelloso_test'
$env:DB_SSL='DISABLED'
$env:TEST_DB_NAME='cbtomelloso_test'
```

## Fase A — fidelidad de aplicación (`DB_SYNC=true`)

Valida que el código NestJS/TypeORM funciona contra MySQL 8.4.13. El esquema lo crea `synchronize`.

```powershell
$env:DB_SYNC='true'
Remove-Item Env:E2E_PRESERVE_SCHEMA -ErrorAction SilentlyContinue
cd backend
npm run test:e2e
```

Resultado esperado: 5 suites, 39 tests, exit 0 (salvo diferencias reales de motor).

## Fase B — fidelidad de esquema y migraciones (`DB_SYNC=false`)

Valida la ruta real de producción: `database/schema.sql` + migraciones, sin `synchronize`.

1. Crear el esquema base en `cbtomelloso_test`. `schema.sql` está pensado para `cbtomelloso`; para test, genera una copia sustituyendo el nombre:

```powershell
(Get-Content database/schema.sql) `
  -replace '`cbtomelloso`', '`cbtomelloso_test`' `
  -replace 'cbtomelloso_user', 'cbtomelloso_test_user' |
  mysql -h 127.0.0.1 -P 3307 -u root -p cbtomelloso_test
```

> `schema.sql` crea un usuario local con una password de ejemplo. Para test puedes comentar el bloque `CREATE USER`/`GRANT` o ignorar el aviso de usuario existente. No commitees credenciales reales.

2. Aplicar migraciones con el runner (001 es solo local; 002-004 son las que validan la ruta de producción; 005 es opcional):

```powershell
cd backend
npm run db:dry-run
npm run db:migrate
npm run db:check
```

3. Ejecutar los e2e conservando el esquema (no se hace DROP/CREATE en `global-setup`):

```powershell
$env:E2E_PRESERVE_SCHEMA='true'
$env:DB_SYNC='false'
npm run test:e2e
```

`global-setup.ts` solo crea la base si no existe cuando `E2E_PRESERVE_SCHEMA=true`. `test-env.ts` fuerza `DB_SYNC=false` en ese modo.

4. Repetir las migraciones para comprobar idempotencia:

```powershell
npm run db:migrate
npm run db:migrate
```

Resultado esperado: 0 aplicadas, todas omitidas, sin errores.

## sql_mode

Valor completo de Aiven, confirmado el 2026-12-11:

```text
REAL_AS_FLOAT,PIPES_AS_CONCAT,ANSI_QUOTES,IGNORE_SPACE,ONLY_FULL_GROUP_BY,ANSI,STRICT_ALL_TABLES,NO_ZERO_IN_DATE,NO_ZERO_DATE,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION
```

Se pasa al contenedor con `MYSQL_SQL_MODE`:

```powershell
$env:MYSQL_SQL_MODE=(Get-Content database/test-sql-mode.txt | Select-Object -First 1)
docker compose -f database/docker-compose.test.yml up -d --force-recreate --wait
```

`docker-compose.test.yml` ya usa este valor por defecto. La variable `MYSQL_SQL_MODE` sigue permitiendo sobreescribirlo para pruebas puntuales.

## Collation y zona horaria

- `collation-server=utf8mb4_0900_ai_ci` replica el `collation_server` de Aiven.
- `utf8mb4_unicode_ci` sigue siendo la collation de la mayoría de tablas de `schema.sql`.
- `check-schema` muestra cualquier tabla/columna que no sea `utf8mb4_unicode_ci`.
- `TZ=UTC` + `--default-time-zone=+00:00` aproxima Render (UTC). Aiven tiene `time_zone=SYSTEM`; el valor efectivo puede variar. No se cambia el código de la aplicación en esta fase.

## CI propuesto

```yaml
services:
  mysql:
    image: mysql:8.4.13
    env:
      MYSQL_ROOT_PASSWORD: cbtomelloso_test_root
      MYSQL_DATABASE: cbtomelloso_test
    ports: ['3307:3306']
    options: >-
      --health-cmd="mysqladmin ping -h 127.0.0.1 -uroot -pcbtomelloso_test_root --silent"
      --health-interval=5s --health-timeout=5s --health-retries=30
```

Pasos: `npm ci` → Fase A → crear esquema/migraciones → Fase B → `check-schema`.

## Riesgos y notas

- Docker no está instalado en el entorno de desarrollo actual; la Fase A/B con MySQL 8.4 no se ha ejecutado aquí.
- La **Fase B sí se ejecutó en MariaDB 12.3.2** con el flujo real (`schema.sql` + runner + `E2E_PRESERVE_SCHEMA=true` + `DB_SYNC=false`): 17 tablas creadas, migraciones 001-004 aplicadas, `check-schema` con 8 PASS / 0 FAIL / 2 WARN / 1 INFO y 39/39 e2e. En MySQL 8.4 sigue pendiente.
- MySQL 8.4 es más estricto con fechas y `GROUP BY` que MariaDB 12.3.
- `global-setup` necesita privilegios para `CREATE DATABASE`; el usuario `root` del contenedor los tiene.
- El `synchronize` actual ya tiene problemas con `uq_player_dorsal_team` en MariaDB (`test-app.ts:56-63`); la Fase B evita `synchronize` y valida el esquema real.
- `schema.sql` usa `JSON` nativo; en MariaDB local se convierte en `longtext`. En MySQL 8.4 será `JSON` nativo. TypeORM normaliza la hidratación, pero el SQL crudo futuro debe probarse en ambos.
- No se aplica nada de este plan automáticamente en producción.

# Informe de fases — Auditoría y hardening CB Tomelloso

- **Fecha:** 2026-12-11
- **Rama:** `chore/audit-hardening`
- **Alcance:** Fases 0, 1, 1A, 1B, 2 y 2B.
- **Estado:** completadas en local. **Sin push, sin deploy y sin tocar Aiven.**
- **Fase 3:** no iniciada. Requiere confirmación expresa del responsable.

---

## 1. Resumen ejecutivo

La auditoría ha dejado el repositorio en un estado verificable y reproducible:

- **Fase 0:** limpieza, secretos y hardening inicial (56 archivos, 6 commits).
- **Fase 1 / 1A / 1B:** revisión de versiones y actualizaciones compatibles. Sin saltos mayores no verificados. `@nestjs/core` se quedó en `11.1.24` porque `11.2.12` exige `@nestjs/common` 11.2.x.
- **Fase 2:** auditoría read-only de la base de datos. MariaDB 12.3.2 local, 15 diferencias de motor documentadas y deriva de logs de esquema (84 en test, 99 en real).
- **Fase 2B:** migraciones idempotentes y compatibles con MySQL 8.4, runner con guardas, `check-schema`, auditoría de SQL crudo, migración opcional 005 y plan de pruebas MySQL 8.4.

Verificación final:

| Comprobación | Resultado |
|---|---|
| Backend unitarios | 5 suites, **15 tests**, exit 0 |
| Backend build | exit 0 |
| Backend e2e (synchronize) | 5 suites, **39 tests**, exit 0 |
| Backend e2e Fase B (sin synchronize) | 5 suites, **39 tests**, exit 0 |
| Frontend tests | 14 archivos, **63 tests**, exit 0 |
| Frontend build | exit 0 (aviso de presupuesto: `main` 599.75 kB / 500 kB) |
| `check-schema` local | 8 PASS, 0 FAIL, 1 WARN, 1 INFO |

> **Bloqueos reales:** no hay Docker en este equipo, por lo que MySQL 8.4 no se ha ejecutado; Aiven no es accesible desde aquí, por lo que su estado sigue **PENDIENTE EN AIVEN**.

---

## 2. Entorno y método

- **Node:** 22.23.4 LTS (Windows).
- **Base local:** MariaDB 12.3.2, bases `cbtomelloso` y `cbtomelloso_test`.
- **Producción:** MySQL 8.4.13 en Aiven, según datos aportados por el responsable.
- **Docker:** no instalado (`docker` no se reconoce).
- **Reglas respetadas:** sin `git reset --hard`, sin `git clean`, sin migraciones destructivas, sin pagos reales, sin modificar datos reales, sin credenciales reales en el repositorio.
- **Método:** cada cambio se validó contra una base desechable; después se repitió la ruta completa `schema.sql` + migraciones + e2e sin `synchronize`.

---

## 3. Fases anteriores (resumen)

### Fase 0 — Repositorio y secretos
- Rama `chore/audit-hardening` creada.
- 56 archivos en 6 commits: `c803c74`, `f0652da`, `5efd986`, `3e43d05`, `08b3cad`, `3dfb767`.
- Sin secretos nuevos; tests y builds en verde.

### Fase 1 — Versiones
- 18 comprobaciones con `npm view` / `npm ls`.
- Node 22.23.4 LTS confirmado.
- 8 paquetes en última versión; 10 con parche/menor disponible.

### Fase 1A — Mailer, Stripe y nodemailer
- El override está en `glob`, no en `nodemailer`.
- El peer del mailer (`nodemailer >=8.0.5`) es compatible con 10.6.x.
- El código usa `MailerService.sendMail` + `HandlebarsAdapter`; no hay llamadas directas a nodemailer.
- Stripe mantiene `apiVersion: '2025-02-24.acacia' as any` en `payments.service.ts:15`.

### Fase 1B — Actualizaciones aplicadas
- Front: `@angular/build`, `@angular/cli`, `@angular/ssr` 22.3.1; `@types/node` 22.20.7.
- Back: `@nestjs/typeorm` 11.0.3, `nodemailer` 10.6.6, `mysql2` 3.26.4, `stripe` 22.6.2, `@types/node` 22.20.7.
- `@nestjs/core` 11.2.12 **revertido** a 11.1.24: importa `@nestjs/common/decorators/http/sse-signal.decorator`, ausente en common 11.1.24.
- `engines`: `^22.13.0 || >=24.11.0`.
- Commit `a1cf42c`. Front 63 tests; back 15 unitarios + 39 e2e; builds exit 0.

### Fase 2 — Auditoría read-only de BD
- MariaDB 12.3.2 local frente a MySQL 8.4.13 de producción.
- 15 diferencias de motor documentadas.
- Deriva de logs de esquema: 84 entradas en test, 99 en real.
- Plan Docker propuesto.
- Sin cambios en Aiven.

---

## 4. Fase 2B — Cambios realizados

### 4.1 Commits de la fase

| Commit | Tema |
|---|---|
| `863b7b7` | `fix(db)`: migraciones 002-004 idempotentes y `schema.sql` |
| `98d112b` | `feat(db)`: migración opcional 005 de collation para `media` |
| `3bf8f55` | `feat(db)`: runner de migraciones y `check-schema` con guardas |
| `2aae16a` | `test(db)`: fase de esquema MySQL 8.4 sin `synchronize` |

### 4.2 Punto 1 — 003 idempotente y runner sin baseline de 003

`database/migrations/003_add_soft_delete_and_media.sql` ya no usa `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`, sintaxis que **MySQL 8.4 no admite**. Ahora:

- Consulta `information_schema.COLUMNS` y ejecuta el `ALTER TABLE ... ADD COLUMN` solo si la columna falta.
- Completa únicamente lo que falta en Aiven: `matches.is_active`, `contact_messages.is_active`, `orders.tracking_number` (si faltara), `uq_orders_stripe_session` y `media`.
- No elimina `idx_orders_stripe_session`.
- Es idempotente: ejecutarla dos veces no modifica nada.

`database/migrate.js`:

- Comandos `--status`, `--dry-run`, `--apply`, `--baseline=... --confirm-baseline`.
- Crea `schema_migrations` con `version`, `name`, `checksum`, `applied_at`, `applied_by`, `execution_ms`.
- Preflight antes de cada migración y verificación posterior. Si falla, **no marca** la migración como aplicada.
- **003 no se puede baselinear** (`NON_BASELINEABLE`): está parcialmente aplicada y debe completarse con el runner.
- **001 es solo local**: se omite en remoto y no se puede baselinear allí.
- **005 es opcional**: solo se incluye con `--include-optional`.
- Guardas: `--allow-remote` para conectarse a Aiven; `ALLOW_AIVEN=true` para `--apply`/`--baseline` en remoto.

### 4.3 Punto 2 — Índice único de Stripe con guarda de duplicados

- Se añade `uq_orders_stripe_session` sobre `orders.stripe_session_id` solo si no existe.
- Antes de aplicarlo, el runner ejecuta la consulta de localización:

```sql
SELECT stripe_session_id, COUNT(*) AS total
FROM orders
WHERE stripe_session_id IS NOT NULL
GROUP BY stripe_session_id
HAVING COUNT(*) > 1
ORDER BY total DESC, stripe_session_id;
```

- Si hay duplicados, el runner **aborta con exit 1**, muestra las filas y no marca 003. Mensaje: `preflight fallido. No se ha marcado la migracion como aplicada.`
- Si se ejecuta el SQL a mano, la consulta se muestra y el `ALTER ... ADD UNIQUE` falla sin crear el índice; las columnas y `media` pueden haberse creado, pero la migración sigue siendo idempotente.
- **No se elimina** `idx_orders_stripe_session`. Su retirada se propone como paso opcional y separado:

```sql
ALTER TABLE `orders` DROP INDEX `idx_orders_stripe_session`;
```

- El índice único permite varios `NULL`, que es lo correcto para pedidos sin sesión de Stripe.

### 4.4 Punto 3 — 002 y 004 idempotentes

- 002 añade `Junior U19` al ENUM `teams.category` solo si falta.
- 004 añade `infantil` y `protector` al ENUM `members.member_type` solo si faltan.
- Ambos conservan los valores existentes, su orden, el `DEFAULT` y la nulabilidad.
- No usan comillas dobles ni `||`.
- Se corrigió un caso límite de MariaDB: `information_schema.COLUMNS.COLUMN_DEFAULT` devuelve la **cadena** `'NULL'` en columnas anulables sin default, mientras MySQL 8.4 devuelve SQL NULL. Ambas se tratan como “sin default” para no generar `DEFAULT 'NULL'` inválido.

### 4.5 Punto 4 — Dependencias de columnas y valores nuevos

Si se despliega el código **antes** de migrar, esto es lo que falla:

| Dependencia | Archivo:línea | Fallo en producción |
|---|---|---|
| `matches.is_active` | `backend/src/matches/entities/match.entity.ts:53-54`; `backend/src/matches/matches.service.ts:20,32,41,59,76` | TypeORM incluye `is_active` en los `SELECT`/`WHERE` de `Match`. Fallan `/matches` (listado, próximos, resultados, detalle y borrado) con `ER_BAD_FIELD_ERROR: Unknown column 'Match.is_active'`. |
| `contact_messages.is_active` | `backend/src/contact/entities/contact-message.entity.ts:28-29`; `backend/src/contact/contact.service.ts:19,28,57`; `backend/src/admin/admin.controller.ts:64` | Fallan el listado admin de `/contact`, el detalle, el borrado y las stats del dashboard. El `POST` público también falla porque TypeORM inserta `is_active` con `DEFAULT`, y la columna no existe. |
| `orders.tracking_number` | `backend/src/shop/orders/entities/order.entity.ts:62-63`; `backend/src/shop/orders/orders.service.ts:273-371`; `backend/src/shop/orders/orders.controller.ts:81`; `backend/src/mail/mail.service.ts:84,93` | En Aiven **ya existe**. Si faltara, fallarían los `SELECT`/`INSERT` de `Order` (listado, webhook de Stripe, cambios de estado y email de envío). |
| `members.member_type` = `infantil`, `protector` | `backend/src/members/entities/member.entity.ts:4,23-24`; `backend/src/members/dto/create-member.dto.ts:27,29-30`; `backend/src/members/members.service.ts:43,56`; `src/app/features/admin/members/admin-members.component.ts:48-53` | Leer socios existentes funciona. Crear o editar con `infantil`/`protector` falla por ENUM truncado (error 1265/`WARN_DATA_TRUNCATED` en modo estricto). El formulario admin permite elegirlos y el `PATCH` devuelve error. El formulario público solo ofrece valores ya existentes. |
| `teams.category` = `Junior U19` | `backend/src/teams/entities/team.entity.ts:6,16`; `backend/src/teams/dto/create-team.dto.ts:11-12`; `backend/src/teams/teams.service.ts` (create/update); `src/app/features/admin/teams/admin-teams-form.component.ts:18-21`; `src/app/core/services/players.service.ts:11,19` | Leer equipos funciona. Crear o editar con `Junior U19` falla por ENUM truncado. El seed que crea un equipo `Junior U19` (`database-seed.service.ts:139-140`) fallaría si se ejecutara antes, pero en producción los seeds están bloqueados. |
| Unicidad de `stripe_session_id` | `backend/src/shop/orders/entities/order.entity.ts:50`; `backend/src/shop/payments/payments.service.ts`; `backend/src/shop/orders/orders.service.ts` | Sin el índice único, la unicidad no está garantizada a nivel de base de datos. No rompe lecturas, pero dos pedidos podrían compartir sesión ante una carrera. Es el riesgo que corrige 003. |

> El resto de tablas con `is_active` (`users`, `players`, `teams`, `members`, `sponsors`, `products`, `product_categories`) **sí** tienen la columna en producción según los datos aportados. Solo faltan `matches` y `contact_messages`.

### 4.6 Punto 5 — Orden obligatorio en `MIGRATIONS.md`

Documentado y sin invertir:

1. **Backup de Aiven** (consola o `mysqldump` con SSL). Verificar que se puede restaurar.
2. **Dry-run** del runner (`node database/migrate.js --dry-run --allow-remote`).
3. **Aplicar migraciones** en orden numérico.
4. **`check-schema`** sin `FAIL` y con exit 0.
5. **Solo entonces desplegar** (push a `main` → Render).

> **ADVERTENCIA:** desplegar antes de migrar rompe `/matches` y `/contact`. `matches.is_active` y `contact_messages.is_active` no existen en Aiven. También fallan la creación/edición de socios con `infantil`/`protector` y de equipos con `Junior U19` mientras no se apliquen 004 y 002.

### 4.7 Punto 6 — Auditoría de SQL crudo

Revisados `database/migrations/*.sql`, `database/schema.sql`, `backend/src/**/*.ts` (`query()`, `createQueryBuilder`, seeds y SQL de arranque):

- **`||`:** no hay ningún `||` en SQL ejecutable. Las coincidencias son el operador lógico de JavaScript o comentarios. `PIPES_AS_CONCAT` no afecta.
- **Comillas dobles:** no hay literales SQL con comillas dobles en código ejecutable.
  - `database/migrations/001_create_admin_user.sql:12`: comillas dobles dentro de un comentario de shell.
  - `database/archive/schema_postgres.sql`: archivo PostgreSQL archivado; no se ejecuta contra MySQL.
  - `database/backups/dump_completo_2026-06-09_OBSOLETO.sql`: dump obsoleto con **identificadores** entre comillas dobles. No se ejecuta. Si se restaurara, necesita `ANSI_QUOTES` activo (o convertir a backticks); no es un literal de cadena.
  - `backend/src/shop/products/products.service.ts:41-44`: las comillas dobles son de JavaScript para construir el valor del parámetro `sTag`; los literales SQL (`'!'`, `'$'`) usan comillas simples y `sTag` va vinculado.
- **Hallazgo residual:** `backend/src/media/media.service.ts:20-28` crea `media` con `DEFAULT CHARSET=utf8mb4` pero **sin `COLLATE`**. Si esa ruta se ejecutara antes que 003 en un servidor con `collation_server=utf8mb4_0900_ai_ci`, la tabla heredaría 0900. Por eso existe la 005 opcional. En producción `media` ya existe.

### 4.8 Punto 7 — Collations y migración 005

`check-schema` consulta tablas y columnas cuya collation no sea `utf8mb4_unicode_ci`:

```sql
SELECT TABLE_NAME, TABLE_COLLATION
FROM information_schema.TABLES
WHERE TABLE_SCHEMA = DATABASE()
  AND TABLE_TYPE = 'BASE TABLE'
  AND TABLE_COLLATION IS NOT NULL
  AND TABLE_COLLATION <> 'utf8mb4_unicode_ci';

SELECT TABLE_NAME, COLUMN_NAME, COLLATION_NAME
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE()
  AND COLLATION_NAME IS NOT NULL
  AND COLLATION_NAME <> 'utf8mb4_unicode_ci';
```

- En MySQL 8.4 las columnas `JSON` no tienen collation; en MariaDB aparecen como `longtext utf8mb4_bin` y generan un `WARN` esperado.
- `005_convert_media_collation.sql` convierte `media` a `utf8mb4_unicode_ci` solo si procede. **No se aplica por defecto**; requiere `--include-optional`.
- `005_convert_media_collation.down.sql` revierte a `utf8mb4_0900_ai_ci`. **No es válido en MariaDB**, porque esa collation no existe allí.
- Si `media` ya está en `utf8mb4_unicode_ci`, la 005 no hace nada.

### 4.9 Punto 8 — Plan de pruebas MySQL 8.4

`database/MYSQL_TEST_PLAN.md` + `database/docker-compose.test.yml` + `database/test-sql-mode.txt`:

- Imagen: **`mysql:8.4.13`**.
- Etiqueta verificada en Docker Hub: `200`, `last_updated: 2026-12-08`, digest `sha256:32e5836cf9530d670b55a27114f647c7d6bca27efacb87b47f83b41e7362c378` (mismo digest que `8.4`).
- `sql_mode` aproximado hasta tener el completo de Aiven: `REAL_AS_FLOAT,PIPES_AS_CONCAT,ANSI_QUOTES,ONLY_FULL_GROUP_BY,STRICT_TRANS_TABLES,NO_ZERO_IN_DATE,NO_ZERO_DATE,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION`.
- `collation-server=utf8mb4_0900_ai_ci`, `TZ=UTC`, datos efímeros en `tmpfs`, puerto 3307.
- **Fase A:** e2e con `DB_SYNC=true` (fidelidad de aplicación).
- **Fase B:** `schema.sql` + migraciones + `E2E_PRESERVE_SCHEMA=true` + `DB_SYNC=false` (fidelidad de esquema).
- La Fase B se ejecutó en **MariaDB 12.3.2**: 17 tablas, migraciones 001-004, `check-schema` 8 PASS/0 FAIL, 39/39 e2e. En MySQL 8.4 sigue pendiente por falta de Docker.

---

## 5. Verificación literal

### 5.1 Sintaxis y estado

```text
MIGRATE_CHECK_EXIT=0
CHECK_SCHEMA_CHECK_EXIT=0
STATUS_EXIT=0
DRYRUN_EXIT=0
DRYRUN_OPTIONAL_EXIT=0
```

### 5.2 Guarda de duplicados (base desechable)

```text
DRYRUN_CLEAN_EXIT=0
SEED_EXIT=0
DRYRUN_DUP_EXIT=1
  ERROR: Hay 1 stripe_session_id duplicados. Abortado: no se puede crear uq_orders_stripe_session.
  Consulta: SELECT stripe_session_id, COUNT(*) AS total FROM orders ... HAVING COUNT(*) > 1 ...
    stripe_session_id=cs_dup_1 total=2
APPLY_DUP_EXIT=1
  ABORTADO: preflight fallido. No se ha marcado la migracion como aplicada.
STATUS_DUP_EXIT=0
  APLICADA   001 ...
  APLICADA   002 ...
  PENDIENTE  003 ...
  PENDIENTE  004 ...
```

Tras limpiar el duplicado:

```text
CLEAR_EXIT=0
APPLY_OK_EXIT=0
  OK  003  003_add_soft_delete_and_media.sql (47 ms) - 003 verificado: columnas, indice unico y media presentes.
  OK  004  004_add_member_types.sql (10 ms) - members.member_type contiene infantil y protector.
  Resumen: 2 aplicada(s), 3 omitida(s).
APPLY_SECOND_EXIT=0
  Resumen: 0 aplicada(s), 5 omitida(s).
CHECK_SCRATCH_EXIT=0
  Resumen: 9 PASS, 0 FAIL, 1 WARN, 1 INFO
DROP_EXIT=0
```

### 5.3 Baseline de 003

```text
ABORTADO: 003 no se puede baselinear. 003 esta parcialmente aplicada y debe completarse con el runner.
BASELINE_003_EXIT=2
```

### 5.4 Casos límite de ENUM (MariaDB)

```text
CASE_NULLABLE_NO_DEFAULT: {"COLUMN_TYPE":"enum('adulto','juvenil','familia','honorario','infantil','protector')","COLUMN_DEFAULT":"NULL","IS_NULLABLE":"YES"}
CASE_NOT_NULL_DEFAULT_ADULTO: {"COLUMN_TYPE":"enum('adulto','juvenil','familia','honorario','infantil','protector')","COLUMN_DEFAULT":"'adulto'","IS_NULLABLE":"NO"}
ENUM_TEST_EXIT=0

CASE_NULLABLE_NO_DEFAULT: {"COLUMN_TYPE":"enum('Senior Autonómica','Júnior','Junior U19')","COLUMN_DEFAULT":"NULL","IS_NULLABLE":"YES"}
CASE_NOT_NULL_NO_DEFAULT: {"COLUMN_TYPE":"enum('Senior Autonómica','Júnior','Junior U19')","COLUMN_DEFAULT":null,"IS_NULLABLE":"NO"}
CASE_NOT_NULL_DEFAULT_SENIOR: {"COLUMN_TYPE":"enum('Senior Autonómica','Júnior','Junior U19')","COLUMN_DEFAULT":"'Senior Autonómica'","IS_NULLABLE":"NO"}
TEAM_ENUM_TEST_EXIT=0
```

### 5.5 Ruta completa Fase B (schema.sql + migraciones + e2e)

```text
SCHEMA_IMPORT_OK db=cbtomelloso_phase2b_test tables=17
IMPORT_EXIT=0
MIGRATE_EXIT=0
  Resumen: 4 aplicada(s), 1 omitida(s).
CHECK_EXIT=0
  Resumen: 8 PASS, 0 FAIL, 2 WARN, 1 INFO
E2E_PRESERVE_EXIT=0
  Test Suites: 5 passed, 5 total
  Tests:       39 passed, 39 total
```

### 5.6 Tests y builds finales

```text
BACK_TEST_EXIT=0
  Test Suites: 5 passed, 5 total
  Tests:       15 passed, 15 total
BACK_BUILD_EXIT=0

FRONT_TEST_EXIT=0
  Test Files: 14 passed (14)
  Tests:      63 passed (63)
FRONT_BUILD_EXIT=0
  WARNING: main exceeded maximum budget. Budget 500.00 kB was not met by 99.75 kB
  with a total of 599.75 kB.
```

### 5.7 Comprobación en la base local real

```text
[PASS] matches.is_active
[PASS] contact_messages.is_active
[PASS] orders.tracking_number
[PASS] orders.uq_orders_stripe_session
[PASS] media
[PASS] teams.category: contiene Junior U19
[PASS] members.member_type: contiene infantil y protector
[PASS] orders.stripe_session_id duplicados: ninguno.
[WARN] collations: columnas JSON en MariaDB (news.media, products.images/sizes/colors/tags)
[INFO] schema_migrations: no existe
Resumen: 8 PASS, 0 FAIL, 1 WARN, 1 INFO
```

---

## 6. Clasificación por punto

| Punto | Clasificación | Evidencia / nota |
|---|---|---|
| 003 idempotente y runner sin baseline de 003 | **VERIFICADO EN MARIADB** · PENDIENTE EN MYSQL 8.4 · PENDIENTE EN AIVEN | Aplicada dos veces sin cambios; 003 nunca se baselinea. Falta ejecutarla en MySQL 8.4 y Aiven. |
| Índice único Stripe + guarda de duplicados | **VERIFICADO EN MARIADB** · PENDIENTE EN MYSQL 8.4 · PENDIENTE EN AIVEN | Dry-run/apply abortan con exit 1 y 003 queda pendiente; tras limpiar, se crea y verifica. |
| 002 y 004 idempotentes | **VERIFICADO EN MARIADB** · PENDIENTE EN MYSQL 8.4 · PENDIENTE EN AIVEN | Añaden solo lo que falta y conservan default/nulabilidad, incluido el caso `'NULL'` de MariaDB. 002 sigue sin confirmar en Aiven; 004 está pendiente. |
| Mapa de dependencias (`is_active`, `tracking_number`, ENUM) | **VERIFICADO** | Análisis estático con archivo:línea y fallo esperado. |
| Orden obligatorio en `MIGRATIONS.md` | **VERIFICADO** | Backup → dry-run → migraciones → check-schema → deploy, con aviso de `/matches` y `/contact`. |
| Auditoría de SQL crudo | **VERIFICADO** | Sin `||` en SQL ejecutable y sin literales SQL con comillas dobles. Hallazgos solo en archivos no ejecutados y en el `COLLATE` ausente de `media.service.ts`. |
| Collations + 005 | **VERIFICADO EN MARIADB** · PENDIENTE EN MYSQL 8.4 · PENDIENTE EN AIVEN | `check-schema` detecta desviaciones; 005 es idempotente y no se aplica por defecto. El `down` no es válido en MariaDB. Falta saber la collation real de `media` en Aiven. |
| Plan MySQL 8.4 | **VERIFICADO** (imagen/digest/plan) · **VERIFICADO EN MARIADB** (Fase B) · PENDIENTE EN MYSQL 8.4 | `mysql:8.4.13` existe y comparte digest con `8.4`. No se pudo ejecutar por falta de Docker. |
| Tests y builds | **VERIFICADO** | 15 unitarios back, 39 e2e back, 63 front, builds exit 0. |

---

## 7. Pendiente en Aiven (solo lectura)

No se ha conectado nada a Aiven. Para cerrar la fase, el responsable debe ejecutar primero un **backup** y después estas comprobaciones de solo lectura:

```sql
SELECT VERSION();
SELECT @@sql_mode, @@time_zone, @@collation_server;

SELECT TABLE_NAME, TABLE_COLLATION
FROM information_schema.TABLES
WHERE TABLE_SCHEMA = DATABASE()
  AND TABLE_NAME IN ('media','matches','contact_messages','orders','teams','members');

SELECT TABLE_NAME, COLUMN_NAME, COLUMN_TYPE, COLUMN_DEFAULT, IS_NULLABLE
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE()
  AND (
    (TABLE_NAME = 'matches' AND COLUMN_NAME = 'is_active') OR
    (TABLE_NAME = 'contact_messages' AND COLUMN_NAME = 'is_active') OR
    (TABLE_NAME = 'orders' AND COLUMN_NAME IN ('tracking_number','stripe_session_id')) OR
    (TABLE_NAME = 'teams' AND COLUMN_NAME = 'category') OR
    (TABLE_NAME = 'members' AND COLUMN_NAME = 'member_type')
  );

SELECT INDEX_NAME, NON_UNIQUE, SEQ_IN_INDEX, COLUMN_NAME
FROM information_schema.STATISTICS
WHERE TABLE_SCHEMA = DATABASE()
  AND TABLE_NAME = 'orders'
ORDER BY INDEX_NAME, SEQ_IN_INDEX;

SELECT stripe_session_id, COUNT(*) AS total
FROM orders
WHERE stripe_session_id IS NOT NULL
GROUP BY stripe_session_id
HAVING COUNT(*) > 1
ORDER BY total DESC, stripe_session_id;
```

El runner y `check-schema` automatizan casi todo:

```powershell
# Solo lectura; exige --allow-remote porque detecta Aiven/SSL
node database/migrate.js --status --allow-remote
node database/migrate.js --dry-run --allow-remote
node database/check-schema.js --allow-remote
node database/check-schema.js --duplicates --allow-remote
```

Para aplicar (solo después del backup y del dry-run, y con confirmación explícita):

```powershell
$env:ALLOW_AIVEN='true'
node database/migrate.js --apply --allow-remote
node database/check-schema.js --allow-remote
```

---

## 8. Riesgos y notas

- **MySQL 8.4 no ejecutado:** las migraciones usan `information_schema`, `PREPARE`/`EXECUTE` con `ALTER TABLE` y `CREATE TABLE IF NOT EXISTS`. Todo funciona en MariaDB; falta la ejecución real en MySQL 8.4.13. El plan y el compose están listos.
- **`sql_mode` completo desconocido:** se usa una aproximación. Cuando se conozca el valor real de Aiven, sustituir `database/test-sql-mode.txt` y recrear el contenedor.
- **Collation de `media`:** con `collation_server=utf8mb4_0900_ai_ci`, es probable que `media` esté en 0900 si se creó sin `COLLATE`. `check-schema` lo dirá. Si aparece, evaluar 005 (no aplicar a ciegas).
- **Ventana del índice único:** el `ALTER TABLE ... ADD UNIQUE` bloquea la tabla. Ejecutar con la tienda en mantenimiento o poco tráfico. Si aparece un duplicado entre el preflight y el `ALTER`, el runner no marca 003; hay que resolverlo y repetir.
- **`idx_orders_stripe_session`:** redundante una vez creado el único. **No se elimina automáticamente.** Retirada opcional y separada, tras confirmar `SHOW INDEX FROM orders`.
- **Dump obsoleto:** `database/backups/dump_completo_2026-06-09_OBSOLETO.sql` usa identificadores con comillas dobles. No se ejecuta. Si se restaurara, hacerlo con `ANSI_QUOTES` o convertir a backticks.
- **`media.service.ts` (corregido):** su `CREATE TABLE IF NOT EXISTS media` ya fija `COLLATE=utf8mb4_unicode_ci`, igual que `schema.sql` y la migración 003. En un entorno nuevo no hereda `utf8mb4_0900_ai_ci`.
- **Credenciales de Aiven:** `backend/.env.aiven` está ignorado por Git y solo se carga con `--allow-remote`. Si falta y no hay variables `DB_*` remotas exportadas, el runner aborta con código 2. Host y contraseña se enmascaran en todas las salidas y errores.
- **SSL con CA propia:** si el handshake falla con `self-signed certificate in certificate chain`, `DB_SSL_CA` permite indicar la ruta al `ca.pem` de Aiven. La ruta relativa se resuelve desde `backend/`: `DB_SSL_CA=certs/aiven-ca.pem` (no `backend/certs/...`). Solo la usan el runner y `check-schema`; la aplicación mantiene `ssl: {}`. Ruta inexistente → código 2.
- **Permisos MySQL del runner:** `SELECT` (`information_schema` y duplicados), `ALTER` (columnas y ENUM), `CREATE` (`schema_migrations` y `media`), `INDEX` (`uq_orders_stripe_session`) e `INSERT` (registro de migraciones). `check-schema` solo necesita `SELECT`.
- **WARN/INFO de `check-schema`:** `WARN` no bloquea (código 0) y `INFO` nunca bloquea. El `WARN` de collations en MariaDB corresponde a columnas `JSON` que allí son `longtext utf8mb4_bin`; en MySQL 8.4 `JSON` no tiene collation. Si el aviso nombra la tabla `media`, hay que decidir si aplicar la 005. El `INFO schema_migrations: no existe` solo indica que el runner todavía no ha aplicado nada.
- **Credencial local en `schema.sql`:** el bloque `CREATE USER` contiene una password de ejemplo local, preexistente. No es una credencial de producción y no se ha tocado. Para tests se elimina del SQL generado.
- **Frontend:** persiste el aviso de presupuesto del bundle `main` (599.75 kB frente a 500 kB). No rompe el build (exit 0); es deuda de rendimiento, no de esta fase.
- **`@nestjs/core`:** `11.2.12` sigue bloqueado por `@nestjs/common` 11.1.24. Requiere decisión del usuario para subir `common` a 11.2.x.

---

## 9. Próximos pasos

1. El responsable revisa este informe y confirma el plan.
2. **Backup de Aiven** y verificación de restauración.
3. `--dry-run` contra Aiven; revisar duplicados, ENUM y columnas.
4. Aplicar 002, 003 y 004 con el runner (005 solo si `media` lo necesita).
5. `check-schema` sin `FAIL`.
6. Desplegar el backend/frontend.
7. Opcional: retirar `idx_orders_stripe_session` y aplicar 005, cada uno por separado.
8. Instalar Docker y ejecutar la Fase A/B con `mysql:8.4.13` para cerrar **PENDIENTE EN MYSQL 8.4**.
9. No iniciar la Fase 3 sin confirmación expresa.

---

## 10. Estado git

- Rama: `chore/audit-hardening`.
- Commits de la Fase 2B: `863b7b7`, `98d112b`, `3bf8f55`, `2aae16a`.
- Preparación de Aiven: `2730433` (COLLATE de `media`), `52c9bda` (credenciales aisladas y enmascaradas), `b707a1e` (`DB_SSL_CA`).
- Cierre de Aiven y documentación: `96c8305`.
- Commits de la Fase 3: `51b5999`, `5be70d7`, `9881e06`, `de6e61e`, `ae8fca6` y el commit de este informe.
- Cierre de la Fase 3 y Fase 4: `40a5ce7` (galería), `24cc59f` (timeout SSR), `0ae0ddb` (`DB_TIMEZONE`) y el commit de este informe.
- Sin push y sin deploy.
- `git status` limpio tras el commit de este informe.

---

## 11. Ejecución en Aiven (2026-12-11)

### 11.1 Paso 1 — solo lectura (completado)

- `backend/.env.aiven` existe con `DB_HOST`, `DB_PORT`, `DB_USERNAME`, `DB_PASSWORD`, `DB_NAME`, `DB_SSL=REQUIRED` y `DB_SSL_CA` (no se ha impreso su contenido).
- `backend/.env.aiven` y `backend/certs/` están ignorados por Git; no hay credenciales ni certificados versionados ni en el historial.
- La ruta absoluta de `DB_SSL_CA` y la relativa `certs/aiven-ca.pem` (resuelta desde `backend/`) apuntan al mismo certificado (mismo SHA-256). El ejemplo correcto es `DB_SSL_CA=certs/aiven-ca.pem`, no `backend/certs/aiven-ca.pem`.
- No se ha ejecutado ninguna migración ni escritura. No se ha tocado la 005 ni `idx_orders_stripe_session`.

Resultado de `check-schema --allow-remote` (exit 1 por los `FAIL` esperados):

```text
[FAIL] matches.is_active: FALTA
[FAIL] contact_messages.is_active: FALTA
[PASS] orders.tracking_number: existe (varchar(100))
[FAIL] orders.uq_orders_stripe_session: FALTA el indice unico
[INFO] orders.idx_orders_stripe_session: existe el indice no unico
[PASS] media: existe (collation utf8mb4_0900_ai_ci)
[PASS] teams.category: contiene Junior U19
[FAIL] members.member_type: faltan infantil, protector
[PASS] orders.stripe_session_id duplicados: ninguno
[WARN] collations: media y media.filename/mimeType en utf8mb4_0900_ai_ci; news.media en utf8mb4_bin (JSON de MariaDB)
[INFO] schema_migrations: no existe
Resumen: 4 PASS, 4 FAIL, 1 WARN, 2 INFO
```

- **002 no modifica nada:** `teams.category` ya contiene `Junior U19`; el dry-run la ejecutará como no-op y la registrará.
- **003 pendiente en ese momento:** añadirá `matches.is_active`, `contact_messages.is_active` y `uq_orders_stripe_session`; `tracking_number` ya existe; no elimina el índice no único.
- **004 pendiente en ese momento:** añadirá `infantil` y `protector` a `members.member_type`.
- **005 pendiente de decisión:** `media` está en `utf8mb4_0900_ai_ci`, no en `utf8mb4_unicode_ci`. No se aplica.
- **Duplicados de Stripe:** consulta ejecutada, resultado `[]`.
- **Servidor:** MySQL `8.4.13`, `time_zone=SYSTEM`, `collation_server=utf8mb4_0900_ai_ci`.
- **`sql_mode` completo:** `REAL_AS_FLOAT,PIPES_AS_CONCAT,ANSI_QUOTES,IGNORE_SPACE,ONLY_FULL_GROUP_BY,ANSI,STRICT_ALL_TABLES,NO_ZERO_IN_DATE,NO_ZERO_DATE,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION`.

### 11.2 Conexión del backend en producción (análisis, sin cambios)

`backend/src/database/database.module.ts:22` usa `ssl: DB_SSL === 'REQUIRED' ? {} : false`. Con `{}`:

- mysql2 guarda el objeto SSL y, si `rejectUnauthorized` no es exactamente `false`, lo fuerza a `true` (`backend/node_modules/mysql2/lib/connection_config.js:162-165,194-195`).
- El contexto TLS se crea con `Tls.createSecureContext({})` (`lib/tls_secure_context.js:20-25,50`) y la conexión con `rejectUnauthorized`/`requestCert` verdaderos (`lib/base/connection.js:415-447`).
- Sin `ca`, Node usa **solo su almacén de raíces públicas**. La cadena de Aiven está firmada por la CA propia de Aiven (de ahí `self-signed certificate in certificate chain`), así que `ssl: {}` **valida el certificado, pero no puede validar esa CA**. En este equipo falla con el mismo error.
- Si Render no define `NODE_EXTRA_CA_CERTS` ni otra CA, producción fallaría igual al conectar. No se puede verificar el entorno de Render desde aquí; conviene revisar sus logs por `HANDSHAKE_SSL_ERROR`.
- `ssl: {}` **no** equivale a “sin verificación”: es más estricto que `rejectUnauthorized: false`. La corrección no es desactivar la validación.

**Decisión (2026-12-11): no se modifica `database.module.ts`.** El responsable confirmó que la conexión SSL de producción funciona (`/api/v1/teams` devuelve datos), por lo que el entorno de Render ya valida la cadena correctamente. Se descarta la propuesta de `DB_SSL_CA` en la aplicación. El soporte `DB_SSL_CA` se mantiene solo en el runner y `check-schema`.

### 11.3 Aplicación de 002, 003 y 004 (completado)

Backup previo verificado: `C:\Backups\cbtomelloso\cbtomelloso_aiven_20261211_140511.sql`, SHA-256 `d8e1b44c24f85eced36cd2341000fb8d67a893ec7307928f87742634548d34f3`, copiado a un segundo sitio por el responsable.

```text
APLICANDO  002  OK  327 ms  (no-op: Junior U19 ya existía)
APLICANDO  003  OK  739 ms  (is_active x2, uq_orders_stripe_session, media)
APLICANDO  004  OK  168 ms  (infantil, protector)
SKIP       001 (solo local)
SKIP       005 (opcional)
Resumen: 3 aplicada(s), 2 omitida(s). APPLY_EXIT=0
```

`check-schema` posterior (exit 0):

```text
[PASS] matches.is_active: existe (tinyint(1), default 1)
[PASS] contact_messages.is_active: existe (tinyint(1), default 1)
[PASS] orders.tracking_number: existe (varchar(100))
[PASS] orders.uq_orders_stripe_session: UNIQUE (stripe_session_id) con el nombre esperado
[PASS] media: existe
[PASS] teams.category: contiene Junior U19
[PASS] members.member_type: contiene infantil y protector
[PASS] orders.stripe_session_id duplicados: ninguno
[WARN] orders.idx_orders_stripe_session: redundante; retirada opcional no ejecutada
[WARN] collations: media en utf8mb4_0900_ai_ci; news.media utf8mb4_bin (JSON)
[INFO] schema_migrations: 002, 003 y 004 por runner
Resumen: 8 PASS, 0 FAIL, 2 WARN, 1 INFO
```

Segundo `--apply`: `0 aplicada(s), 5 omitida(s)`.

`schema_migrations`:

```text
APLICADA 002 (runner, 2026-12-11 13:12:05, checksum OK)
APLICADA 003 (runner, 2026-12-11 13:12:07, checksum OK)
APLICADA 004 (runner, 2026-12-11 13:12:08, checksum OK)
```

La 003 figura aplicada por el runner, no por baseline. Las 17 tablas del backup mantienen exactamente los mismos recuentos; la única tabla nueva es `schema_migrations` (3 filas de control).

```text
members.member_type = enum('adulto','juvenil','familia','honorario','infantil','protector')
uq_orders_stripe_session = UNIQUE, BTREE, seq 1, stripe_session_id, Non_unique=0
```

No se aplicó la 005 y no se tocó `idx_orders_stripe_session`. No hubo `INSERT`/`UPDATE`/`DELETE`/`DROP` sobre datos.

---

## 12. Fase 3 — Correcciones pequeñas y seguras (2026-12-11)

Alcance: CORS, autorización, `render.yaml`, cabeceras, webhook de Stripe, rate limiting, secretos JWT y smoke test. Sin push, sin deploy y sin iniciar la Fase 4. No se ha vuelto a conectar a Aiven y no se ha tocado `database.module.ts`. (Estado histórico de la Fase 3; el cierre y la Fase 4 están en las secciones 13 y 14.)

### 12.1 Commits de la fase

```text
51b5999 fix(config): CORS solo local en desarrollo y validacion JWT de produccion
5be70d7 test(authz): prueba 401/403/admin en todas las rutas administrativas
9881e06 test(security): cubre webhook en bruto, throttling de refresh y contacto
de6e61e chore(deploy): documenta variables de fase 2B y endurece cabeceras SSR
ae8fca6 feat(scripts): smoke test de solo lectura posterior al despliegue
```

El commit de este informe va después de los anteriores. No hay push ni deploy.

### 12.2 Punto 1 — CORS

`backend/src/config/cors.ts` centraliza la decisión y `main.ts` solo la consume:

- En desarrollo se añaden `http://localhost:4200` y `http://localhost:4000`, aunque `CORS_ORIGIN` ya esté definido.
- En producción se descartan todos los orígenes locales (`localhost`/`127.0.0.1`) y se permite siempre `https://cb-tomelloso.onrender.com`.
- Un origen no permitido no recibe `Access-Control-Allow-Origin`.

Verificación con el backend compilado y `Origin` real:

```text
DEV origin=http://localhost:4000 -> status=200 ACAO=http://localhost:4000
DEV origin=http://localhost:4200 -> status=200 ACAO=http://localhost:4200
DEV origin=https://cb-tomelloso.onrender.com -> status=200 ACAO=https://cb-tomelloso.onrender.com
DEV origin=https://evil.example.com -> status=200 ACAO=(ausente)

PROD origin=http://localhost:4000 -> status=200 ACAO=(ausente)
PROD origin=http://localhost:4200 -> status=200 ACAO=(ausente)
PROD origin=https://cb-tomelloso.onrender.com -> status=200 ACAO=https://cb-tomelloso.onrender.com
PROD origin=https://evil.example.com -> status=200 ACAO=(ausente)
```

La prueba de producción se hizo con `NODE_ENV=production` y `CORS_ORIGIN=http://localhost:4000,https://cb-tomelloso.onrender.com` para demostrar que el filtro no depende de una configuración correcta.

**Clasificación: VERIFICADO** (unitarias y ejecución real en modo producción local). El comportamiento del servicio ya desplegado en Render queda **PENDIENTE EN PRODUCCIÓN** hasta el próximo deploy.

### 12.3 Punto 2 — Autorización de endpoints administrativos

El inventario **no se mantiene a mano**: `backend/scripts/list-admin-endpoints.js` lee los metadatos de los controladores (`PATH_METADATA`, `METHOD_METADATA`, `ROLES_KEY`, `GUARDS_METADATA`). El test e2e usa el mismo criterio sobre la aplicación Nest ya arrancada (`backend/test/utils/admin-routes.ts`).

```text
Endpoints administrativos: 46
POST   /api/v1/activities                         admin,editor ActivitiesController.create
DELETE /api/v1/activities/:id                     admin        ActivitiesController.remove
PATCH  /api/v1/activities/:id                     admin,editor ActivitiesController.update
POST   /api/v1/admin/migrate-instagram-images     admin,editor AdminController.migrateInstagramImages
POST   /api/v1/admin/seed                         admin        AdminController.seedShop
GET    /api/v1/admin/stats                        admin,editor AdminController.getStats
GET    /api/v1/contact                            admin        ContactController.findAll
DELETE /api/v1/contact/:id                        admin        ContactController.remove
GET    /api/v1/contact/:id                        admin        ContactController.findOne
POST   /api/v1/gallery                            admin,editor GalleryController.create
DELETE /api/v1/gallery/:id                        admin        GalleryController.remove
PATCH  /api/v1/gallery/:id                        admin,editor GalleryController.update
POST   /api/v1/instagram/import-url               admin,editor InstagramController.importFromUrl
POST   /api/v1/matches                            admin,editor MatchesController.create
DELETE /api/v1/matches/:id                        admin        MatchesController.remove
PATCH  /api/v1/matches/:id                        admin,editor MatchesController.update
GET    /api/v1/members                            admin        MembersController.findAll
DELETE /api/v1/members/:id                        admin        MembersController.remove
GET    /api/v1/members/:id                        admin        MembersController.findOne
PATCH  /api/v1/members/:id                        admin        MembersController.update
POST   /api/v1/news                               admin,editor NewsController.create
DELETE /api/v1/news/:id                           admin        NewsController.remove
PATCH  /api/v1/news/:id                           admin,editor NewsController.update
POST   /api/v1/players                            admin,editor PlayersController.create
DELETE /api/v1/players/:id                        admin        PlayersController.remove
PATCH  /api/v1/players/:id                        admin,editor PlayersController.update
POST   /api/v1/shop/categories                    admin,editor ProductCategoriesController.create
DELETE /api/v1/shop/categories/:id                admin        ProductCategoriesController.remove
PATCH  /api/v1/shop/categories/:id                admin,editor ProductCategoriesController.update
GET    /api/v1/shop/orders                        admin,editor OrdersController.findAll
PATCH  /api/v1/shop/orders/:id/status             admin,editor OrdersController.updateStatus
GET    /api/v1/shop/orders/admin/:orderNumber     admin,editor OrdersController.findForAdmin
POST   /api/v1/shop/products                      admin,editor ProductsController.create
DELETE /api/v1/shop/products/:id                  admin        ProductsController.remove
PATCH  /api/v1/shop/products/:id                  admin,editor ProductsController.update
POST   /api/v1/sponsors                           admin        SponsorsController.create
DELETE /api/v1/sponsors/:id                       admin        SponsorsController.remove
PATCH  /api/v1/sponsors/:id                       admin        SponsorsController.update
POST   /api/v1/teams                              admin,editor TeamsController.create
DELETE /api/v1/teams/:id                          admin        TeamsController.remove
PATCH  /api/v1/teams/:id                          admin,editor TeamsController.update
GET    /api/v1/users                              admin        UsersController.findAll
POST   /api/v1/users                              admin        UsersController.create
DELETE /api/v1/users/:id                          admin        UsersController.remove
GET    /api/v1/users/:id                          admin        UsersController.findOne
PATCH  /api/v1/users/:id                          admin        UsersController.update
```

`backend/test/admin-authz.e2e-spec.ts` recorre esa lista completa y comprueba, para **cada** ruta:

- sin token → `401`;
- token de un usuario `socio` → `403`;
- token de un usuario `admin` → ninguna respuesta `401`/`403` ni `5xx`.

También verifica que todas declaran `admin` y los guards `JwtAuthGuard` + `RolesGuard`. El test falla si una ruta marcada como `admin` pierde alguno de esos guards, porque la lista se regenera desde los controladores en cada ejecución. Limitación conocida: una ruta nueva que **debería** ser administrativa pero no lleva `@Roles('admin')` no aparece en el inventario; la revisión de rutas de escritura sigue siendo necesaria al añadir endpoints.

Rutas de escritura **sin autenticación, por diseño** (no son un fallo de esta fase): `POST /members`, `POST /contact`, `POST /shop/orders`, escrituras del carrito (`POST/PATCH/DELETE /shop/cart/...`), `POST /news/:slug/view` y `POST /shop/payments/checkout`/`webhook`. `GET /media/proxy` es público y **no existe ninguna ruta administrativa de escritura en `media`**; `GET /instagram/status` también es público.

**Clasificación: VERIFICADO EN MARIADB** (46/46 rutas con 401, 403 y acceso admin correctos). El mismo test está preparado para MySQL 8.4, pero allí sigue **PENDIENTE EN MYSQL 8.4**.

### 12.4 Punto 3 — `render.yaml`

Auditoría automática del YAML:

```text
TOTAL_VARS=33
SECRETS=DB_PASSWORD,JWT_SECRET,JWT_REFRESH_SECRET,STRIPE_SECRET_KEY,STRIPE_WEBHOOK_SECRET,MAIL_USER,MAIL_PASS
SECRETS_CON_VALUE=[]
VARS_PROHIBIDAS=(ninguna)
```

- Los 7 secretos usan `sync: false` y **ninguno tiene `value`**.
- No hay variables de Aiven ni de certificados (`DB_SSL_CA`, `*_CERT`, `AIVEN`, `CA_CERT`).
- Se documentan dos variables no secretas de la Fase 2B: `DB_TIMEZONE="Z"` y `TZ=UTC`. **`DB_TIMEZONE` no la consumía el código en ese momento**; desde `0ae0ddb` es opcional y solo se pasa a TypeORM si está definida (sección 13.3). `TZ=UTC` fija el proceso Node en UTC, igual que Render.
- `DB_SYNC=false`, `DB_SSL=REQUIRED` y el resto de valores públicos permanecen sin cambios.

**Clasificación: VERIFICADO** (auditoría estática del archivo). La aplicación efectiva de las variables en Render queda **PENDIENTE EN PRODUCCIÓN**.

### 12.5 Punto 4 — Cabeceras de seguridad

Versiones reales instaladas:

- Backend: `helmet` **8.2.0** (`backend/package.json` declara `^8.2.0`).
- Frontend SSR: `helmet` **7.2.0** (dependencia de la raíz, `^7.1.0`).

Existe una discrepancia con la versión 7.2.0 esperada para el backend: el árbol instalado y bloqueado resuelve 8.2.0. No se ha cambiado la versión en esta fase; se documenta para que la decisión sea consciente.

Cabeceras observadas en el backend compilado (`GET /api/v1/health`, modo desarrollo):

```text
strict-transport-security=max-age=31536000; includeSubDomains
x-frame-options=SAMEORIGIN
referrer-policy=no-referrer
x-content-type-options=nosniff
content-security-policy=default-src 'self';base-uri 'self';font-src 'self' https: data:;form-action 'self';frame-ancestors 'self';img-src 'self' data: blob: https: http://localhost:* http://127.0.0.1:* ws://localhost:* ws://127.0.0.1:* http://localhost:4200 https://cb-tomelloso.onrender.com;object-src 'none';script-src 'self';script-src-attr 'none';style-src 'self' https: 'unsafe-inline';upgrade-insecure-requests;connect-src 'self' http://localhost:* http://127.0.0.1:* ws://localhost:* ws://127.0.0.1:* http://localhost:4200 https://cb-tomelloso.onrender.com
cross-origin-opener-policy=same-origin-allow-popups
cross-origin-resource-policy=cross-origin
```

Cabeceras observadas en el SSR compilado con `RENDER=true` (modo producción):

```text
strict-transport-security=max-age=31536000; includeSubDomains
x-frame-options=SAMEORIGIN
referrer-policy=no-referrer
x-content-type-options=nosniff
content-security-policy=default-src 'self';script-src 'self' 'unsafe-inline';style-src 'self' 'unsafe-inline' https:;img-src 'self' data: blob: https:;connect-src 'self' https://cb-tomelloso-api.onrender.com;font-src 'self' https: data:;frame-src 'self' https://www.youtube-nocookie.com https://player.vimeo.com https://www.google.com;worker-src 'self' blob:;base-uri 'self';form-action 'self';frame-ancestors 'self';object-src 'none';script-src-attr 'none';upgrade-insecure-requests
```

Cambios aplicados (bajo riesgo) en `src/server.ts`:

- Los orígenes `localhost`/`127.0.0.1` del CSP solo se incluyen fuera de producción. Se considera producción si `NODE_ENV=production` **o** existe `RENDER=true` (Render la define automáticamente), de modo que el despliegue no depende de que `NODE_ENV` llegue al servicio de frontend.
- HSTS alineado con el backend: `max-age=31536000; includeSubDomains`, sin `preload`.

Brechas y propuestas **no aplicadas**:

- `script-src 'unsafe-inline'` en el frontend es necesario hoy para los scripts inline de hidratación/estado de Angular. Una CSP estricta requeriría nonce/hash (`autoCsp` de Angular) y pruebas de hidratación; no se aplica en esta fase.
- `style-src` admite `'unsafe-inline'` y cualquier `https:` por los estilos e iconos actuales. Endurecerlo exige inventariar los orígenes reales.
- No se envía `Permissions-Policy`. Se propone `camera=(), microphone=(), geolocation=()` tras confirmar que ninguna página usa geolocalización.
- Stripe: el checkout actual **redirige** a Stripe, no incrusta Stripe.js/Elements; por eso no se añaden dominios de Stripe al CSP. Si en el futuro se usa Stripe Elements harían falta, como mínimo: `script-src https://js.stripe.com`, `frame-src https://js.stripe.com https://hooks.stripe.com` y `connect-src https://api.stripe.com`. No se aplica ahora para no romper el flujo actual.
- Material/icons: las fuentes se sirven por `https:`, ya permitido; no requiere cambios.
- Proxy de media: el navegador llama al backend (`https://cb-tomelloso-api.onrender.com`), ya presente en `connect-src`; las imágenes del proxy entran por `img-src https:`. No requiere cambios.

**Clasificación: VERIFICADO** (cabeceras reales en local, backend y SSR). La comprobación sobre las URLs de Render queda **PENDIENTE EN PRODUCCIÓN**.

### 12.6 Punto 5 — Webhook de Stripe

Estado del código:

- `NestFactory.create(AppModule, { rawBody: true })` y el controlador usan `req.rawBody`.
- `PaymentsService` fija `apiVersion: '2025-02-24.acacia'` y valida con `stripe.webhooks.constructEvent(payload, signature, webhookSecret)`.
- Firma inválida o ausente → `400` antes de tocar pedidos/stock.

`backend/test/webhook.e2e-spec.ts` añade:

- `constructEvent` recibe un **`Buffer`** cuyo contenido coincide con el cuerpo JSON enviado (no un objeto reserializado).
- Firma inválida → `400`; el pedido sigue `pending` y el stock no cambia.
- Sin firma/cuerpo → `400` y `constructEvent` no se llama.
- Se conservan las pruebas de firma válida (`201`), duplicados y ausencia de efectos laterales de `shop.e2e-spec.ts`.

**Clasificación: VERIFICADO EN MARIADB** (con SDK de Stripe mockeado). La validación con Stripe real y el secreto de producción queda **PENDIENTE EN PRODUCCIÓN**.

### 12.7 Punto 6 — Rate limiting

- `ThrottlerGuard` es global (`APP_GUARD`) y no se desactiva con `THROTTLE_DISABLED` fuera de `NODE_ENV=test`.
- Límites: `POST /auth/login` 5/minuto, `POST /auth/refresh` 10/minuto, `POST /contact` 3/minuto y `POST /auth/register` 3/hora.
- `trust proxy = 1` permite usar la IP real de Render en el throttle.

`backend/test/throttle.e2e-spec.ts` cubre ahora:

- login: 5 intentos → `401`, el sexto → `429`;
- el throttling sigue activo con `NODE_ENV=production` aunque `THROTTLE_DISABLED=true`;
- refresh: 10 intentos → `401`, el undécimo → `429`;
- contacto: 3 envíos → `201`, el cuarto → `429`.

**Clasificación: VERIFICADO** (e2e con la aplicación real). El comportamiento bajo el proxy de Render queda **PENDIENTE EN PRODUCCIÓN**.

### 12.8 Punto 7 — Secretos JWT en producción

`backend/src/config/validate-env.ts` se ejecuta en `main.ts` **antes** de `NestFactory.create`, por lo que un despliegue mal configurado no llega a abrir conexiones ni aceptar peticiones. En producción exige:

- `JWT_SECRET` y `JWT_REFRESH_SECRET` presentes;
- longitud mínima de 32 caracteres;
- valores distintos entre sí;
- `BASE_URL` y `FRONTEND_URL` presentes y sin `localhost`.

Los mensajes solo nombran la variable, nunca su valor. Ejecución real del binario compilado:

```text
Error: JWT_SECRET debe tener al menos 32 caracteres en producción
SHORT_SECRET_EXIT=1

Error: JWT_SECRET y JWT_REFRESH_SECRET deben ser distintos en producción
EQUAL_SECRET_EXIT=1
```

Las unitarias cubren también secreto ausente, URLs con localhost y que el mensaje no contiene el valor del secreto.

**Clasificación: VERIFICADO.**

### 12.9 Punto 8 — Smoke test

`scripts/smoke-test.js` (solo lectura, sin credenciales):

```text
node scripts/smoke-test.js https://cb-tomelloso-api.onrender.com
```

Comprueba `GET /api/v1/health`, `/teams`, `/players`, `/matches`, `/matches/upcoming`, `/news`, `/sponsors`, `/shop/products` (esperado `200`) y `/contact` (esperado `401`). Muestra método, ruta, estado, tiempo, si el cuerpo es JSON válido y el resultado. Sale con `0` si todo coincide, `1` si hay fallos y `2` si la URL no es válida.

Ejecución real contra producción (segunda pasada, servicio ya caliente):

```text
Smoke test (solo lectura) contra https://cb-tomelloso-api.onrender.com
GET    /api/v1/health                     200       175ms sí    OK
GET    /api/v1/teams                      200       126ms sí    OK
GET    /api/v1/players                    200       183ms sí    OK
GET    /api/v1/matches                    200        84ms sí    OK
GET    /api/v1/matches/upcoming           200        82ms sí    OK
GET    /api/v1/news                       200        85ms sí    OK
GET    /api/v1/sponsors                   200        79ms sí    OK
GET    /api/v1/shop/products              200        97ms sí    OK
GET    /api/v1/contact                    401        66ms sí    OK
RESULTADO: OK
SMOKE_PROD_2_EXIT=0
```

La primera pasada tras el arranque en frío de Render agotó el timeout de 15 s en `/health` y `/teams` (`RESULTADO: 2 fallo(s)`, exit 1); el resto respondió. Es el comportamiento esperado del plan gratuito y no un fallo de la API. También se probó contra un servidor local simulado: 9/9 OK, exit 0.

**Clasificación: VERIFICADO** (incluida una ejecución real de solo lectura). No se ha desplegado nada.

### 12.10 Verificación literal

```text
Unitarias backend:       Test Suites: 7 passed, 7 total
                         Tests:       27 passed, 27 total
                         UNIT_EXIT=0

e2e (synchronize):       Test Suites: 7 passed, 7 total
                         Tests:       49 passed, 49 total
                         E2E_SYNC_EXIT=0

e2e Fase B (DB_SYNC=false, E2E_PRESERVE_SCHEMA=true):
                         Test Suites: 7 passed, 7 total
                         Tests:       49 passed, 49 total
                         E2E_PHASE_B_2_EXIT=0

Build backend:           nest build → BACKEND_BUILD_EXIT=0
Build frontend:          ng build → FRONTEND_BUILD_EXIT=0
                         (aviso preexistente: main 599.75 kB > 500 kB)
Inventario admin:        Endpoints administrativos: 46, ROUTES_EXIT=0
Auditoría render.yaml:   33 variables, 7 secretos, 0 con valor
```

En la **primera** ejecución completa de la Fase B, `test/auth.e2e-spec.ts` falló de forma transitoria tras 196 s; la suite aislada y la repetición completa dieron `11/11` y `49/49`. Se documenta para no ocultar el episodio; no se reprodujo.

Motor local: MariaDB 12.3.2. La ejecución en MySQL 8.4.13 sigue **PENDIENTE EN MYSQL 8.4** (no hay Docker en este equipo).

### 12.11 Clasificación por punto

| Punto | Clasificación | Nota |
| --- | --- | --- |
| 1. CORS | **VERIFICADO** | Dev/prod local; Render pendiente de deploy |
| 2. Autorización | **VERIFICADO EN MARIADB** | 46 rutas, 401/403/admin; MySQL 8.4 pendiente |
| 3. `render.yaml` | **VERIFICADO** | 7 secretos `sync: false` sin valor; sin vars de Aiven |
| 4. Cabeceras | **VERIFICADO** | Helmet 8.2.0 backend, 7.2.0 frontend; Render pendiente |
| 5. Webhook Stripe | **VERIFICADO EN MARIADB** | Raw body y firma; Stripe real pendiente |
| 6. Rate limiting | **VERIFICADO** | Login/refresh/contact y modo producción |
| 7. Secretos JWT | **VERIFICADO** | Arranque aborta con mensaje claro y exit 1 |
| 8. Smoke test | **VERIFICADO** | 9/9 en producción caliente; sin credenciales |

### 12.12 Pendientes y avisos

- **Sin push y sin deploy.** La Fase 4 se documenta en la sección 14.
- **Rotar la contraseña de Aiven**, actualizarla en Render y **borrar `backend/.env.aiven` y `backend/certs/`** después de la rotación. No se ha impreso su contenido.
- `DB_TIMEZONE` estaba documentada en `render.yaml` sin consumo en el código; desde `0ae0ddb` es opcional y solo se pasa a TypeORM si está definida (sección 13.3).
- Discrepancia de versión: el backend usa `helmet` 8.2.0, no 7.2.0. No se cambió en esta fase.
- Pendiente en producción tras el deploy: comprobar CORS real, cabeceras en las URLs de Render y un webhook de Stripe real.
- Pendiente en MySQL 8.4: repetir las suites e2e con `mysql:8.4.13`.

---

## 13. Fase 3 — cierre de los seis puntos pendientes (2026-12-12)

Esta sección cierra lo que quedó abierto en la sección 12: estabilidad de auth, arranque real con JWT de producción, `DB_TIMEZONE`, protección de las rutas administrativas, auditoría de CSP en navegador y verificación de versiones de Helmet. Sin push, sin deploy y sin volver a conectar a Aiven.

### 13.1 Estabilidad de los e2e de autenticación — 15 ejecuciones

Se ejecutó la suite `backend/test/auth.e2e-spec.ts` quince veces consecutivas contra `cbtomelloso_test` (sin `synchronize` compartido entre ejecuciones manuales, con la base recreada por el `globalSetup` de cada tanda):

```text
AUTH15_PASSED=15/15
Cada ejecución: Test Suites: 1 passed, 1 total — Tests: 11 passed, 11 total
```

No se reprodujo ninguna ejecución intermitente ni un fallo de orden entre tests. El recuento se comprobó por salida y código de salida de cada iteración, no solo por la última.

Clasificación: **VERIFICADO**.

### 13.2 Arranque real con secretos JWT de producción

Se arrancó el binario compilado (`backend/dist/main.js`) con `NODE_ENV=production` y un puerto aislado, variando únicamente los secretos. Resultados literales:

| Caso | Salida | Exit |
| --- | --- | --- |
| Válido (dos secretos de 40 caracteres, distintos) | `Nest application successfully started` y `Backend CB Tomelloso corriendo ... :3998` | `0` |
| `JWT_SECRET` corto | `Error: JWT_SECRET debe tener al menos 32 caracteres en producción` | `1` |
| Secretos iguales | `Error: JWT_SECRET y JWT_REFRESH_SECRET deben ser distintos en producción` | `1` |
| Sin `JWT_SECRET` | `Error: JWT_SECRET debe estar configurada en producción` | `1` |
| Sin `JWT_REFRESH_SECRET` | `Error: JWT_REFRESH_SECRET debe estar configurada en producción` | `1` |

Los mensajes no imprimen el valor de ningún secreto. El proceso inválido termina antes de abrir el puerto.

Clasificación: **VERIFICADO**. El arranque dentro de Render sigue **PENDIENTE EN PRODUCCIÓN** hasta el próximo deploy.

### 13.3 `DB_TIMEZONE` opcional

`backend/src/database/database.module.ts` extrae `buildDatabaseOptions(config)` y solo añade `timezone` cuando la variable tiene valor:

```ts
const timezone = config.get<string>('DB_TIMEZONE');
return {
  // ...
  ...(timezone ? { timezone } : {}),
};
```

Comportamiento garantizado:

- Sin `DB_TIMEZONE`: no se envía la clave a TypeORM/mysql2; idéntico al código anterior.
- Con `DB_TIMEZONE` vacía: se trata como ausente.
- Con valor (por ejemplo `+00:00` o `Z`): se pasa tal cual a mysql2.

Pruebas: `backend/src/database/database.module.spec.ts`, **4/4**, exit `0` (incluidas en el total de 31 tests unitarios del backend). No es necesario definirla en Render; si se define, el cambio surte efecto en el siguiente arranque.

Clasificación: **VERIFICADO** en pruebas unitarias. **PENDIENTE EN PRODUCCIÓN** solo si se decide definirla.

### 13.4 Protección de las 46 rutas administrativas

Inventario generado con `backend/scripts/list-admin-endpoints.js`: **91 rutas totales, 46 administrativas**. Todas las administrativas llevan `JwtAuthGuard` + `RolesGuard` y exigen rol `admin`; los e2e (`admin-authz.e2e-spec.ts`) comprueban para cada una:

- sin token → `401`;
- token de `socio` → `403`;
- token de `admin` → acceso correcto.

No se encontró ninguna escritura administrativa sin proteger. Las escrituras públicas son intencionales y tienen límites propios:

| Endpoint público | Límite |
| --- | --- |
| `POST /auth/login` | 5/min |
| `POST /auth/refresh` | 10/min |
| `POST /auth/register` | 3/hora; fuerza rol `visitante` |
| `POST /contact` | 3/min |
| `POST /members` | 3/min |
| `POST /news/:slug/view` | 30/min |
| Escrituras de carrito | 30/10/20/10/5 por minuto según operación |
| `POST /shop/orders` | 10/min |
| `POST /shop/payments/checkout` | 5/min |
| `POST /shop/payments/webhook` | 60/min y firma sobre cuerpo bruto |

Observación no bloqueante: `GET /shop/orders/:orderNumber` y `GET /shop/orders/by-stripe-session/...` son lecturas públicas por diseño (seguimiento de pedido y retorno de Stripe), no escrituras. Se mantienen fuera del hallazgo de escrituras.

Clasificación: **VERIFICADO EN MARIADB**. La lógica no depende del motor, pero la suite se ejecutó contra MariaDB 12.3.2; repetir en MySQL 8.4 queda **PENDIENTE EN MYSQL 8.4**.

### 13.5 CSP: auditoría de recursos y prueba real en Chrome

Cabecera servida por el build de producción local (`NODE_ENV=production`, puerto 4100):

```text
default-src 'self';script-src 'self' 'unsafe-inline';style-src 'self' 'unsafe-inline' https:;img-src 'self' data: blob: https:;connect-src 'self' https://cb-tomelloso-api.onrender.com;font-src 'self' https: data:;frame-src 'self' https://www.youtube-nocookie.com https://player.vimeo.com https://www.google.com;worker-src 'self' blob:;base-uri 'self';form-action 'self';frame-ancestors 'self';object-src 'none';script-src-attr 'none';upgrade-insecure-requests
```

Recursos observados en red para `/` y `/tienda`: documentos, scripts y estilos desde el propio origen; imágenes desde `placehold.co`, `www.camisetafutboles.com` y el proxy de medios del backend; fuentes locales; llamadas `fetch` al API de Render. No apareció ningún recurso bloqueado por CSP.

Prueba en Chrome (extensión `browse`) sobre las cinco rutas requeridas, con la CSP de producción y sin relajar directivas:

| Ruta | Título | Violaciones CSP | Errores de consola |
| --- | --- | --- | --- |
| `/` | Inicio - CB Tomelloso | 0 | 0 |
| `/tienda` | Tienda Oficial — CB Tomelloso | 0 | 0 |
| `/equipos` | Equipos - CB Tomelloso | 0 | 0 |
| `/contacto` | Contacto - CB Tomelloso | 0 | 0 |
| `/legal` | Aviso legal - CB Tomelloso | 0 | 0 |

Durante la primera pasada contra el API remoto aparecieron `504` transitorios de Render en `/shop/cart/...` y `/sponsors` (arranque en frío), no violaciones de CSP ni errores de la política. La segunda pasada con backend local no mostró fallos de red.

Brechas conscientes, sin cambios aplicados:

- `script-src 'unsafe-inline'` sigue siendo necesario para el estado de hidratación que Angular inyecta en el HTML SSR. Sustituirlo por `nonce`/`hash` exige tocar el renderizado y probar todas las rutas; no se hace sin aprobación.
- No se envía `Permissions-Policy`. Añadirla es una mejora separada, también pendiente de decisión.
- Stripe se usa con redirección, no con iframe/JS embebido, por lo que no se añadieron orígenes de Stripe a `script-src`/`frame-src`.
- `style-src` mantiene `'unsafe-inline'` y `https:` por los estilos de componentes y Material.

Clasificación: **VERIFICADO** en build de producción local. La comprobación de las cabeceras reales de Render queda **PENDIENTE EN PRODUCCIÓN**.

### 13.6 Versiones de Helmet

```text
backend:   helmet@8.2.0
frontend:  helmet@7.2.0 (resuelto desde ^7.1.0)
npm view helmet@7 version  -> 7.2.0 (última 7.x)
npm view helmet version     -> 9.0.0 (última global)
```

No se aplicó ninguna alineación. Propuesta únicamente: subir el frontend de 7.2.0 a 8.2.0 para igualar al backend y revisar después el salto a 9.x como cambio independiente. La discrepancia queda documentada, no ocultada.

Clasificación: **VERIFICADO** (versiones). La alineación queda **PENDIENTE DE DECISIÓN**.

---

## 14. Fase 4 — SSR y arranque en frío (2026-12-12)

### 14.1 Timeout de SSR y respuesta única

Se extrajo la lógica a `src/ssr-timeout.ts`:

- `DEFAULT_SSR_TIMEOUT_MS = 8000`.
- `resolveSsrTimeout(valor)`: acepta enteros positivos; si el valor falta, no es numérico, es `0` o negativo, cae a `8000`.
- `createSsrMiddleware(...)`: guarda `settled`, sirve `index.html` (CSR) al vencer, ignora la respuesta tardía de Angular y evita escribir dos veces.
- `src/server.ts` solo compone el middleware; la cabecera `Cache-Control: public, max-age=0, must-revalidate` se mantiene.

Pruebas: `src/ssr-timeout.spec.ts`, **8/8**, exit `0`, incluidos los casos de respuesta tardía y de doble respuesta.

Prueba real de extremo a extremo con un servidor que nunca responde en `/api/v1`:

```text
SSR_TIMEOUT=30000 -> HTTP 200, TTFB/TOTAL 30.051 s, log [SSR Timeout] ... serving CSR fallback
SSR_TIMEOUT=8000  -> HTTP 200, TTFB/TOTAL 8.029 s,  log [SSR Timeout] ... serving CSR fallback
```

En ambos casos el proceso siguió vivo, no apareció `ERR_HTTP_HEADERS_SENT` y no se produjo segunda respuesta. El límite de 8 s acota la espera máxima percibida por el usuario y deja margen para el arranque en frío del backend.

Clasificación: **VERIFICADO**.

### 14.2 Llamadas al API por ruta SSR y TransferState

Medición con build de producción, backend local en `:3000` y 3 peticiones por ruta tras calentar:

| Ruta | Llamadas API por SSR | Endpoints |
| --- | --- | --- |
| `/` | 4 | `news/hero`, `shop/products/featured`, `matches/upcoming`, `matches/results` |
| `/club` | 0 | — |
| `/equipos` | 3 | `matches/results`, `players`, `teams` |
| `/agenda` | 3 | `matches`, `matches/upcoming`, `matches/results` |
| `/galeria` | 2 | `news`, `gallery` |
| `/patrocinadores` | 1 | `sponsors` |
| `/contacto` | 0 | — |
| `/legal` | 0 | — |
| `/noticia/:slug` | 1 | `news/:slug` |
| `/tienda` | 1 | `shop/categories` |
| `/tienda/:slug` | 1 | `shop/products/:slug` |
| `/tienda/pedido/:orderNumber` | 1 | `shop/orders/:orderNumber` (404 esperado con el pedido de prueba) |

Cambio aplicado: `GalleryService` mantenía un `toSignal(this.getGallery())` a nivel de servicio que se suscribía al construirse y duplicaba la petición que ya hace `GalleryComponent`. Eliminado en `40a5ce7`: `/galeria` pasa de 3 a 2 llamadas (una sola a `gallery`).

TransferState: todas las respuestas SSR incluyen `ng-state`; `provideClientHydration(withEventReplay(), withNoIncrementalHydration())` activa la caché de transferencia HTTP por defecto, por lo que el cliente reutiliza los datos del servidor en lugar de repetir las mismas llamadas. `news-detail` además usa `TransferState` explícito para la noticia.

Decisión sobre paralelización: no se cambia nada más. Home lanza sus 4 peticiones en paralelo, equipos sus 3 y agenda sus 3; no hay cadenas secuenciales evitables. El peor caso local ronda 100 ms y el límite de 8 s solo actúa cuando el backend no responde.

Observación (sin cambio): `/tienda` renderiza 7 tarjetas esqueleto y **0 de 3** nombres de producto en el HTML SSR, porque el catálogo se pide en cliente tras un `debounceTime(300)`; `/galeria` sí incluye 11 de 12 títulos. Corregir `/tienda` (primera carga inmediata y debounce solo para filtros posteriores) mejoraría el HTML indexable, pero altera el comportamiento SSR actual; queda como propuesta para una fase posterior.

Clasificación: **VERIFICADO** en local. Repetir la medición contra Render queda **PENDIENTE EN PRODUCCIÓN**.

### 14.3 `/health` y estrategia de calentamiento

Endpoints existentes:

- Frontend `GET /api/health`: respuesta estática `{ status: 'ok', timestamp }`, sin acceso a base de datos ni a Angular; coste mínimo.
- Backend `GET /api/v1/health`: ejecuta `SELECT 1`; devuelve `status` (`ok`/`degraded`), `database`, `timestamp` y `environment`. Es ligero, pero sí toca la base de datos.

Estrategia documentada para el plan gratuito de Render (sin código nuevo):

1. Monitor externo (UptimeRobot, cron-job.org o similar) cada **10 minutos** contra el frontend `https://cb-tomelloso.onrender.com/api/health` y el backend `https://cb-tomelloso-api.onrender.com/api/v1/health`.
2. El ping al frontend mantiene despierto el servicio SSR; el ping al backend mantiene despierto el API y, de paso, comprueba la conexión a la base de datos.
3. Frecuencia de 10 min: por debajo de la ventana de suspensión por inactividad (≈15 min) y sin castigar el límite de horas gratuitas.

Limitaciones que hay que asumir:

- El calentamiento depende de un servicio externo; si el monitor falla, vuelve el arranque en frío (≈30–60 s).
- Tras cada deploy o reinicio el primer acceso sigue siendo frío.
- El backend ya reintenta la conexión (`retryAttempts: 5`, `retryDelay: 3000`, `connectTimeout: 30000`), pero si la base tarda más que `SSR_TIMEOUT` la primera página se sirve como CSR a los 8 s; no se bloquea ni se duplica la respuesta.

Clasificación: **VERIFICADO** como documentación. La configuración real del monitor queda **PENDIENTE EN PRODUCCIÓN**.

### 14.4 Rutas CSR y justificación

`src/app/app.routes.server.ts` mantiene en `RenderMode.Client` solo:

- `tienda/checkout`: depende del carrito en almacenamiento local y del flujo de redirección a Stripe; no aporta contenido SEO y el SSR añadiría llamadas sin beneficio.
- `admin/**`: zona autenticada, sin indexación, con guardas de rol; renderizarla en servidor solo expondría el shell administrativo y multiplicaría peticiones por visitas no autorizadas.

El resto de rutas públicas sigue en `RenderMode.Server`, incluida `**` para el 404. No se ha cambiado ningún modo ni el comportamiento SEO. La observación de `/tienda` de la sección 14.2 es de datos en cliente, no un cambio de modo de renderizado.

Clasificación: **VERIFICADO**.

### 14.5 Tiempos de ruta antes/después

Entorno: build de producción (`ng build`), backend local con la base de test, SSR en `:4100` con `SSR_TIMEOUT=8000`, 3 peticiones por ruta tras calentamiento. TTFB y total en segundos:

| Ruta | Antes (total) | Después (TTFB / total) | API |
| --- | --- | --- | --- |
| `/` | 0.100–0.111 | 0.061–0.084 / 0.080–0.100 | 4 |
| `/club` | 0.034–0.048 | 0.020–0.047 / 0.030–0.062 | 0 |
| `/equipos` | 0.080–0.109 | 0.066–0.083 / 0.074–0.096 | 3 |
| `/agenda` | — | 0.046–0.071 / 0.051–0.079 | 3 |
| `/galeria` | — | 0.034–0.062 / 0.041–0.080 | 2 |
| `/patrocinadores` | — | 0.042–0.061 / 0.062–0.068 | 1 |
| `/contacto` | — | 0.025–0.031 / 0.034–0.057 | 0 |
| `/legal` | — | 0.013–0.016 / 0.016–0.019 | 0 |
| `/noticia/:slug` | — | 0.031–0.037 / 0.035–0.049 | 1 |
| `/tienda` | — | 0.029–0.036 / 0.034–0.046 | 1 |
| `/tienda/:slug` | — | 0.029–0.034 / 0.033–0.051 | 1 |
| `/tienda/pedido/:id` | — | 0.030–0.039 / 0.034–0.055 | 1 |

Lectura: no hay regresión; las diferencias están dentro del ruido de una medición local. La mejora objetiva es la llamada duplicada de galería (3 → 2) y el techo de espera (30 s → 8 s). Las celdas «—» no se conservaron completas de la primera pasada; no se inventan valores.

Clasificación: **VERIFICADO** en local. Repetir con el backend de Render queda **PENDIENTE EN PRODUCCIÓN**.

### 14.6 Verificación literal de la fase

```text
AUTH15_PASSED=15/15

JWT_VALID_EXIT=0
JWT_SHORT_EXIT=1            JWT_SECRET debe tener al menos 32 caracteres en producción
JWT_EQUAL_EXIT=1            JWT_SECRET y JWT_REFRESH_SECRET deben ser distintos en producción
JWT_MISSING_EXIT=1          JWT_SECRET debe estar configurada en producción
JWT_MISSING_REFRESH_EXIT=1  JWT_REFRESH_SECRET debe estar configurada en producción

DB_SPEC_EXIT=0              4/4 database.module.spec.ts
SSR_SPEC_EXIT=0             8/8 ssr-timeout.spec.ts
SSR_HANG_8S=200             8.029 s, una sola respuesta
SSR_HANG_30S=200            30.051 s, una sola respuesta

BACK_TEST_EXIT=0            Test Suites: 8 passed, 8 total — Tests: 31 passed, 31 total
FRONT_TEST_EXIT=0           Test Files: 15 passed (15) — Tests: 71 passed (71)
E2E_SYNC_EXIT=0             Test Suites: 7 passed, 7 total — Tests: 49 passed, 49 total

PHASEB_SCHEMA_TABLES=17
PHASEB_MIGRATE_EXIT=0       Resumen: 4 aplicada(s), 1 omitida(s)
PHASEB_CHECK_EXIT=0         Resumen: 8 PASS, 0 FAIL, 2 WARN, 1 INFO
E2E_PHASEB_EXIT=0           Test Suites: 7 passed, 7 total — Tests: 49 passed, 49 total

BACK_BUILD_EXIT=0
FRONT_BUILD_EXIT=0          WARNING: main 599.97 kB > 500 kB (preexistente)
```

Nota de método de la Fase B: la primera importación de `database/schema.sql` se hizo con `Get-Content` de PowerShell 5.1, que interpretó el archivo UTF-8 sin BOM como ANSI y corrompió los ENUM acentuados; dos tests fallaron con `Data truncated for column 'category'`. Repetida la importación como UTF-8 real (`[IO.File]::ReadAllText(..., UTF8)` y `mysql --default-character-set=utf8mb4`), la Fase B pasó 49/49. No es un fallo del esquema ni del código: es una precaución obligatoria del procedimiento de importación.

### 14.7 Clasificación por punto

| Punto | Clasificación | Nota |
| --- | --- | --- |
| Auth e2e 15× | **VERIFICADO** | 15/15, 11 tests por ejecución |
| JWT real de producción | **VERIFICADO** | 5 casos, exit 0/1 correctos, sin imprimir secretos |
| `DB_TIMEZONE` opcional | **VERIFICADO** | 4/4 unitarios; sin definir conserva el comportamiento |
| 46 rutas admin | **VERIFICADO EN MARIADB** | 401/403/admin; MySQL 8.4 pendiente |
| CSP + Chrome | **VERIFICADO** | 5 rutas, 0 violaciones, 0 errores; Render pendiente |
| Helmet | **VERIFICADO** | backend 8.2.0, frontend 7.2.0, última 9.0.0; alineación pendiente de decisión |
| Timeout SSR | **VERIFICADO** | 8 s, fallback CSR, sin doble respuesta |
| Llamadas SSR + TransferState | **VERIFICADO** | galería 3 → 2; sin más duplicados; medición en Render pendiente |
| `/health` y calentamiento | **VERIFICADO** (documentación) | monitor externo cada 10 min; configuración real pendiente en producción |
| Rutas CSR | **VERIFICADO** | solo checkout y `admin/**`; resto Server, sin cambio SEO |
| Tiempos antes/después | **VERIFICADO** en local | sin regresión; Render pendiente |

Pendientes que no se tocan aquí: MySQL 8.4 (`PENDIENTE EN MYSQL 8.4`), cabeceras/CORS/webhook reales en Render (`PENDIENTE EN PRODUCCIÓN`), rotación de la contraseña de Aiven y borrado de `backend/.env.aiven` y `backend/certs/` por parte del usuario, y cualquier relajación o endurecimiento adicional de CSP (requiere aprobación). Sin push y sin deploy.

---

## 15. Bloques A–E — hardening, rendimiento, dependencias y despliegue (2026-12-12)

Esta sección cierra los cinco bloques solicitados sobre `chore/audit-hardening`. **Sin push, sin deploy y sin cambiar nada en Render.** El Bloque D fue una lectura del panel; el Bloque E deja el procedimiento en `DESPLIEGUE.md`.

### 15.1 Bloque A — correcciones de código

| Commit | Cambio |
| --- | --- |
| `f8576b0` | `render.yaml`: `SSR_TIMEOUT` de 30000 a 8000 y nota de `DB_TIMEZONE` opcional |
| `d04d3b1` | `/tienda`: carga inicial inmediata; `debounce(300)` solo cuando hay texto de búsqueda |
| `e51a9e4` | `database/restore-backup.js`: restauración independiente de la codificación de PowerShell |
| `254622a` | `helmet` del frontend alineado a `8.2.0`, la misma versión que el backend |

**`/tienda`:** la política vive en `src/app/features/shop/utils/shop-load-policy.ts` (`SHOP_SEARCH_DEBOUNCE_MS = 300`; `shopFetchDelayMs()` devuelve `0` salvo que `search` no esté vacío). El componente usa `debounce(f => delay > 0 ? timer(delay) : of(0))`. Con el build de producción y el API local, `/tienda` devolvió **12 tarjetas**, **12/12 nombres** de producto y **0 esqueletos** en el HTML SSR, en **0.238 s**. Hay 4 pruebas nuevas de la política.

**Restauración:** `database/restore-backup.js` pasa el dump en binario a `mysql --default-character-set=utf8mb4`, exige sufijo `_test` salvo `--allow-non-test`, rechaza `USE`/`CREATE DATABASE` y no imprime credenciales. Probado con `C:\Backups\cbtomelloso\cbtomelloso_aiven_20261211_140511.sql` en `cbtomelloso_restore_test`: **17 tablas**, ENUM `teams.category` con `Júnior`, `Alevín` y `Benjamín` conservados byte a byte (comprobado en hexadecimal), inserciones de ida y vuelta correctas. La base temporal se eliminó y `cbtomelloso` local no se tocó. El dump no trae filas de equipos con categorías acentuadas; lo que se conserva es la definición ENUM.

**Helmet:** `npm view helmet@8.2.0` confirmó la versión; frontend y backend quedan en `8.2.0`. Tests y build en verde; la CSP no cambió.

### 15.2 Bloque B — rendimiento del bundle

Análisis con `ng build --stats-json` y `esbuild-visualizer` (treemap en `%TEMP%\opencode\bundle-treemap.html`, exit 0).

Cambio aplicado en `6d384b9`: `provideAnimationsAsync()` desde `@angular/platform-browser/animations/async`, de modo que las animaciones de Material salen del bundle inicial y se cargan en un chunk aparte.

| Métrica | Antes | Después |
| --- | --- | --- |
| `main` | 600.03 kB | 537.22 kB |
| Total inicial (raw) | 611.24 kB | 548.43 kB |
| Total inicial (gzip) | 154.25 kB | 138.79 kB |
| Chunk de animaciones | dentro del inicial | 67.94 kB en lazy chunk |

El aviso de presupuesto de `main` (500 kB) sigue apareciendo y **no se ha ocultado subiendo el límite**. No queda un recorte de bajo riesgo: el shell inicial incluye la barra de navegación con Material (button/ripple/icon, ≈55 kB).

Durante la comprobación en navegador se detectó un fallo real: `/equipos` se quedaba con el esqueleto tras la hidratación porque el `effect()` no contemplaba que `TransferState` entregara los equipos antes de su primera ejecución. Corregido en `736934a`; con el build de producción, `/equipos` muestra **3 pestañas** y **0 esqueletos**.

Comprobación en las cinco rutas (`/`, `/tienda`, `/equipos`, `/contacto`, `/admin/login`): títulos correctos y **0 errores de consola**. En `/tienda`, la búsqueda escrita `camiseta` disparó una sola petición (`search=camiseta&page=1&limit=12`) y dejó **9 tarjetas**.

### 15.3 Bloque C — dependencias

Auditorías agrupadas por paquete raíz:

| Proyecto | Antes | Después |
| --- | --- | --- |
| Frontend | 0 vulnerabilidades | 0 |
| Backend (todo) | 62 (1 alta, 61 moderadas) | **61 (0 altas, 61 moderadas)** |
| Backend (solo producción) | 39 moderadas | **40 moderadas, 0 altas** |

Único cambio: override `minimatch@3.1.5 → brace-expansion@1.1.22` en `backend/package.json` (`f8e898a`). La vulnerable alta era `brace-expansion <= 1.1.20`; la 1.1.22 existe y se verificó con `npm view`. No se usó `npm audit fix --force` ni se subió ninguna versión mayor.

Las 61 moderadas restantes son de desarrollo o transitivas y no tienen arreglo sin salto mayor: cadena de `mjml`/`mjml-core` (`cheerio`, `cssnano`, `htmlnano`, `juice`), `jest` y `glob` de `@nestjs/cli`. En producción quedan 40 moderadas de la cadena de `mjml`. `@nestjs-modules/mailer` lo declara como peer opcional y las plantillas reales son `.hbs`, pero eliminarlo queda fuera del alcance de este bloque (solo overrides, sin cambios mayores).

Tras el cambio: backend **8 suites / 31 tests** exit 0; frontend **16 archivos / 75 tests** exit 0; e2e con `synchronize` **7/49** exit 0; fase B **7/49** exit 0; builds de backend y frontend exit 0.

### 15.4 Bloque D — revisión read-only de Render

Se inició sesión en el panel (acción del usuario) y se leyó sin modificar nada. Resultado completo en `DESPLIEGUE.md`, sección 7. Resumen:

| Comprobación | Backend | Frontend |
| --- | --- | --- |
| Rama / Auto-Deploy | `master` / On Commit | `master` / On Commit |
| Plan / estado | Free / Live | Free / Live |
| Health Check Path | `/api/v1/news` (render.yaml: `/api/v1/health`) — **REVISAR** | vacío (render.yaml: `/api/health`) — **REVISAR** |
| Build Command | `npm install --include=dev && npm run build` (render.yaml: `npm ci && npm run build`) | `npm install; npm run build` (render.yaml: `npm ci && npm run build`) |
| Start Command | `npm run start:prod` → `node dist/main` | `npm run start` → `node dist/.../server.mjs` |
| Variables del backend | coinciden las declaradas; **faltan** `MAIL_*`, `ADMIN_EMAIL`, `MEDIA_PROXY_ALLOWED_DOMAINS`, `NODE_VERSION`, `TZ`, `DB_TIMEZONE` | — |
| Variables del frontend | — | **ninguna**; `SSR_TIMEOUT` y `NODE_VERSION` no están definidas (el código aplica 8000) |
| JWT | ambos presentes, 128 y 128 caracteres, distintos | — |
| Stripe | `STRIPE_SECRET_KEY` con prefijo `sk_test_`; webhook `whsec_` | — |
| Base de datos | `DB_SSL=REQUIRED`, `DB_SYNC=false`, host/puerto/nombre/usuario coinciden | — |
| Logs | arranque 12:22:51 correcto, `DatabaseModule` 704 ms, sin SSL/JWT; aviso `acquireTimeout` del build antiguo | — |
| `/health` | 200 en 32.653 s (frío), `database: ok` | 200 en 13.611 s (frío) |
| `/teams` | 200 en 0.219 s | — |

Conclusión del Bloque D: los dos servicios están vivos y responden, pero **`render.yaml` no es la fuente de verdad del panel**. Antes de un despliegue hay que decidir si se sincroniza el panel con el archivo o al revés. Los puntos que requieren acción son el health check del backend, el health check vacío del frontend, las variables de correo ausentes, `NODE_VERSION`/`SSR_TIMEOUT` sin declarar y la clave de Stripe en modo test.

### 15.5 Bloque E — documentación de despliegue

Creado `DESPLIEGUE.md` con: checklist previo, tabla de variables (solo nombres y tipos), requisitos JWT, `SSR_TIMEOUT`, orden backend → health → frontend, rollback en Render, smoke test, revisión de logs y navegador, ping externo cada 10 minutos, divergencias del panel y pendientes sin verificar.

### 15.6 Verificación literal de los bloques A–E

```text
FRONT_TEST_EXIT=0     Test Files: 16 passed (16) — Tests: 75 passed (75)
FRONT_BUILD_EXIT=0    Initial total 548.43 kB / 138.79 kB; WARNING main 537.22 kB > 500 kB (preexistente)
BACK_TEST_EXIT=0      Test Suites: 8 passed, 8 total — Tests: 31 passed, 31 total
BACK_BUILD_EXIT=0
E2E_SYNC_EXIT=0       Test Suites: 7 passed, 7 total — Tests: 49 passed, 49 total
PHASEB_MIGRATE_EXIT=0 Resumen: 4 aplicada(s), 1 omitida(s)
PHASEB_CHECK_EXIT=0   Resumen: 8 PASS, 0 FAIL, 2 WARN, 1 INFO
E2E_PHASEB_EXIT=0     Test Suites: 7 passed, 7 total — Tests: 49 passed, 49 total

FRONT_AUDIT=0         vulnerabilities: 0
BACK_AUDIT_ANTES=1    vulnerabilities: 62 (1 high, 61 moderate)
BACK_AUDIT_DESPUES=1  vulnerabilities: 61 (0 high, 61 moderate)
BACK_AUDIT_PROD=1     vulnerabilities: 40 (0 high, 40 moderate)

RESTORE_TEST_TABLES=17
RESTORE_ENUM_OK=Júnior,Alevín,Benjamín (hex byte a byte)
RESTORE_TEMP_DB=dropped; cbtomelloso local intacta

TIENDA_SSR_CARDS=12/12 nombres; 0 esqueletos; 0.238 s
EQUIPOS_AFTER_HYDRATION=3 pestañas; 0 esqueletos
BROWSER_5_RUTAS=0 errores de consola

RENDER_API_HEALTH=200 32653 ms (frío) database=ok
RENDER_API_TEAMS=200 219 ms
RENDER_WEB_HEALTH=200 13611 ms (frío)
RENDER_JWT=128/128, distintos; STRIPE=sk_test_; WEBHOOK=whsec_
```

### 15.7 Clasificación por bloque

| Punto | Clasificación | Nota |
| --- | --- | --- |
| A1 `SSR_TIMEOUT` 8000 | **VERIFICADO** | `render.yaml`; el panel aún no lo tiene, el código usa 8000 por defecto |
| A2 `/tienda` sin debounce inicial | **VERIFICADO** | 12/12 productos en SSR; prueba de política 4/4 |
| A3 restauración UTF-8 | **VERIFICADO EN MARIADB** | 17 tablas y ENUM correctos; MySQL 8.4 pendiente |
| A4 Helmet 8.2.0 | **VERIFICADO** | tests 75/75 y build en verde |
| B bundle | **VERIFICADO** | inicial 611.24 → 548.43 kB raw; presupuesto no ocultado |
| B regresión `/equipos` | **VERIFICADO** | 0 esqueletos tras hidratación |
| C vulnerabilidad alta | **VERIFICADO** | 1 → 0 altas; 61 moderadas restantes documentadas |
| D panel de Render | **VERIFICADO** (lectura) | divergencias y acciones en `DESPLIEGUE.md` |
| D cabeceras/CORS/webhook reales | **PENDIENTE EN PRODUCCIÓN** | solo se leyó el panel, no se probó tráfico real |
| E `DESPLIEGUE.md` | **VERIFICADO** | procedimiento y divergencias documentados |
| Migraciones en MySQL 8.4 | **PENDIENTE EN MYSQL 8.4** | sin Docker en este equipo |
| Stripe/SMTP/Instagram reales | **PENDIENTE EN PRODUCCIÓN** | Stripe está en `sk_test_` y faltan `MAIL_*` |

Sin push y sin deploy. Los bloques F–I quedan a la espera de las frases expresas acordadas.

## 16. Despliegue de `chore/audit-hardening` (2026-12-13)

Despliegue autorizado con la frase expresa `adelante, despliega`. La etiqueta `pre-audit-2026-12` apunta a `592fb32`, el `master` anterior a la fusión. Commits desplegados hasta ese momento: backend `5e6c0be`, frontend `592fb32`.

### 16.1 Comprobaciones previas

**Correo sin credenciales.** Backend en `NODE_ENV=production` contra la base local, con `MAIL_USER` y `MAIL_PASS` vacíos:

| Prueba | Resultado |
| --- | --- |
| `GET /api/v1/health` | `200`, `database: ok`, `environment: production` |
| `POST /api/v1/contact` | `201` en 76 ms; fila guardada y verificada en `contact_messages` |
| `OrdersService.confirmPayment` (camino del webhook) | 39 ms; pedido en `paid` y stock descontado |
| Envíos de correo | `WARN Missing credentials for "PLAIN"` tras 3 intentos, en segundo plano; la respuesta no cambia |

No hizo falta tocar código: `ContactService` y `OrdersService` no esperan al correo y `MailService` captura el fallo. Los pedidos y mensajes de prueba se borraron y el stock se restauró.

**Seeds con `NODE_ENV=production`.** Base vacía `cbtomelloso_seedtest` con el esquema real (17 tablas). El backend arrancó y las 11 tablas comprobadas quedaron a 0; no hubo inserts. `POST /api/v1/admin/seed` exige JWT de admin y responde `403` en producción. Base temporal eliminada.

**Compatibilidad del código desplegado.** `5e6c0be` compilado en un worktree y ejecutado contra el esquema actual: `GET /api/v1/health` 200, `/teams` 200 (12.163 bytes), `/matches` 200 (6.248 bytes), `/shop/products` 200 (10.009 bytes), `GET /contact` 401 (protegido) y `POST /contact` 201. Sin errores SQL, así que el rollback es seguro.

**`css-what`.** La versión publicada que corrige los tres avisos es `8.1.0`, pero `css-select`, `cheerio-select` y `svgo` piden `^6.1.0`. Forzarla con `overrides` rompería la cadena de plantillas MJML. Riesgo aceptado y documentado en `DESPLIEGUE.md` 11.4: la cadena solo procesa plantillas propias.

**Pruebas y builds.** Backend 8 suites / 31 tests, e2e 7 suites / 49 tests, frontend 16 archivos / 75 tests y ambos builds, todos con salida 0. El aviso de presupuesto de `main` (537,22 kB > 500 kB) es previo y no se ocultó.

### 16.2 Fusión y primer intento de backend

- PR #1 (`chore/audit-hardening` → `master`) fusionado con merge commit `d58811f`; Auto-Deploy seguía en `Off` y la fusión no lanzó ningún despliegue.
- El primer `Manual Deploy` del backend (13:35) falló al arrancar: `self-signed certificate in certificate chain`. El hardening había cambiado el SSL de `{ rejectUnauthorized: false }` a `{}` para `DB_SSL=REQUIRED`, y Aiven usa una cadena con certificado autofirmado.
- El servicio anterior siguió vivo en `5e6c0be` y respondió `/api/v1/health` 200 con `database: ok` durante el incidente.
- PR #2 (`fix/db-ssl-cert` → `master`, merge `998fea1`) restaura `{ rejectUnauthorized: false }` y añade dos pruebas. Backend 8 suites / **33 tests** y build en verde.

### 16.3 Despliegue final y verificaciones

| Paso | Resultado |
| --- | --- |
| Backend `Manual Deploy` de `998fea1` | Live en 1m 21s; `/api/v1/health` 200 en 487 ms; `/teams` 200 |
| Frontend `Manual Deploy` de `998fea1` | Live en 1m 05s; `/api/health` 200 |
| `scripts/smoke-test.js` | 9/9 endpoints OK, sin reintento |
| CORS | Preflight 204 y GET 200 con el origen del frontend |
| Cabeceras | CSP, HSTS, `X-Frame-Options`, `nosniff` y `Referrer-Policy` presentes |
| Navegador, 9 rutas | Títulos y `h1` correctos; sin errores de consola ni CSP; `/tienda` con 12 productos |
| Logs backend | Peticiones 200 en 9–82 ms; sin ERROR, SQL ni SSL |
| Auto-Deploy | `Off` en ambos servicios antes y después |

Commits desplegados: `998fea1` en backend y frontend. Etiqueta `pre-audit-2026-12` en `592fb32`.

### 16.4 Hallazgos previos detectados en la revisión

| Hallazgo | Causa | Decisión |
| --- | --- | --- |
| `/patrocinadores`: dos logos rotos | La base apunta a `/assets/sponsors/*.png`, que no existen en el repositorio; Render devuelve el `index.html` | Dato previo; requiere subir los archivos o corregir las URL |
| `/` y `/agenda`: esqueletos persistentes tras hidratar | El `effect` que apaga `loadingProducts`/`loadingUpcoming` solo actúa en una segunda ejecución; con la respuesta del `TransferState` ya disponible, no se repite | Fallo previo (código de `8a73901`); no se cambia sin confirmación |
| `504` en consola | Imágenes de muestra de `placehold.co` | Externo y previo; no afecta a la API |

Estos puntos no justifican rollback: el código desplegado es estable, la API responde y las páginas cargan. Quedan propuestos para una corrección posterior.

### 16.5 Cierre

`DESPLIEGUE.md` recoge el procedimiento, el incidente SSL y los resultados. Auto-Deploy permanece en `Off` hasta que el usuario lo indique. No se iniciaron los bloques G ni I.

---

## 17. Bloque J — admin, Stripe de prueba, logos y GitHub (2026-12-14/15)

### 17.1 J1 — panel de administración

| Comprobación | Resultado |
| --- | --- |
| Inicio de sesión | Cuenta **Admin 2** |
| Secciones | `dashboard`, `noticias`, `partidos`, `equipos`, `tienda`, `pedidos`, `mensajes`, `socios` |
| Títulos y encabezados | Correctos en las ocho |
| API / consola | Sin 4xx/5xx, CORS ni errores de consola |
| Persistencia | La sesión se mantiene al recargar `/admin/pedidos` |
| `504` | Solo imágenes externas (`placehold.co`, `camisetafutboles.com`) |

Solo lectura: no se creó, editó ni borró ningún registro durante J1.

### 17.2 J2 — Stripe en modo prueba

Se verificó primero, sin cambios, que el webhook ya existía y cubría el único evento del código (`checkout.session.completed`), con las tres variables de Stripe presentes en Render. El modo prueba se confirmó con el prefijo `cs_test_` de la sesión de checkout **antes** de introducir la tarjeta.

#### Fallo previo: tallas de más de 10 caracteres

Añadir la pulsera al carrito devolvía 500 porque `cart_items.size` y `order_items.size` eran `VARCHAR(10)` y `Talla única` mide 11:

```text
ER_DATA_TOO_LONG (1406) — Data too long for column 'size' at row 1
```

No se creó pedido ni se cobró nada. El fallo venía de `728f494` (2026-06-14), no del despliegue de auditoría.

Corrección autorizada (PR #4, merge `428baf7`):

- Columnas `size` a `VARCHAR(50)` en entidades, esquema y migración idempotente `006_widen_cart_size.sql`.
- Migración aplicada en Aiven con SSL verificado, solo DDL aditivo.
- DTOs limitan `size`/`color` a 50: ahora un valor excesivo devuelve **400**, no **500**.
- 37 pruebas unitarias, 50 e2e y build en verde.
- Manual Deploy solo del backend; `/api/v1/health` 200 con `database: ok`.

#### Pedido de prueba

Un solo pedido, producto más barato, cantidad 1, email ficticio y tarjeta `4242 4242 4242 4242`:

| Dato | Valor |
| --- | --- |
| Pedido | `CBT-2026-0010` |
| Total | 4,99 € |
| Talla / color | `Talla única` / `Azul` |
| Stock | 200 → 199 (pago) → 200 (cancelación) |
| Estado | `paid` → `cancelled` |
| Webhook | `POST /api/v1/shop/payments/webhook`, 1 entrega, 764 ms |
| Correo | `Connection timeout` registrado como WARN; el pedido no se rompió |

La cancelación se hizo con la transición legal del panel `Pagado → Procesando → Cancelado`; `paid → cancelled` directo no está permitido por la máquina de estados. El stock volvió a 200.

### 17.3 J3 — logos de patrocinadores

Búsqueda solo en disco. No hay logos válidos de `valbrokers` ni `ayuntamiento`; el único candidato (`public/images/renovacion-patrocino.jpg`) no corresponde. No se copió ni se commiteó nada.

### 17.4 J4 — tokens de GitHub

Inventario sin valores y revocación autorizada:

| Elemento | Estado | Acción |
| --- | --- | --- |
| PAT clásico `WebaBaloncesto` | Caducado | Eliminado |
| Fine-grained `CbTomellosoWeb` | Caducado | Eliminado |
| Fine-grained `WebBaloncesto` | Caducado | Eliminado |
| Token OAuth de `gh` | Activo | Revocado y sesión cerrada |
| Credencial de Git Credential Manager | Guardada | Eliminada |
| Helper de `gh` en git | Activo | Retirado; queda `manager` |

Se conservaron las OAuth apps que no son tokens de repositorio y la GitHub App de Render. La autenticación se restauró con el flujo del navegador (`GCM: robercalero`) y un `push --dry-run` de comprobación. Sin `.git-credentials`, sin token en `hosts.yml`, remoto limpio y sin coincidencias de prefijos de token en archivos ni en los 132 commits.

### 17.5 Clasificación

| Punto | Estado |
| --- | --- |
| J1 panel admin | Completado, solo lectura |
| J2 webhook y pedido de prueba | Completado |
| Fallo de tallas | Corregido, migrado y desplegado |
| J3 logos | Completado, sin candidatos válidos |
| J4 tokens GitHub | Completado: PAT y `gh` revocados, login por navegador |
| Auto-Deploy | `Off` |
| Script de reset de contraseña | Integrado en local, sin push |

---

## 18. Bloque K - hidratación, logos, SSL de BD y plan gratuito (2026-12-16)

### 18.1 Alcance

Solo se hicieron las acciones autorizadas: ramas y PRs (nunca `master` directo, sin `force`), fusiones con *Create a merge commit* y dos despliegues manuales (frontend y backend). Sin escrituras en Aiven, sin cambios de variables distintas de `DB_SSL_CA` y sin tocar correo. Auto-Deploy permaneció en `Off`. No se ejecutó el script de restablecimiento de contraseña del admin.

### 18.2 Cierre git de la fase anterior (PR #5)

- Rama `chore/j-cierre` → PR #5 → merge `0160c87`; `npm run test:tools` 7/7 (exit 0).
- `master` local quedó alineado con `origin/master` por *fast-forward*.
- Migración 006: las columnas existen en Aiven (`varchar(50)`) pero la migración **no está registrada** en `schema_migrations` (solo 002, 003 y 004). Registrarla exige una escritura en Aiven, no autorizada en este bloque: queda pendiente de decisión.
- Usuarios revisados en solo lectura: id 1 `Admin` sin cambios; id 2 `Admin 2` con refresh token actualizado el 2026-12-15T09:46:28Z. No se muestran contraseñas ni tokens. Pendiente decidir si esa segunda cuenta se conserva.

### 18.3 Esqueletos que no desaparecían al hidratar (PR #6, `ec699bf`)

Causa: el estado de carga se calculaba con un efecto que no se reevaluaba cuando `TransferState` ya traía datos; con respuestas vacías (por ejemplo `/matches/upcoming` con 0 filas) el esqueleto quedaba visible.

Solución aplicada:

- Señales de carga propiedad del servicio: `loadedMatches`, `loadedUpcomingMatches`, `loadedRecentResults` (`MatchesService`), `loadedFeaturedProducts`, `loadedCategories` (`ShopService`), `loadedPlayers`, `loadedTeams` (`PlayersService`).
- `home`, `agenda` y `teams` derivan `loading` con `computed` a partir de esas señales.
- `news-detail` limpia `loading` y marca `notFound` en cualquier emisión, incluido el `null` cacheado.
- Se eliminó el helper `hideLoadingWhenData` y su spec.

Auditoría del mismo patrón: `shop` ya limpiaba `isLoading` en las rutas de suscripción; `gallery` solo tenía esqueletos transitorios de `@defer`; los esqueletos de patrocinadores y de la home son *placeholders* de `@defer (on viewport)` por diseño, no estado de datos.

Pruebas y comprobaciones:

| Comprobación | Resultado |
| --- | --- |
| Frontend `npm test` | 21 archivos / 89 tests, exit 0 |
| Backend `npm test` (antes de la CA) | 10 suites / 37 tests, exit 0 |
| e2e Fase A (synchronize) | 7 suites / 50 tests, exit 0 |
| e2e Fase B (`E2E_PRESERVE_SCHEMA=true`, `DB_SYNC=false`) | 7 suites / 50 tests, exit 0 |
| `check-schema` local | 8 PASS / 0 FAIL / 2 WARN / 1 INFO |
| Migraciones locales 001-006 | aplicadas; reaplicación idempotente (0 aplicadas / 6 omitidas) |

Navegador local con build de producción y proxy temporal hacia la API real: `/` mostró 4 productos y 1 partido sin esqueletos de datos; `/agenda` 0 esqueletos con estado vacío en Próximos y 1 resultado; `/equipos` 3 equipos; `/galeria` estado vacío (la API devuelve 0 elementos); `/patrocinadores` 1 tarjeta y 2 respaldos por nombre; `/tienda` 12 productos; detalle de producto y noticia correctos.

En producción, tras el despliegue, las rutas `/`, `/agenda`, `/equipos`, `/patrocinadores`, `/galeria`, `/tienda`, `/contacto`, el detalle de producto, la noticia y la página 404 respondieron 200 con HTML SSR. Los esqueletos de datos quedaron en 0. En `/` permanecen 4 líneas de esqueleto dentro del `@placeholder`/`@loading` de la sección de patrocinadores diferida hasta que esa sección entra en el viewport: es el comportamiento esperado de `@defer (on viewport)`, no un estado de carga bloqueado.

### 18.4 Logos de patrocinadores (PR #6)

- Origen: `sponsors.logo_url` apunta a `/assets/sponsors/valbrokers.png` y `/assets/sponsors/ayuntamiento.png`; los archivos no existían en el repositorio.
- `sponsor-carousel` y `sponsors` muestran el nombre del patrocinador cuando la imagen falta o falla (`failedLogos` + `(error)`), con tests.
- `angular.json` copia `src/assets/sponsors`; `src/assets/sponsors/README.md` documenta el formato.
- Archivos esperados: `valbrokers.png` y `ayuntamiento.png`, PNG de 400×400 px, fondo transparente y menos de 100 KB. Acción del usuario: subirlos a `src/assets/sponsors/`. No se descargó ni inventó ningún logo.

### 18.5 Validación del certificado TLS de la base de datos (PR #7, `50500d3`)

Antes, la conexión usaba TLS con `rejectUnauthorized: false`: el tráfico iba cifrado pero no se validaba la cadena del servidor. Ahora:

- `DB_SSL_CA` con un PEM válido → `ca` + `rejectUnauthorized: true`.
- Sin `DB_SSL_CA` (o con un valor que no parece PEM) → comportamiento anterior y aviso en el arranque, sin imprimir valores de configuración.
- `DB_SSL=DISABLED` → sin TLS.
- `normalizePem` acepta saltos de línea reales y `\n` literales (Render suele guardar el valor en una línea).

Pruebas:

- `database.module.spec.ts` cubre las tres ramas y la normalización: 11 tests.
- Backend completo: 10 suites / 42 tests, exit 0; `nest build` exit 0.
- MariaDB local sin TLS (`DB_SSL=DISABLED`): `/api/v1/health` 200 `database: ok`; `/api/v1/teams` 200 con 3 equipos.
- MariaDB local con `DB_SSL=REQUIRED` y sin CA: se registró el aviso esperado y se comprobó que no contenía host ni contraseña.

En Render, `DB_SSL_CA` se guardó con **Save only** usando el PEM público de la CA (25 líneas verificadas, sin desplegar). El despliegue manual del backend (`dep-dch668uk1f9s739dfb90`, `02615c3`) quedó `Live` en 1m 16s: `/api/v1/health` 200 con `database: ok` y `environment: production`; `/api/v1/teams` 200; los logs no muestran el aviso de SSL sin validar ni errores.

### 18.6 Plan gratuito de Render (investigación de solo lectura)

| Tema | Dato | Fuente |
| --- | --- | --- |
| Horas gratuitas | 750 horas de instancia Free por workspace y mes natural; no se acumulan | https://render.com/docs/free#monthly-usage-limits |
| Reparto | Son del workspace: las consumen todos los servicios web Free mientras están encendidos; los apagados no consumen | https://render.com/docs/free#monthly-usage-limits |
| Apagado por inactividad | Tras 15 minutos sin tráfico entrante (HTTP o WebSocket); el siguiente acceso tarda alrededor de 1 minuto | https://render.com/docs/free#spinning-down-on-idle |
| Al agotar las horas | Render suspende todos los servicios web Free del workspace hasta el día 1 del mes siguiente | https://render.com/docs/free#monthly-usage-limits |
| SMTP | Los servicios web Free no pueden enviar por los puertos 25, 465 ni 587; el 25 está bloqueado en todos los servicios | https://render.com/docs/free#other-limitations |
| Plan de pago mínimo | `0.5c-512mb` (antiguo Starter): 7 $/mes, 512 MB de RAM | https://render.com/pricing#compute |

Viabilidad:

- Un mes de 31 días son 744 horas; 750 horas alcanzan para **un** servicio encendido todo el mes, no para dos (≈1.488 horas).
- Un ping cada 10 minutos mantiene el servicio despierto, pero consume horas aunque no haya usuarios; con dos servicios el cupo se agota a mitad de mes y Render suspende ambos.
- Recomendación: no configurar ping doble. Si se quiere eliminar el arranque en frío que afecta al SSR, pasar solo el backend a `0.5c-512mb` (7 $/mes) y dejar el frontend en Free; el bloqueo SMTP también desaparece al usar un plan de pago.
- Alternativa sin coste para el correo: proveedor por API HTTPS (el correo sigue aplazado y sin cambios en este bloque). No se configuró ningún ping.

### 18.7 Verificación literal y cierre

```text
frontend: npm test                                  -> 89/89, exit 0
frontend: npm run build                             -> exit 0
backend:  npm test                                  -> 10 suites / 42 tests, exit 0
backend:  npm run build (nest build)                -> exit 0
e2e Fase A / Fase B                                 -> 50/50 y 50/50, exit 0
local sin TLS: /api/v1/health                       -> 200 {"database":"ok"}
local sin TLS: /api/v1/teams                        -> 200, 3 equipos
local REQUIRED sin CA: aviso de DB_SSL_CA           -> sin host ni contraseña
producción: /api/v1/health                          -> 200 database ok (production)
producción: /api/v1/teams                           -> 200
producción: rutas SSR comprobadas                   -> 10/10 con 200
```

Estado final: `master` en `02615c3`, backend desplegado en `02615c3` y frontend en `22e57cb`; Auto-Deploy `Off` en ambos servicios; sin rollback. Pendientes: registrar la 006 en `schema_migrations`, subir los dos PNG de patrocinadores, decidir el futuro de `Admin 2` y ejecutar el Bloque I (rotación de la contraseña de Aiven y borrado de `backend/.env.aiven` y `backend/certs/`), que requiere esperar la confirmación del usuario.

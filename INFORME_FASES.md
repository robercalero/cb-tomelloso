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

Alcance: CORS, autorización, `render.yaml`, cabeceras, webhook de Stripe, rate limiting, secretos JWT y smoke test. Sin push, sin deploy y sin iniciar la Fase 4. No se ha vuelto a conectar a Aiven y no se ha tocado `database.module.ts`.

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
- Se documentan dos variables no secretas de la Fase 2B: `DB_TIMEZONE="Z"` y `TZ=UTC`. **`DB_TIMEZONE` no la consume el código actual**; queda documentada para una futura configuración horaria y no altera la conexión. `TZ=UTC` fija el proceso Node en UTC, igual que Render.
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

- **Sin push y sin deploy.** La Fase 4 no se ha iniciado.
- **Rotar la contraseña de Aiven**, actualizarla en Render y **borrar `backend/.env.aiven` y `backend/certs/`** después de la rotación. No se ha impreso su contenido.
- `DB_TIMEZONE` está documentada en `render.yaml` pero el código no la consume; no se ha modificado la conexión.
- Discrepancia de versión: el backend usa `helmet` 8.2.0, no 7.2.0. No se cambió en esta fase.
- Pendiente en producción tras el deploy: comprobar CORS real, cabeceras en las URLs de Render y un webhook de Stripe real.
- Pendiente en MySQL 8.4: repetir las suites e2e con `mysql:8.4.13`.

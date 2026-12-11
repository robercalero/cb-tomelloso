# Migraciones de Base de Datos — CB Tomelloso

Este directorio contiene las migraciones SQL para MySQL 8.4 (Aiven Cloud) y el runner de aplicación. Las migraciones son **SQL manual**, no TypeORM `synchronize` ni `migration:run`.

## Estado real de producción (2026-12-10)

Datos aportados por el responsable del proyecto tras consultar Aiven en solo lectura:

| Dato | Valor real |
|---|---|
| Motor | MySQL **8.4.13** |
| `orders.tracking_number` | Existe (`varchar(100) NULL`) |
| `matches.is_active` | **No existe** |
| `contact_messages.is_active` | **No existe** |
| Tabla `media` | Existe (collation sin confirmar) |
| `teams.category` | ENUM que empieza por `Senior Autonómica`, `Senior Zonal`, `Júnior`, ... (Junior U19 sin confirmar) |
| `members.member_type` | `ENUM('adulto','juvenil','familia','honorario')`; faltan `infantil` y `protector` |
| Índices de `orders` | `PRIMARY`, `order_number` (único), `idx_orders_user`, `idx_orders_status`, `idx_orders_stripe_session` (**NO único**); falta el único de `stripe_session_id` |
| `sql_mode` global | Empieza por `REAL_AS_FLOAT,PIPES_AS_CONCAT,ANSI_QUOTES,...` (valor completo pendiente) |
| `time_zone` | `SYSTEM` |
| `collation_server` | `utf8mb4_0900_ai_ci` |

> El estado de Aiven no se puede verificar desde el entorno de desarrollo. Cualquier dato de esta tabla debe confirmarse con `check-schema` antes de desplegar.

## Orden obligatorio (no invertir)

1. **Backup de Aiven.** Desde la consola de Aiven o con `mysqldump` (SSL obligatorio). Verifica que el fichero se genera y que se puede restaurar en un entorno de staging. No sigas sin backup.
2. **Dry-run del runner.** No escribe nada; muestra pendientes y preflight (duplicados, ENUM, columnas).
3. **Aplicar migraciones** en orden numérico con el runner.
4. **Comprobar el esquema** con `check-schema`. Debe salir con código 0 y sin `FAIL`.
5. **Solo entonces desplegar** (push a `main` → Render).

> **ADVERTENCIA:** desplegar antes de migrar rompe `/matches` y `/contact`.
> - `/matches` consulta `matches.is_active`, que no existe en Aiven.
> - `/contact` consulta `contact_messages.is_active`, que no existe en Aiven.
> - Los pedidos de la tienda también fallan si falta `orders.tracking_number` (en Aiven ya existe).
> - Crear/editar socios con `infantil` o `protector` falla mientras no se aplique `004`.
> - Crear/editar equipos con `Junior U19` falla mientras no se aplique `002`.

## Runner

```bash
# Estado (solo lectura)
node database/migrate.js --status

# Preflight sin escribir nada
node database/migrate.js --dry-run

# Aplicar pendientes (local)
node database/migrate.js --apply

# Aplicar pendientes en Aiven (requiere las dos guardas)
# ALLOW_AIVEN=true en el entorno
node database/migrate.js --apply --allow-remote
```

El runner:

- Crea la tabla `schema_migrations` (`version`, `name`, `checksum`, `applied_at`, `applied_by`, `execution_ms`).
- No se conecta a Aiven sin `--allow-remote`.
- Para `--apply` o `--baseline` en remoto exige además `ALLOW_AIVEN=true`.
- Ejecuta un **preflight** antes de cada migración y una **verificación posterior**. Si falla, no marca la migración como aplicada.
- Omite `001` en remoto (es solo local).
- No aplica `005` salvo que se pase `--include-optional`.
- Detecta duplicados de `stripe_session_id` y aborta con la consulta de localización.

## Baseline

El baseline marca una migración como aplicada **sin ejecutar SQL**. Solo se permite con confirmación explícita:

```bash
node database/migrate.js --baseline=002,004 --confirm-baseline
```

Reglas:

- **`003` nunca se baselinea.** Está parcialmente aplicada en Aiven y debe completarse con el runner idempotente.
- **`001` nunca se baselinea en remoto.** Es solo local y contiene un hash placeholder.
- No se baselinea nada que no haya confirmado el responsable del proyecto.
- Después de un baseline, ejecuta `check-schema` para verificar el esquema real. El baseline no demuestra que el SQL se haya aplicado.

## Migraciones disponibles

| Archivo | Descripción | Estado en Aiven |
|---|---|---|
| `001_create_admin_user.sql` | Admin inicial local con hash placeholder. **No aplicar en Aiven.** | Solo local |
| `002_add_junior_u19_category.sql` | Añade `Junior U19` al ENUM `teams.category` conservando el resto. Idempotente. | **Pendiente / sin confirmar** |
| `003_add_soft_delete_and_media.sql` | Añade `is_active` en `matches` y `contact_messages`, `tracking_number` si falta, `uq_orders_stripe_session` si no hay duplicados y tabla `media`. Idempotente y compatible con MySQL 8.4. | **Parcial**: `tracking_number` y `media` existen; faltan `is_active` y el índice único |
| `004_add_member_types.sql` | Añade `infantil` y `protector` al ENUM `members.member_type` conservando el resto. Idempotente. | **Pendiente** |
| `005_convert_media_collation.sql` | **Opcional.** Convierte `media` a `utf8mb4_unicode_ci` solo si procede. Down en `005_convert_media_collation.down.sql`. | **Propuesta, no aplicar sin revisar** |

### 002 — Junior U19

El script lee `information_schema.COLUMNS.COLUMN_TYPE` y solo añade `'Junior U19'` si falta. Conserva los valores existentes, su orden, el `DEFAULT` y la nulabilidad. Por eso es seguro aunque el ENUM de Aiven contenga valores que no aparecen en `schema.sql`.

Verificación:

```bash
node database/check-schema.js --allow-remote
```

Debe mostrar `[PASS] teams.category: contiene Junior U19`.

### 003 — Parcial en Aiven

La versión anterior usaba `ADD COLUMN IF NOT EXISTS`, sintaxis que **MySQL 8.4 no admite**. La versión actual:

- Comprueba cada columna en `information_schema` y ejecuta `ALTER TABLE ... ADD COLUMN` solo si falta.
- No usa `IF NOT EXISTS` en `ALTER TABLE`.
- Antes del índice único ejecuta la consulta de duplicados. El runner aborta si encuentra alguno.
- Crea `media` con `CREATE TABLE IF NOT EXISTS`.
- **No elimina** `idx_orders_stripe_session` (no único). Su retirada es un paso separado y opcional:

```sql
-- Solo después de confirmar que uq_orders_stripe_session existe y es UNIQUE
ALTER TABLE `orders` DROP INDEX `idx_orders_stripe_session`;
```

Antes de ejecutarlo, comprueba con `SHOW INDEX FROM orders;`. No se ejecuta automáticamente.

> **Ventana de ejecución:** el `ALTER TABLE ... ADD UNIQUE` bloquea la tabla mientras construye el índice. Ejecuta la migración con la tienda en mantenimiento o con poco tráfico. Si entre el preflight y el `ALTER` se inserta un duplicado, MySQL rechaza el índice y el runner **no marca** 003 como aplicada; resuelve el duplicado y repite. El índice único permite varios `NULL` (pedidos sin sesión de Stripe), que es el comportamiento deseado.

### 004 — Tipos de socio

El script lee el ENUM actual y añade solo los valores que falten (`infantil`, `protector`), conservando el resto y el `DEFAULT`. Es seguro ejecutarlo dos veces.

Verificación:

```bash
node database/check-schema.js --allow-remote
```

Debe mostrar `[PASS] members.member_type: contiene infantil y protector`.

### 005 — Collation de media (opcional)

`media` se creó en producción sin `COLLATE` explícito. Con `collation_server=utf8mb4_0900_ai_ci`, es posible que quedara en `utf8mb4_0900_ai_ci` mientras el resto de tablas usa `utf8mb4_unicode_ci`.

`check-schema` muestra todas las tablas y columnas cuya collation no sea `utf8mb4_unicode_ci`. Si `media` aparece, evalúa la migración 005. No se aplica por defecto:

```bash
node database/migrate.js --apply --allow-remote --include-optional
```

El `down` revierte a `utf8mb4_0900_ai_ci` (default de MySQL 8.4). Si la collation original era otra, ajústalo antes de ejecutarlo. El `down` no es válido en MariaDB.

## `sql_mode` de Aiven

Aiven tiene activos, entre otros, `REAL_AS_FLOAT`, `PIPES_AS_CONCAT` y `ANSI_QUOTES`. Consecuencias:

- Las cadenas SQL deben usar **comillas simples**.
- Los identificadores deben usar **backticks**.
- `||` significa concatenación, no `OR`.

Auditoría de SQL crudo (migraciones, `media.service.ts`, seeds, `query()` y `createQueryBuilder` con cadenas):

- No hay ningún `||` en SQL ejecutable.
- No hay literales SQL con comillas dobles.
- `database/archive/schema_postgres.sql` usa comillas dobles, pero es un archivo PostgreSQL archivado y no se ejecuta contra MySQL.
- `database/migrations/001_create_admin_user.sql:12` contiene comillas dobles solo dentro de un comentario de shell, no en SQL.
- `backend/src/shop/products/products.service.ts:43` usa una cadena JavaScript con comillas dobles para envolver SQL, pero los literales internos (`'!'`, `'$'`) usan comillas simples. El valor `sTag` es un parámetro vinculado, no SQL.

## Comprobación rápida

```bash
node database/check-schema.js
node database/check-schema.js --duplicates
node database/check-schema.js --json
node database/check-schema.js --strict-collation
```

`--strict-collation` convierte las diferencias de collation en `FAIL`. Por defecto son `WARN` para no bloquear el despliegue por la collation de `media` antes de decidir la 005.

## Notas

- Las migraciones se ejecutan directamente en MySQL, NO mediante TypeORM `synchronize`.
- `DB_SYNC=false` y `NODE_ENV=production` están configurados en `render.yaml`; no se debe activar `synchronize` en producción.
- No commitees credenciales. Usa variables de entorno o `backend/.env` local.
- El estado de Aiven debe confirmarse con `check-schema`; este documento no sustituye esa comprobación.

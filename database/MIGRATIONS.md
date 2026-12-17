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

# Información del servidor (solo lectura; no imprime host ni password)
node database/check-schema.js --server-info --allow-remote
```

Con `--allow-remote`, ambos scripts cargan `backend/.env.aiven` (ignorado por Git). Las salidas **enmascaran el host remoto** y nunca imprimen la password; los errores de conexión también se sanean antes de mostrarse.

El runner:

- Crea la tabla `schema_migrations` (`version`, `name`, `checksum`, `applied_at`, `applied_by`, `execution_ms`).
- No se conecta a Aiven sin `--allow-remote`.
- Para `--apply` o `--baseline` en remoto exige además `ALLOW_AIVEN=true`.
- Ejecuta un **preflight** antes de cada migración y una **verificación posterior**. Si falla, no marca la migración como aplicada.
- Omite `001` en remoto (es solo local).
- No aplica `005` salvo que se pase `--include-optional`.
- Detecta duplicados de `stripe_session_id` y aborta con la consulta de localización.

## Checksums de migraciones

`schema_migrations.checksum` guarda el SHA-256 del SQL de cada migración.

- **Migraciones nuevas:** se registra el hash del texto normalizado a **LF y sin BOM**.
- **Comparación con un checksum ya registrado:** se aceptan tres variantes del archivo actual:
  1. bytes tal cual se leen (sin transformar);
  2. texto normalizado a LF y sin BOM;
  3. texto normalizado a CRLF y sin BOM.
- **Resultado de la comparación:**
  - `exacto` → `checksum OK`.
  - `saltos-de-linea` → `checksum OK (solo saltos de línea)`; no es un aviso. Solo cambió el fin de línea (CRLF ↔ LF, habitual en Windows con `core.autocrlf=true`).
  - `contenido-distinto` → `CHECKSUM DISTINTO (contenido distinto)` y aviso en `--apply` y `--dry-run`. El SQL cambió de verdad: revísalo. El runner no reaplica una migración ya registrada.
- Un cambio real de contenido (texto distinto, aunque solo sea un carácter o una línea) no coincide con ninguna de las tres variantes y siempre avisa.
- `.gitattributes` fija `*.sql text eol=lf` para que los `.sql` se hagan checkout con LF en cualquier sistema.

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

## Permisos MySQL necesarios

El runner no necesita `SUPER`, `DROP`, `DELETE` ni `UPDATE`. Con un usuario restringido, el mínimo sobre la base de datos de destino es:

| Permiso | Para qué |
|---|---|
| `SELECT` | Leer `information_schema` y comprobar columnas, ENUM, índices y duplicados |
| `ALTER` | Añadir columnas y modificar los ENUM de `teams` y `members` |
| `CREATE` | Crear `schema_migrations` y la tabla `media` |
| `INDEX` | Crear `uq_orders_stripe_session` |
| `INSERT` | Registrar cada migración aplicada en `schema_migrations` |

`check-schema` solo necesita `SELECT`. El usuario `avnadmin` de Aiven suele tener `ALL PRIVILEGES` sobre la base del servicio; si se usa un usuario restringido, concede el conjunto anterior. Para comprobarlo (solo lectura): `SHOW GRANTS FOR CURRENT_USER();`.

## Credenciales de Aiven

El flujo local sigue leyendo `backend/.env`. Las credenciales de producción **no** se guardan ahí:

- Guárdalas en `backend/.env.aiven` (ignorado por Git) con `DB_HOST`, `DB_PORT`, `DB_USERNAME`, `DB_PASSWORD`, `DB_NAME` y `DB_SSL=REQUIRED`.
- Ese fichero **solo** se carga cuando se pasa `--allow-remote`. Sin esa bandera, el flujo local no lo toca.
- Con `--allow-remote`, si no existe el fichero ni hay variables `DB_*` de Aiven exportadas en el entorno, el script aborta con código 2 en vez de usar por error las credenciales locales.
- Si el handshake falla con `self-signed certificate in certificate chain`, añade `DB_SSL_CA` con la ruta al `ca.pem` de Aiven. Puede ser absoluta o **relativa a `backend/`**: el ejemplo correcto es `DB_SSL_CA=certs/aiven-ca.pem`, **no** `backend/certs/aiven-ca.pem`. Es opcional y **solo la usan el runner y `check-schema`**; la aplicación sigue con `ssl: {}`. Si la ruta no existe, el script aborta con código 2.
- Host y contraseña se enmascaran en todas las salidas, incluidos los errores.
- Bórralo al terminar y rota la contraseña en Aiven.

## Cómo interpretar `check-schema`

- `PASS`: el esquema cumple lo que espera el código.
- `FAIL`: bloquea el despliegue; el script sale con código 1.
- `WARN`: no bloquea (código 0), pero exige revisión. En `collations`:
  - En MariaDB las columnas `JSON` (`news.media`, `products.images`, `products.sizes`, `products.colors`, `products.tags`) aparecen como `longtext utf8mb4_bin`. Es normal; en MySQL 8.4 `JSON` no tiene collation.
  - Si el aviso nombra la tabla `media` con `utf8mb4_0900_ai_ci` u otra collation, decide si aplicar la 005 opcional. No se aplica sola.
  - `--strict-collation` convierte estos avisos en `FAIL` para usarlo como gate estricto.
- `INFO`: nunca bloquea. `schema_migrations: no existe` significa que el runner aún no ha aplicado nada; se crea en el primer `--apply`.

## Migraciones disponibles

| Archivo | Descripción | Estado en Aiven |
|---|---|---|
| `001_create_admin_user.sql` | Admin inicial local con hash placeholder. **No aplicar en Aiven.** | Solo local |
| `002_add_junior_u19_category.sql` | Añade `Junior U19` al ENUM `teams.category` conservando el resto. Idempotente. | **Aplicada** el 2026-12-11 (no-op: el valor ya existía) |
| `003_add_soft_delete_and_media.sql` | Añade `is_active` en `matches` y `contact_messages`, `tracking_number` si falta, `uq_orders_stripe_session` si no hay duplicados y tabla `media`. Idempotente y compatible con MySQL 8.4. | **Aplicada por el runner** el 2026-12-11 |
| `004_add_member_types.sql` | Añade `infantil` y `protector` al ENUM `members.member_type` conservando el resto. Idempotente. | **Aplicada** el 2026-12-11 |
| `005_convert_media_collation.sql` | **Opcional.** Convierte `media` a `utf8mb4_unicode_ci` solo si procede. Down en `005_convert_media_collation.down.sql`. | **Propuesta, no aplicar sin revisar** |
| `006_widen_cart_size.sql` | Amplía `cart_items.size` y `order_items.size` de `VARCHAR(10)` a `VARCHAR(50)`. Idempotente. | **Columnas ya en `varchar(50)` en Aiven (2026-12-14); NO registrada en `schema_migrations`** |

### 002 — Junior U19

El script lee `information_schema.COLUMNS.COLUMN_TYPE` y solo añade `'Junior U19'` si falta. Conserva los valores existentes, su orden, el `DEFAULT` y la nulabilidad. Por eso es seguro aunque el ENUM de Aiven contenga valores que no aparecen en `schema.sql`.

Verificación:

```bash
node database/check-schema.js --allow-remote
```

Debe mostrar `[PASS] teams.category: contiene Junior U19`.

### 003 — Aplicada en Aiven (2026-12-11)

Aplicada con el runner (739 ms). La versión anterior usaba `ADD COLUMN IF NOT EXISTS`, sintaxis que **MySQL 8.4 no admite**. La versión actual:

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

### 004 — Tipos de socio (aplicada)

Aplicada con el runner (168 ms) el 2026-12-11. El script lee el ENUM actual y añade solo los valores que falten (`infantil`, `protector`), conservando el resto y el `DEFAULT`. Es seguro ejecutarlo dos veces.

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

### 006 — Tallas largas en carrito y pedidos

Las etiquetas del catálogo pueden superar 10 caracteres: `Talla única` (11) y `T7 (Oficial)` (12). `cart_items.size` y `order_items.size` eran `VARCHAR(10)`, así que añadir la pulsera o el balón al carrito devolvía:

```text
Data too long for column 'size' at row 1
ER_DATA_TOO_LONG (1406)
```

La migración comprueba `CHARACTER_MAXIMUM_LENGTH` y ejecuta `ALTER TABLE ... MODIFY COLUMN ... VARCHAR(50)` solo si la columna es más corta. Es idempotente y no trunca datos. Los DTO `AddToCartDto` y `CreateOrderDto` limitan `size`/`color` a 50 para devolver **400** en vez de **500**.

Estado real en Aiven (comprobado en solo lectura el 2026-12-15):

- `cart_items.size` y `order_items.size` ya son `varchar(50)`.
- `schema_migrations` solo contiene 002, 003 y 004: la 006 **no está registrada**, porque el `ALTER` se ejecutó a mano el 2026-12-14.
- Consecuencia: `node database/migrate.js --status --allow-remote` la muestra como `PENDIENTE` y `--dry-run` la lista, aunque al aplicarla sería un no-op que solo escribiría la fila de registro.

Registro pendiente (requiere autorización; no ejecutado):

```bash
ALLOW_AIVEN=true node database/migrate.js --apply --allow-remote
```

Al ser idempotente, el `ALTER` no cambia nada y solo inserta la fila `006` en `schema_migrations`.

Verificación:

```bash
node database/check-schema.js --allow-remote
```

Y en la aplicación: añadir al carrito un producto con talla `Talla única`, completar el checkout y comprobar que `order_items.size` conserva el valor.

## Reversión manual (documentada, NO ejecutada)

Solo para revertir 003/004 sin restaurar el backup completo. Si hay duda, restaura el dump: es la vía segura.

> **Advertencia:** revertir el esquema mientras el código nuevo sigue desplegado rompe `/matches`, `/contact` y la edición de socios con `infantil`/`protector`. Revisa también `schema_migrations`.

### SQL inverso de 003

```sql
-- 003 creó en Aiven solo estas tres cosas. NO elimines tracking_number ni media:
-- ya existían antes de 003.
ALTER TABLE `matches` DROP COLUMN `is_active`;
ALTER TABLE `contact_messages` DROP COLUMN `is_active`;
ALTER TABLE `orders` DROP INDEX `uq_orders_stripe_session`;
```

- No se toca `idx_orders_stripe_session`.
- Si quieres que el runner vuelva a aplicar 003, elimina su fila de control:

```sql
DELETE FROM `schema_migrations` WHERE `version` = '003';
```

### SQL inverso de 004

Primero comprueba si hay socios con los valores nuevos:

```sql
SELECT COUNT(*) AS nuevos
FROM `members`
WHERE `member_type` IN ('infantil', 'protector');
```

Si el resultado es `0`, puedes revertir el ENUM:

```sql
ALTER TABLE `members`
  MODIFY COLUMN `member_type`
    ENUM('adulto','juvenil','familia','honorario')
    COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'adulto';
```

Si hay filas con `infantil` o `protector`, el `ALTER` fallará o truncará datos en modo estricto. Decide antes con el club; por ejemplo, reasignarlas (esto **pierde** la información del tipo nuevo):

```sql
-- Solo con confirmación expresa del club:
UPDATE `members`
SET `member_type` = 'adulto'
WHERE `member_type` IN ('infantil', 'protector');
```

Después, si vas a reaplicar 004 con el runner:

```sql
DELETE FROM `schema_migrations` WHERE `version` = '004';
```

No se documenta inverso de 002: fue un no-op y quitar `Junior U19` podría romper equipos que ya lo usen.

## Restauración del backup

Backup verificado el 2026-12-11 (43,31 MiB, SHA-256 `d8e1b44c24f85eced36cd2341000fb8d67a893ec7307928f87742634548d34f3`), tomado **antes** de aplicar 002/003/004. Restaurarlo devuelve el esquema previo a esas migraciones.

1. Comprueba el SHA-256 y que existe una copia en un segundo sitio.
2. Haz un backup nuevo del estado actual antes de restaurar.
3. Pon la aplicación en mantenimiento.
4. Importa con un cliente MySQL 8.x y SSL con CA (no uses el dump adaptado a MariaDB).

**Método recomendado: script Node (independiente de la codificación de PowerShell).**

```powershell
# Base local o staging cuyo nombre termine en _test
node database/restore-backup.js `
  --file="C:\Backups\cbtomelloso\cbtomelloso_aiven_20261211_140511.sql" `
  --database=cbtomelloso_restore_test
```

El script lee las credenciales de `backend/.env`, abre una tubería binaria hacia `mysql --default-character-set=utf8mb4` y no interpreta el SQL, por lo que los ENUM acentuados llegan intactos. Guardas: exige que el destino termine en `_test` (salvo `--allow-non-test`), rechaza dumps con `USE`/`CREATE DATABASE` y nunca imprime host, usuario ni contraseña.

**Alternativa con el cliente mysql y `source` (también independiente de la consola).**

```powershell
$env:MYSQL_PWD = '<password>'
& 'C:\Program Files\MySQL\MySQL Workbench 8.0 CE\mysql.exe' `
  --host=<DB_HOST> --port=<DB_PORT> --user=<DB_USER> `
  --ssl-mode=VERIFY_IDENTITY --ssl-ca=<ruta>/aiven-ca.pem `
  --default-character-set=utf8mb4 `
  --execute="source C:/Backups/cbtomelloso/cbtomelloso_aiven_20261211_140511.sql" `
  cbtomelloso
Remove-Item Env:MYSQL_PWD
```

`source` lo ejecuta el propio cliente mysql leyendo el archivo en bytes; no interviene la canalización de PowerShell. Usa barras normales en la ruta para evitar problemas de escape.

> **Nunca uses `Get-Content ... | mysql`.** PowerShell 5.1 interpreta un archivo UTF-8 sin BOM como ANSI y corrompe los acentos (`Júnior` → `JÃºnior`), lo que provoca `Data truncated` al insertar en ENUM. Es el mismo problema que apareció al importar `database/schema.sql` en la Fase B.

Prueba realizada el 2026-12-12 con `cbtomelloso_aiven_20261211_140511.sql` (SHA-256 `d8e1b44c…34f3`): restauración en `cbtomelloso_restore_test`, 17 tablas, ENUM de `teams.category` con `Júnior`, `Alevín` y `Benjamín` conservados byte a byte, y round-trip de los tres valores. La base temporal se eliminó al terminar; `cbtomelloso` local no se tocó.

- El dump incluye `DROP TABLE IF EXISTS` de las 17 tablas y `SET FOREIGN_KEY_CHECKS=0`; es **destructivo** sobre esas tablas.
- No incluye `CREATE DATABASE` ni `USE`, por eso se indica `cbtomelloso` como argumento.
- `schema_migrations` no estaba en el backup. Tras restaurar, el runner la recreará:
  1. `npm run db:status -- --allow-remote`
  2. `npm run db:migrate -- --allow-remote` (reaplica 002-004; 001 se omite en remoto; 005 sigue opcional)
  3. `npm run db:check -- --allow-remote`
- Verifica recuentos y prueba `/matches`, `/contact`, tienda y login antes de quitar el mantenimiento.

## `sql_mode` de Aiven

Valor completo confirmado el 2026-12-11:

```text
REAL_AS_FLOAT,PIPES_AS_CONCAT,ANSI_QUOTES,IGNORE_SPACE,ONLY_FULL_GROUP_BY,ANSI,STRICT_ALL_TABLES,NO_ZERO_IN_DATE,NO_ZERO_DATE,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION
```

Consecuencias:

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

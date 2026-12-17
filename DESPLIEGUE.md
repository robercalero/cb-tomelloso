# Despliegue — CB Tomelloso

- **Fecha:** 2026-12-12 (actualizado 2026-12-13 tras corregir el panel)
- **Rama de trabajo:** `chore/audit-hardening`
- **Servicios:** `cb-tomelloso-api` (NestJS) y `cb-tomelloso-web` (Angular SSR)
- **Rama que despliega Render:** `master`, en ambos servicios. **Auto-Deploy: Off** desde el 2026-12-13.
- **Estado:** panel de Render revisado y corregido. **No se ha hecho push ni se ha desplegado código nuevo**; los dos despliegues del 2026-12-13 solo reaplicaron los health checks sobre los commits que ya estaban en `master`.

> **Fuente de verdad:** el panel de Render. `render.yaml` queda como **documentación** del estado deseado y **no** se conecta como Blueprint. Cualquier cambio real se hace en el panel. Las diferencias y el estado actual están en la sección 7.

---

## 1. Checklist antes de desplegar

### 1.1 Código y pruebas

- [ ] Rama correcta y `git status` limpio.
- [ ] Backend: `npm test` (31/31) y `npm run build` en verde.
- [ ] Frontend: `npm test` (75/75) y `npm run build` en verde.
- [ ] e2e: `npm run test:e2e` (49/49) con `synchronize` y fase B sin `synchronize` (49/49).
- [ ] `npm run db:status` sin migraciones pendientes (o migraciones revisadas en `--dry-run`).
- [ ] Copia de seguridad reciente de la base de datos.
- [ ] Ningún secreto nuevo en el repositorio.

### 1.2 Variables de entorno del backend

Solo nombres y tipo. Los valores reales se introducen en el panel de Render, nunca en el repositorio.

| Variable | Tipo | Obligatoria | Nota |
| --- | --- | --- | --- |
| `NODE_ENV` | texto | Sí | `production` |
| `PORT` | número | No | Render lo inyecta; el dashboard tiene `3000` |
| `API_PREFIX` | texto | Sí | `api/v1` |
| `DB_HOST` | texto | Sí | host de Aiven |
| `DB_PORT` | número | Sí | puerto de Aiven |
| `DB_USERNAME` | texto | Sí | usuario de Aiven |
| `DB_PASSWORD` | secreto | Sí | contraseña de Aiven |
| `DB_NAME` | texto | Sí | `cbtomelloso` |
| `DB_SSL` | texto | Sí | `REQUIRED` en Aiven |
| `DB_SYNC` | texto | Sí | `false` |
| `DB_LOGGING` | texto | Sí | `false` |
| `DB_TIMEZONE` | texto | No | opcional; si se define se pasa a mysql2 |
| `TZ` | texto | No | `UTC` recomendado |
| `JWT_SECRET` | secreto | Sí | ver sección 2 |
| `JWT_EXPIRES_IN` | texto | Sí | `15m` |
| `JWT_REFRESH_SECRET` | secreto | Sí | distinto de `JWT_SECRET` |
| `JWT_REFRESH_EXPIRES_IN` | texto | Sí | `7d` |
| `CORS_ORIGIN` | texto | Sí | URL pública del frontend |
| `FRONTEND_URL` | texto | Sí | URL pública del frontend |
| `BASE_URL` | texto | Sí | URL pública del API |
| `MEDIA_PROXY_ALLOWED_DOMAINS` | texto | No | si falta, el código usa `.fna.fbcdn.net,.fbcdn.net,placehold.co` |
| `THROTTLE_TTL` | número | Sí | `60000` |
| `THROTTLE_LIMIT` | número | Sí | `60` |
| `STRIPE_SECRET_KEY` | secreto | Sí | `sk_test_` en pruebas, `sk_live_` en producción real |
| `STRIPE_WEBHOOK_SECRET` | secreto | Sí | prefijo `whsec_` |
| `MAIL_HOST` | texto | Sí | `smtp.gmail.com` |
| `MAIL_PORT` | número | Sí | `587` |
| `MAIL_USER` | secreto | Sí | cuenta SMTP |
| `MAIL_PASS` | secreto | Sí | contraseña de aplicación SMTP |
| `MAIL_FROM` | texto | Sí | remitente visible |
| `ADMIN_EMAIL` | texto | Sí | destinatario de avisos internos |

### 1.3 Variables de entorno del frontend

| Variable | Tipo | Obligatoria | Nota |
| --- | --- | --- | --- |
| `NODE_VERSION` | texto | No | recomendado `22.23.4` |
| `SSR_TIMEOUT` | número (ms) | No | por defecto **8000**; si se define, prevalece |
| `PORT` | número | No | Render lo inyecta |

No hay claves privadas en el frontend. `environment.production.ts` debe apuntar a `https://cb-tomelloso-api.onrender.com/api/v1`, nunca a `localhost`.

---

## 2. Requisitos de los secretos JWT

- `JWT_SECRET` y `JWT_REFRESH_SECRET` son **obligatorios** con `NODE_ENV=production`.
- Longitud mínima: **32 caracteres** cada uno.
- Deben ser **distintos** entre sí.
- El backend **aborta el arranque** si falta alguno, si es más corto o si son iguales. Los mensajes de error no imprimen el valor.
- Generación recomendada:

```bash
node -e "console.log(require('crypto').randomBytes(64).toString('hex'))"
```

- Rotarlos invalida los tokens emitidos; los usuarios tendrán que volver a iniciar sesión. Rotar primero el de acceso y después el de refresco, o ambos en una ventana de mantenimiento.
- Nunca reutilizar los secretos de desarrollo ni incluirlos en logs, capturas o tickets.

Verificación real ya hecha en local: válido `exit 0`; corto, iguales o ausente `exit 1` con el mensaje correspondiente.

---

## 3. `SSR_TIMEOUT`

- Valor por defecto en código: **8000 ms** (`src/ssr-timeout.ts`).
- `render.yaml` lo declara a `8000` y, desde el 2026-12-13, el panel del frontend también lo define explícitamente a `8000`.
- Si el API tarda más (arranque en frío), el SSR sirve `index.html` y la página continúa en cliente. No hay doble respuesta ni error 500.
- No confundir con el timeout del backend: solo afecta al renderizado del servidor Angular.
- Si se sube, hacerlo con medida: 8000 ya cubre el arranque en frío observado (≈30 s solo en el peor caso de API dormido, que cae a CSR).

---

## 4. Orden de despliegue

1. **Copia de seguridad de la base de datos** (ver `database/MIGRATIONS.md`). Para restaurar, usar `database/restore-backup.js` o `mysql --default-character-set=utf8mb4`; nunca `Get-Content | mysql` en PowerShell 5.1.
2. **Migraciones** (solo si hay nuevas):
   - `npm run db:status`
   - `npm run db:dry-run`
   - `npm run db:migrate` (con las guardas de `database/migrate.js`)
3. **Backend primero**: **Manual Deploy** en el panel (Auto-Deploy está en `Off`) o reactivar Auto-Deploy y hacer push a `master`.
4. Esperar a que el servicio esté **Live** y comprobar:
   - `GET https://cb-tomelloso-api.onrender.com/api/v1/health` → `200` con `status: ok` y `database: ok`.
5. **Frontend después**: **Manual Deploy** en el panel.
6. Esperar a **Live** y comprobar:
   - `GET https://cb-tomelloso.onrender.com/api/health` → `200`.
7. Ejecutar el smoke test y las comprobaciones de la sección 5.
8. **Reactivar Auto-Deploy** en ambos servicios (de `Off` a `On Commit`) solo cuando el despliegue esté verificado.

> Con Auto-Deploy en `Off`, fusionar la rama **no despliega**: hay que lanzar *Manual Deploy*. Si se reactiva antes de tiempo, el merge de la rama dispararía dos despliegues y podría adelantar el frontend al backend. El backend debe estar sano antes de desplegar el frontend para que el SSR encuentre datos.

---

## 5. Comprobaciones posteriores

### 5.1 Smoke test

```bash
node scripts/smoke-test.js https://cb-tomelloso-api.onrender.com
```

Debe dar **9/9**: `health`, `teams`, `players`, `matches`, `matches/upcoming`, `news`, `sponsors`, `shop/products` en `200`; `contact` en `401`. Sale con código distinto de 0 si algo falla.

### 5.2 Logs del backend

En Render → `cb-tomelloso-api` → **Logs**:

- Buscar `successfully started`, `DatabaseModule`, `SSL`, `ERROR`, `WARN`.
- Esperado tras el próximo deploy: arranque correcto, base inicializada y **sin** el aviso `Ignoring invalid configuration option ... acquireTimeout` (el código actual ya no pasa esa opción; el aviso viene del build desplegado).
- No deben aparecer errores de SSL, credenciales, CORS ni JWT.

### 5.3 Navegador

Con la consola abierta, revisar `/`, `/tienda`, `/equipos`, `/contacto` y `/admin/login`:

- 0 errores de consola.
- `/tienda` debe renderizar **12 tarjetas** de producto en el HTML SSR (no esqueletos).
- `/equipos` debe mostrar las pestañas y **0 esqueletos** tras la hidratación.
- Cabeceras: CSP, HSTS, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy: no-referrer`.

### 5.4 Flujos externos (requieren autorización)

- **Stripe:** si se cobra de verdad, cambiar `STRIPE_SECRET_KEY` a `sk_live_` y el webhook a producción. Probar primero en modo test.
- **SMTP:** enviar un contacto y un pedido de prueba; comprobar recepción en `ADMIN_EMAIL` y en el cliente.
- **Instagram:** importar una URL y comprobar que el proxy de medios responde.
- **CORS:** probar el frontend público contra el API público, no solo local.

---

## 6. Rollback

1. Render → servicio → **Deploys**.
2. Localizar el despliegue anterior que estaba **Live**.
3. **Rollback** y esperar a que vuelva a **Live**.
4. Repetir health check y smoke test.
5. El backend y el frontend se revierten por separado; revertir primero el frontend si el problema es visual y el backend si es de datos/API.

Limitaciones:

- Las migraciones son **forward-only** e idempotentes; no hay `down`. Si una migración rompe datos, restaurar la copia previa en una base nueva y reapuntar, no improvisar un `DROP`.
- Un rollback de código no revierte variables de entorno ni datos.
- Tras un rollback, el siguiente push a `master` volverá a desplegar la versión nueva.

---

## 7. Estado del panel de Render (revisión 2026-12-12, correcciones 2026-12-13)

### 7.1 Backend `cb-tomelloso-api`

| Punto | Panel de Render | `render.yaml` | Veredicto |
| --- | --- | --- | --- |
| Rama | `master` | no declarada | OK (documentar que es `master`, no `main`) |
| Auto-Deploy | `Off` (manual) desde 2026-12-13 | — | OK temporal: se reactiva tras verificar el despliegue |
| Plan / estado | Free / Live | `free` | OK |
| Root Directory | `backend` | `backend` | OK |
| Build Command | `npm install --include=dev && npm run build` | `npm ci && npm run build` | OK funcional; `ci` es más reproducible |
| Start Command | `npm run start:prod` (`node dist/main`) | `node dist/main` | OK |
| Health Check Path | `/api/v1/health` | `/api/v1/health` | OK (corregido 2026-12-13; el guardado lanzó un deploy del mismo commit) |
| `NODE_VERSION` | `22.23.4` | `22.23.4` | OK (añadido 2026-12-13) |
| `TZ`, `DB_TIMEZONE` | ausentes | `UTC`, `Z` | OK / opcional: no se tocan |
| `MEDIA_PROXY_ALLOWED_DOMAINS` | `.fna.fbcdn.net,.fbcdn.net,placehold.co` | mismo valor | OK (añadida 2026-12-13) |
| `MAIL_HOST`, `MAIL_PORT`, `MAIL_FROM`, `ADMIN_EMAIL` | `smtp.gmail.com`, `587`, `noreply@cbtomelloso.es`, `admin@cbtomelloso.es` | mismos valores | OK (añadidas 2026-12-13) |
| `MAIL_USER`, `MAIL_PASS` | ausentes | `sync: false` | **PENDIENTE DE ACCIÓN DEL USUARIO**: sin ellas el SMTP no se autentica y los avisos de contacto/pedido no llegan |
| `STRIPE_PUBLIC_KEY` | presente | no declarada | INFO: no la usa el backend actual (checkout por redirección) |
| `PORT` | `3000` | no declarada | INFO: Render la inyecta igualmente |
| `DB_SYNC`, `DB_SSL`, `API_PREFIX`, `CORS_ORIGIN`, `FRONTEND_URL`, `BASE_URL`, `THROTTLE_TTL`, `THROTTLE_LIMIT`, `NODE_ENV` | `false`, `REQUIRED`, `api/v1`, URLs de Render, `60000`, `60`, `production` | mismos valores | OK (verificado 2026-12-13) |
| `JWT_SECRET` / `JWT_REFRESH_SECRET` | presentes, 128 y 128 caracteres, distintos | `sync: false` | OK |
| `STRIPE_SECRET_KEY` | prefijo `sk_test_` | `sync: false` | **REVISAR** si se esperan cobros reales: está en modo test |
| `STRIPE_WEBHOOK_SECRET` | prefijo `whsec_` | `sync: false` | OK |
| Logs (última hora) | arranque 12:22:51 correcto, `DatabaseModule` 704 ms, sin errores SSL/JWT | — | OK |
| Aviso en logs | `Ignoring invalid configuration option ... acquireTimeout` | — | **REVISAR**: viene del build antiguo; el código actual ya no la pasa, desaparece al desplegar |

### 7.2 Frontend `cb-tomelloso-web`

| Punto | Panel de Render | `render.yaml` | Veredicto |
| --- | --- | --- | --- |
| Rama | `master` | no declarada | OK |
| Auto-Deploy | `Off` (manual) desde 2026-12-13 | — | OK temporal: se reactiva tras verificar el despliegue |
| Plan / estado | Free / Live | `free` | OK |
| Root Directory | vacío (raíz) | `.` | OK |
| Build Command | `npm install; npm run build` | `npm ci && npm run build` | OK funcional; `ci` es más reproducible |
| Start Command | `npm run start` (`node dist/.../server.mjs`) | `node dist/.../server.mjs` | OK |
| Health Check Path | `/api/health` | `/api/health` | OK (definido 2026-12-13; el guardado lanzó un deploy del mismo commit) |
| Variables de entorno | `NODE_VERSION=22.23.4`, `SSR_TIMEOUT=8000` | mismas | OK (añadidas 2026-12-13) |

### 7.3 Disponibilidad medida

| Endpoint | Estado | Tiempo | Nota |
| --- | --- | --- | --- |
| `GET /api/v1/health` | 200 | 32.653 s | arranque en frío del API |
| `GET /api/v1/teams` | 200 | 0.219 s | ya caliente |
| `GET /api/health` (frontend) | 200 | 13.611 s | arranque en frío del SSR |

Conclusión: ambos servicios responden, pero el plan Free se duerme. Sin ping externo, la primera visita tras inactividad tarda decenas de segundos.

### 7.4 Cambios aplicados en el panel (2026-12-13)

| Servicio | Ajuste | Antes | Después | ¿Desplegó? |
| --- | --- | --- | --- | --- |
| `cb-tomelloso-api` | Health Check Path | `/api/v1/news` | `/api/v1/health` | Sí: deploy del mismo commit, `Live` en 40,7 s |
| `cb-tomelloso-api` | Variables nuevas | ausentes | `NODE_VERSION`, `MEDIA_PROXY_ALLOWED_DOMAINS`, `ADMIN_EMAIL`, `MAIL_HOST`, `MAIL_PORT`, `MAIL_FROM` | No: `Save only` |
| `cb-tomelloso-api` | Auto-Deploy | `On Commit` | `Off` | No |
| `cb-tomelloso-web` | Health Check Path | vacío | `/api/health` | Sí: deploy del mismo commit, `Live` en 21,6 s |
| `cb-tomelloso-web` | Variables nuevas | ninguna | `NODE_VERSION=22.23.4`, `SSR_TIMEOUT=8000` | No: `Save only` |
| `cb-tomelloso-web` | Auto-Deploy | `On Commit` | `Off` | No |

No se modificaron `STRIPE_*`, `JWT_*`, `DB_*`, `TZ` ni `DB_TIMEZONE`. Las variables guardadas con `Save only` no entran en vigor hasta el próximo despliegue. `MAIL_USER` y `MAIL_PASS` quedaron sin crear: las introduce el usuario.

### 7.5 Commits desplegados (2026-12-13)

| Servicio | Commit desplegado | Rama | Estado |
| --- | --- | --- | --- |
| `cb-tomelloso-api` | `5e6c0be` (antes) → **`998fea1`** | `master` | Live |
| `cb-tomelloso-web` | `592fb32` (antes) → **`998fea1`** | `master` | Live |

La etiqueta `pre-audit-2026-12` apunta a `592fb32`, el `master` inmediatamente anterior a la fusión de `chore/audit-hardening`.

---

## 8. Ping externo (recomendado)

Configurar un monitor (UptimeRobot, cron-job.org o similar) cada **10 minutos**:

1. `https://cb-tomelloso-api.onrender.com/api/v1/health`
2. `https://cb-tomelloso.onrender.com/api/health`

Motivos:

- La ventana de suspensión por inactividad del plan Free ronda los 15 minutos; 10 minutos evita dormir el servicio.
- El ping al backend comprueba también la conexión a la base de datos.
- No usar intervalos de 1 minuto: consumen horas gratuitas y no aportan nada.

Limitaciones: si el monitor falla, vuelve el arranque en frío; tras cada deploy el primer acceso sigue siendo frío; el ping no sustituye al smoke test.

**Revisión 2026-12-16:** Render concede 750 horas Free por workspace y mes natural; un mes de 31 días son 744 h, así que solo alcanza para **un** servicio encendido de forma continua. Con dos servicios, un ping doble agotaría el cupo a mitad de mes y Render suspendería ambos hasta el día 1 siguiente. Por eso **no se ha configurado ningún ping**; la alternativa de pasar solo el backend a `0.5c-512mb` (7 $/mes) se detalla en el §15.4 y en el informe §18.6.

---

## 9. Pendientes y decisiones

| Punto | Clasificación |
| --- | --- |
| Migraciones y e2e contra MySQL 8.4 real | **PENDIENTE EN MYSQL 8.4** (solo MariaDB 12.3.2 local) |
| Pago real con Stripe (`sk_live_`) y webhook firmado en Render | **PENDIENTE EN PRODUCCIÓN** |
| Envío real de correo: Render bloquea 25/465/587 en servicios Free, así que Gmail SMTP no funciona mientras el backend siga en Free; faltan además `MAIL_USER` y `MAIL_PASS` | **APLAZADO** hasta cambiar a API HTTPS o plan de pago (§15.4) |
| Importación real de Instagram en Render | **PENDIENTE EN PRODUCCIÓN** |
| Cabeceras CSP/HSTS servidas por Render tras el próximo deploy | **PENDIENTE EN PRODUCCIÓN** |
| Rotación de la contraseña de Aiven y borrado de `backend/.env.aiven` y `backend/certs/` | **ROTACIÓN HECHA** el 2026-12-16; borrado de los archivos locales pendiente del OK final |
| `render.yaml` frente al panel | **DECIDIDO**: el panel es la fuente de verdad; `render.yaml` queda como documentación |
| Despliegue del código de `chore/audit-hardening` (Bloque H) | **HECHO** el 2026-12-13: backend y frontend en `998fea1` |
| Reactivar Auto-Deploy en ambos servicios tras verificar el despliegue | **PENDIENTE DE CONFIRMACIÓN DEL USUARIO** (sigue en `Off`) |
| SSL de BD validado con `DB_SSL_CA` en producción | **HECHO** el 2026-12-16: backend `02615c3`, health 200 |
| Registro de la migración 006 en `schema_migrations` | **HECHO**: migraciones 002, 003 y 004 registradas el 2026-12-11 y la 006 el 2026-12-16 |
| Logos `valbrokers.png` y `ayuntamiento.png` | **PENDIENTE DE ACCIÓN DEL USUARIO**: 400×400 px, PNG transparente, <100 KB |
| Ping externo cada 10 minutos | **NO CONFIGURADO**: 750 h/mes no cubren dos servicios (§15.4) |
| 40 vulnerabilidades moderadas de producción en el backend (cadena `@nestjs-modules/mailer` → `mjml`/`juice` → `css-what`) | **DOCUMENTADO**: solo hay fix con `--force` (cambio breaking) |

---

## 10. Resumen de la secuencia corta

```text
1. Backup BD
2. Migraciones (si hay)
3. Deploy backend (Manual Deploy; Auto-Deploy Off) -> /api/v1/health 200 ok/database ok
4. Deploy frontend (Manual Deploy) -> /api/health 200
5. smoke-test.js (9/9)
6. Logs sin ERROR/SSL + navegador 5 rutas sin errores
7. Rollback = Deploys -> despliegue anterior -> Rollback
8. Reactivar Auto-Deploy en ambos servicios
```

---

## 11. Pre-despliegue del 2026-12-13 (evidencias)

### 11.1 Correo vacío (`MAIL_USER`/`MAIL_PASS` sin configurar)

Backend actual arrancado en local con `NODE_ENV=production`, base local y correo vacío:

- `GET /api/v1/health` → `200`, `database: ok`, `environment: production`.
- `POST /api/v1/contact` → `201` en **76 ms**; mensaje guardado con `id: 3`.
- Confirmación de pedido (`OrdersService.confirmPayment`, mismo camino que el webhook) → **39 ms**, pedido `CBT-2026-0007` en `paid` y stock descontado.
- Los envíos fallan en segundo plano con `Missing credentials for "PLAIN"` y se registran como `WARN`, sin afectar a la respuesta. No se añadió ningún correo real.
- No fue necesario cambiar código: `ContactService` y `OrdersService` ya lanzan los envíos sin `await` y `MailService` captura el error tras 3 intentos.

### 11.2 Seeds en producción

- `database-seed.service.ts:31` y `shop-seed.service.ts:19` salen antes de tocar ningún repositorio si `NODE_ENV=production` o `SEED_ENABLED=false`.
- Prueba con base vacía `cbtomelloso_seedtest` (17 tablas, esquema copiado de la base actual): el backend arrancó en producción y **las 11 tablas comprobadas quedaron a 0** (`news`, `teams`, `players`, `matches`, `sponsors`, `gallery`, `activities`, `members`, `contact_messages`, `product_categories`, `products`). No hubo insert, update ni delete.
- `POST /api/v1/admin/seed` exige JWT de admin y además responde `403` en producción (`admin.controller.ts`).
- La base de prueba se eliminó al terminar.

### 11.3 Compatibilidad hacia atrás

Código del commit desplegado en Render (`5e6c0be`) compilado y ejecutado contra la base local con el esquema actual:

| Endpoint | Resultado |
| --- | --- |
| `GET /api/v1/health` | `200`, `database: ok` |
| `GET /api/v1/teams` | `200` (12.163 bytes) |
| `GET /api/v1/matches` | `200` (6.248 bytes) |
| `GET /api/v1/shop/products` | `200` (10.009 bytes) |
| `GET /api/v1/contact` | `401` (protegido, correcto) |
| `POST /api/v1/contact` | `201` |

Sin errores SQL. El rollback al código anterior es compatible con el esquema nuevo.

### 11.4 `css-what` (avisos moderados)

- `npm view css-what version` → **8.1.0**; versiones publicadas: … `7.0.0`, `8.0.0`, `8.1.0`.
- Los tres avisos afectan a `2.0.0 - 8.0.0`, así que el primer arreglo es **8.1.0**.
- Dependientes instalados: `css-select` y `cheerio-select` piden `css-what ^6.1.0`; `svgo` pide `^6.1.0`. **8.1.0 queda fuera del rango** de todos ellos.
- Forzarlo con `overrides` rompería el contrato de versión de la cadena de plantillas MJML. No se aplica. `npm audit fix --force` tampoco sirve: bajaría `@nestjs-modules/mailer` a `1.6.1` (breaking).
- **Riesgo aceptado y documentado:** los avisos afectan al parseo/serializado de selectores CSS; en este proyecto la cadena solo procesa plantillas MJML propias, no CSS de terceros. Se revisará cuando `mjml`/`juice` actualicen su rango.

### 11.5 Pruebas y builds (salida literal)

```text
Backend unit:  Test Suites: 8 passed, 8 total | Tests: 31 passed, 31 total | exit 0
Backend e2e:   Test Suites: 7 passed, 7 total | Tests: 49 passed, 49 total | exit 0
Frontend unit: Test Files: 16 passed | Tests: 75 passed | exit 0
Backend build: exit 0
Frontend build: exit 0 — WARNING main 537.22 kB > 500 kB (pre-existente, sin subir el presupuesto)
```

---

## 12. Despliegue del 2026-12-13 (resultados)

Todas las horas en Europe/Madrid.

### 12.1 Fusión

| Paso | Resultado |
| --- | --- |
| Push de `chore/audit-hardening` y etiqueta `pre-audit-2026-12` | Correcto |
| PR #1 → `master` | Fusionado con merge commit `d58811f` |
| Auto-Deploy backend/frontend | `Off` confirmado antes y después de la fusión |
| Despliegue automático por la fusión | **Ninguno** |

### 12.2 Backend

El primer `Manual Deploy` de `d58811f` (13:35) **falló al arrancar**:

```text
ERROR [TypeOrmModule] Unable to connect to the database. Retrying (1)...
Error: self-signed certificate in certificate chain
```

Causa: el hardening cambió el SSL de `{ rejectUnauthorized: false }` a `{}` para `DB_SSL=REQUIRED`; Aiven usa una cadena con certificado autofirmado. El servicio anterior siguió vivo en `5e6c0be` y `/api/v1/health` respondió 200 durante el incidente.

Corrección en PR #2 (`ad72943`, fusionado como `998fea1`):

- `database.module.ts` vuelve a `{ rejectUnauthorized: false }` para cualquier valor distinto de `DISABLED`.
- Dos pruebas nuevas en `database.module.spec.ts` (SSL desactivado y SSL sin verificar cadena).

Segundo `Manual Deploy` (13:39): build y arranque correctos, **Live en 1m 21s**.

| Comprobación | Resultado |
| --- | --- |
| `GET /api/v1/health` | `200`, `database: ok`, 487 ms |
| `GET /api/v1/teams` | `200` (10.665 bytes) |
| Smoke test (9 endpoints) | 9/9 OK, sin reintento |

### 12.3 Frontend

`Manual Deploy` de `998fea1` (13:41): **Live en 1m 05s**.

| Comprobación | Resultado |
| --- | --- |
| `GET /api/health` | `200` |
| CSP | `default-src 'self'`, `connect-src` con la API, `frame-ancestors 'self'` |
| HSTS / `X-Frame-Options` / `X-Content-Type-Options` / `Referrer-Policy` | Presentes |
| CORS API (`Origin` del frontend) | `204` preflight y `200` GET con `access-control-allow-origin` correcto |

### 12.4 Navegador (sin login ni cambios de datos)

Rutas abiertas: `/`, `/tienda`, `/equipos`, `/agenda`, `/galeria`, `/patrocinadores`, `/contacto`, `/legal`, `/admin/login`.

- Títulos y `h1` correctos en las nueve rutas.
- **Sin errores de consola ni de CSP** en la aplicación.
- `/tienda`: 12 productos visibles y 0 esqueletos.
- Los únicos `504` de consola son de `placehold.co` (imágenes de muestra externas de colores), no de la API.
- `/patrocinadores`: las dos imágenes de patrocinador devuelven el `index.html` (200 `text/html`) porque la base apunta a `/assets/sponsors/valbrokers.png` y `ayuntamiento.png`, archivos que no existen en el repositorio. **Dato previo, no del despliegue.**
- `/` y `/agenda`: la sección de productos destacados y la de próximos partidos se quedan con esqueletos tras la hidratación. El HTML SSR sí trae las tarjetas; el cliente reutiliza la respuesta del `TransferState` y el `effect` que apaga `loadingProducts` no vuelve a ejecutarse. **Fallo previo** (código de `8a73901`), no introducido por este despliegue; pendiente de decisión.

### 12.5 Logs

- Backend: peticiones `200` en 9–82 ms (`/shop/products/featured`, `/matches/*`, `/news/hero`, `/health`); sin `ERROR`, SQL ni SSL.
- Frontend: aviso informativo de `trustProxyHeaders` y `[SSR Timeout]` en las primeras peticiones tras el arranque en frío; después sirve SSR completo (por ejemplo `/` 126 kB y `/tienda` 78 kB con 12 productos).
- Los logs históricos de los 10 minutos posteriores al despliegue no están disponibles en el plan Free tras el reinicio del 2026-12-14 12:57; se revisaron los del despliegue y los de la hora en curso.

### 12.6 Pruebas tras la corrección SSL

```text
Backend unit:  Test Suites: 8 passed, 8 total | Tests: 33 passed, 33 total | exit 0
Backend e2e:   Test Suites: 7 passed, 7 total | Tests: 49 passed, 49 total | exit 0
Backend build: exit 0
Frontend unit: Test Files: 16 passed | Tests: 75 passed | exit 0
Frontend build: exit 0
```

---

## 13. Restablecimiento de la contraseña de un admin (2026-12-14)

Herramienta: `database/tools/reset-admin-password.js`. No guarda, imprime ni registra la contraseña ni el hash; solo muestra id, email, rol, fechas y si el refresh token es `NULL`.

### 13.1 Requisitos

- `backend/.env.aiven` con `DB_HOST`, `DB_PORT`, `DB_USERNAME`, `DB_PASSWORD` y `DB_NAME` (ignorado por git).
- `backend/certs/aiven-ca.pem` (ignorado por git). La conexión usa SSL con `rejectUnauthorized: true`.
- El script reutiliza el `bcrypt` de `backend/node_modules` y el mismo coste **12** que `UsersService`.

### 13.2 Uso contra Aiven

Desde `backend/`:

```powershell
node ..\database\tools\reset-admin-password.js
```

1. Lista los usuarios con rol `admin` (id, email, rol, fechas y refresh token `NULL`/presente). No muestra hashes.
2. Si hay más de un admin, pide el id.
3. Pide la contraseña nueva dos veces con entrada oculta. Mínimo 12 caracteres y máximo 72 bytes (límite de bcrypt).
4. Pide escribir `SI` antes de escribir.
5. Ejecuta un único `UPDATE` parametrizado en transacción: contraseña, `refresh_token = NULL` y `updated_at`. Si no afecta exactamente a 1 fila, hace rollback.

### 13.3 Verificación de solo lectura

```powershell
node ..\database\tools\reset-admin-password.js --verify
```

Muestra los admins y el estado del refresh token sin escribir nada. Sirve para confirmar que `refresh_token` quedó en `NULL` y que `updated_at` cambió.

### 13.4 Prueba local

```powershell
node database/tools/reset-admin-password.js --env backend/.env --no-ssl
node --test database/tools/reset-admin-password.test.js
```

- 7 pruebas unitarias en verde: coste 12, prefijo del hash, verificación correcta/incorrecta, sal, compatibilidad con el `bcrypt` del backend y límite de 72 bytes.
- Prueba interactiva local con un admin de prueba: `updated_at` cambió y `refresh_token` quedó en `NULL`; el admin real de desarrollo no se modificó.
- El 2026-12-14 se restableció la contraseña de la cuenta admin indicada por el usuario en producción: `refresh_token` en `NULL` y `updated_at` actualizado. La otra cuenta admin no se tocó.

### 13.5 Notas de seguridad

- El script no contiene secretos, así que no necesita una entrada nueva en `.gitignore`; `.env.aiven` y `certs/` ya están ignorados.
- `--no-ssl` es solo para la MariaDB local. Contra Aiven se usa siempre la CA con verificación.
- No se ejecutó ningún DDL ni se modificó otra tabla.

---

## 14. Bloque J — verificación de admin, Stripe, logos y GitHub (2026-12-14/15)

Bloque de comprobaciones y una única corrección autorizada. Auto-Deploy permaneció en `Off` en ambos servicios durante todo el bloque.

### 14.1 J1 — panel de administración (solo lectura)

- Inicio de sesión con la cuenta **Admin 2** y recorrido de las ocho secciones: `dashboard`, `noticias`, `partidos`, `equipos`, `tienda`, `pedidos`, `mensajes` y `socios`.
- Todas cargan con su título y encabezado correctos; sin respuestas 4xx/5xx de la API, sin errores de CORS ni de consola.
- La sesión se mantiene al recargar `/admin/pedidos`.
- Únicos `504`: imágenes externas de producto (`placehold.co`, `camisetafutboles.com`). No afectan a la API.

### 14.2 J2 — Stripe en modo prueba

Comprobaciones previas, sin cambios:

| Elemento | Resultado |
| --- | --- |
| Endpoint del código | `POST /api/v1/shop/payments/webhook`, evento `checkout.session.completed` |
| Render | `STRIPE_PUBLIC_KEY`, `STRIPE_SECRET_KEY` y `STRIPE_WEBHOOK_SECRET` existen (valores enmascarados) |
| Stripe (prueba) | Destino **CB Tomelloso** activo, URL `https://cb-tomelloso-api.onrender.com/api/v1/shop/payments/webhook`, solo `checkout.session.completed` |
| Modo | Confirmado con `cs_test_…` en la URL de checkout antes de introducir la tarjeta |
| Auto-Deploy | `Off` antes y después |

#### Fallo previo encontrado en el carrito

Al añadir la **Pulsera CB Tomelloso — Silicona** (4,99 €, stock 200) el carrito devolvía **500**:

```text
ER_DATA_TOO_LONG (1406)
Data too long for column 'size' at row 1
parámetro: 'Talla única'
```

`cart_items.size` y `order_items.size` eran `VARCHAR(10)` desde el commit `728f494` (2026-06-14), pero `Talla única` mide 11 caracteres y `T7 (Oficial)` mide 12. No se creó ningún pedido ni se cobró nada.

#### Corrección autorizada

- PR #4 `fix/cart-size-50`, fusionada con merge commit `428baf7`.
- `cart_items.size` y `order_items.size` pasan a `VARCHAR(50)` en entidades, `schema.sql` y `migrate_add_shop_tables.sql`.
- Migración idempotente `database/migrations/006_widen_cart_size.sql`, con preflight y verificación en `migrate.js`.
- `AddToCartDto`, `CreateOrderDto` y `CreateProductDto.sizes` limitan a 50 caracteres: una etiqueta demasiado larga devuelve **400**, no **500**.
- Tests: 10 suites / 37 pruebas unitarias y 7 suites / 50 pruebas e2e en verde; build correcto.

Aplicación en Aiven con SSL verificado (`backend/.env.aiven` + `backend/certs/aiven-ca.pem`), solo DDL aditivo:

```text
BEFORE cart_items.size=varchar(10) | order_items.size=varchar(10)
AFTER  cart_items.size=varchar(50) | order_items.size=varchar(50)
OK: ambas columnas admiten 50 caracteres
```

Despliegue **Manual Deploy** solo del backend sobre `428baf7`. `GET /api/v1/health` → `200 {"status":"ok","database":"ok"}`.

#### Pedido de prueba (uno solo)

| Dato | Valor |
| --- | --- |
| Pedido | `CBT-2026-0010` (id 10) |
| Producto | Pulsera CB Tomelloso — Silicona, `Talla única`, `Azul`, cantidad 1 |
| Total | 4,99 € |
| Email | `test-j2@example.com` |
| Tarjeta | `4242 4242 4242 4242` (prueba) |
| Stock | 200 → **199** al pagar → **200** al cancelar |
| Estado | `pending` → `paid` → `processing` → `cancelled` |

Evidencias:

- `POST /api/v1/shop/payments/webhook` en los logs del backend a las 12:58:37 UTC.
- `LOG [OrdersService] Pedido #10 (CBT-2026-0010) confirmado — stock deducido, estado: paid`.
- Stripe muestra **1 entrega** del evento con respuesta de 764 ms.
- Fallo de correo esperado y contenido, sin romper el pedido:

```text
WARN [MailService] Intento 1/3 falló, reintentando en 1000ms: Connection timeout
WARN [MailService] Intento 2/3 falló, reintentando en 2000ms: Connection timeout
WARN [MailService] Email confirmación pedido falló tras reintentos: Connection timeout
WARN [MailService] Email notificación admin pedido falló tras reintentos: Connection timeout
```

- Cancelación desde el panel: `Pagado → Procesando → Cancelado` (el estado `paid` no admite `cancelled` directo; `processing → cancelled` es la transición legal que repone stock).
- Verificación final: `status: cancelled`, stock **200**.

### 14.3 J3 — logos de patrocinadores (solo disco local)

- Búsqueda local sin descargas. No se encontró ningún logo válido de `valbrokers` ni `ayuntamiento`.
- Único candidato: `public/images/renovacion-patrocino.jpg` (367 KB), que no corresponde a esos patrocinadores.
- No se copió ni se commiteó nada.

### 14.4 J4 — tokens de GitHub

Inventario sin mostrar valores y revocación tras el OK del usuario:

| Elemento | Estado inicial | Acción |
| --- | --- | --- |
| PAT clásico `WebaBaloncesto` | Caducado (8-jul-2026) | Eliminado |
| Fine-grained `CbTomellosoWeb` | Caducado | Eliminado |
| Fine-grained `WebBaloncesto` | Caducado | Eliminado |
| Token OAuth de `gh` (`robercalero`) | Activo (`gist`, `read:org`, `repo`) | Revocado y sesión cerrada |
| Credencial de Git Credential Manager | Guardada para `github.com` | Eliminada |
| Helper `!gh auth git-credential` en git | Activo | Retirado; queda solo `manager` |

Se mantuvieron las autorizaciones OAuth que no son tokens de repositorio (Cursor, Visual Studio Code, GitHub iOS, OpenCode Console, GitHub Desktop, GCM, GitHub CLI, Aiven, Netlify Auth, Warp) y la GitHub App de Render.

Verificaciones:

- Remoto limpio: `https://github.com/robercalero/cb-tomelloso.git`, sin usuario ni token.
- Sin `.git-credentials`; `hosts.yml` sin token en texto plano.
- Sin coincidencias de `ghp_`, `gho_`, `ghu_`, `ghs_`, `ghr_`, `github_pat_` ni `AKIA[0-9A-Z]{16}` en archivos versionados ni en los 132 commits.
- Autenticación restaurada con el flujo del navegador: `git credential-manager github list` → `robercalero`; `push --dry-run` correcto (`428baf7..887f7a1`, sin publicar).

### 14.5 Estado final del bloque

- Backend en `428baf7`; frontend sin cambios.
- Pedido de prueba cancelado y stock restaurado.
- J4 completado: PAT y token de `gh` revocados, credencial local eliminada y acceso restaurado por navegador.
- Script de restablecimiento de contraseña y su documentación integrados en local (rama `chore/j-admin-reset`, merge `f9d653b`), **sin push**.
- Los commits locales de este bloque (script de reset, corrección de tallas y documentación del Bloque J) siguen sin publicar.
- Auto-Deploy sigue en `Off`.


---

## 15. Despliegue del 2026-12-16 - hidratación, logos y SSL de BD

### 15.1 Fusiones y despliegues manuales

| Cambio | Rama / PR | Merge | Despliegue | Resultado |
| --- | --- | --- | --- | --- |
| Esqueletos al hidratar + respaldo de logos | `fix/j-hidratacion-patrocinadores`, PR #6 | `22e57cb` (merge commit) | Frontend `dep-dch60epksfps738ke5ng`, manual | `Live` en 57,5 s |
| `DB_SSL_CA` opcional y validación TLS | `fix/db-ssl-ca`, PR #7 | `02615c3` (merge commit) | Backend `dep-dch668uk1f9s739dfb90`, manual | `Live` en 1m 16s |

Nada se publicó directamente en `master`; Auto-Deploy siguió en `Off` y no hizo falta rollback.

### 15.2 Frontend (`22e57cb`)

Verificación en producción con navegador y peticiones SSR:

| Ruta | Comprobación |
| --- | --- |
| `/` | 4 productos y 1 tarjeta de partido; 0 esqueletos de datos |
| `/agenda` | 0 esqueletos; Próximos con estado vacío; Resultados 1 tarjeta; Todos 2 |
| `/equipos` | 3 nombres de equipo |
| `/patrocinadores` | 1 tarjeta y 2 respaldos por nombre (faltan los PNG) |
| `/galeria` | Estado vacío (la API devuelve 0 elementos) |
| `/tienda` | 12 productos; 12 imágenes externas devuelven 504 (dominios de terceros) |
| `/tienda/pedido/CBT-2026-0010?email=…` | Pedido visible, 0 esqueletos |
| Detalle de producto, noticia, 404 | Render correctos |

- Las 10 rutas probadas por HTTP respondieron 200 con HTML SSR.
- En `/` quedan 4 líneas de esqueleto dentro del `@placeholder`/`@loading` de la sección de patrocinadores diferida hasta que entra en el viewport; al hacer scroll desaparecen y se muestran los respaldos por nombre. Es el comportamiento de `@defer (on viewport)`, no un esqueleto de datos atascado.
- Consola sin errores en `/` y `/agenda`. En `/tienda` solo aparecen los 504 de imágenes de terceros.
- Logs del servicio: arranque correcto, aviso de `trustProxyHeaders` de Angular y `SSR Timeout` en peticiones `HEAD` a `/tienda/pedido/...` lanzadas desde fuera (se sirvió el fallback CSR); sin errores de la aplicación.

### 15.3 Backend (`02615c3`) y SSL de la base de datos

- `DB_SSL_CA` guardada con **Save only** usando el PEM público de la CA de Aiven (25 líneas verificadas en el panel). No se modificó ninguna otra variable y no se lanzó despliegue al guardar.
- Despliegue manual `dep-dch668uk1f9s739dfb90` en `02615c3`, `Live` en 1m 16s.
- `GET /api/v1/health` → 200 `{"status":"ok","database":"ok","environment":"production"}`.
- `GET /api/v1/teams` → 200.
- Logs: sin el aviso `DB_SSL_CA no configurada` y sin `ERROR`; la conexión TLS se estableció validando la cadena del servidor.

### 15.4 Correo: bloqueo SMTP del plan Free (aplazado)

- Render bloquea el tráfico saliente por los puertos **25, 465 y 587** en los servicios web Free (el puerto 25 está bloqueado en todos los servicios). El aviso es de septiembre de 2025 y sigue en la documentación oficial consultada el 2026-12-16: <https://render.com/docs/free#other-limitations>.
- Consecuencia: Gmail por SMTP (465/587) **no funcionará** mientras el backend siga en el plan Free; los envíos fallarán con timeout, como ya se vio en las pruebas de pedidos.
- Opciones previstas: proveedor de correo por **API HTTPS** o pasar el backend a un plan de pago. El bloqueo de 465/587 es específico del plan Free; el plan mínimo `0.5c-512mb` cuesta 7 $/mes (<https://render.com/pricing#compute>).
- En este bloque no se tocó Brevo, ni `MAIL_USER`/`MAIL_PASS`, ni el servicio de correo.

### 15.5 Estado final

- Backend en `02615c3`; frontend en `22e57cb`; `master` en `02615c3`.
- Auto-Deploy `Off` en ambos servicios; sin rollback.
- Pendientes: subir `valbrokers.png` y `ayuntamiento.png` (400×400 px, PNG transparente, <100 KB) a `src/assets/sponsors/`. El resto de puntos de esta línea (registro de la migración 006, decisión sobre `Admin 2` y Bloque I) ya están resueltos; ver la sección 16.

---

## 16. Credenciales de Aiven, migraciones futuras y cuentas admin (2026-12-17)

**Estado actual (a 2026-12-17):** rotación de credenciales de Aiven hecha el 2026-12-16; migraciones 002, 003 y 004 registradas el 2026-12-11 y la 006 el 2026-12-16; cuenta admin id 1 desactivada; Admin 2 en uso.

### 16.1 Migraciones futuras contra Aiven

**Aviso: sin `--allow-remote`, los comandos de `database/` actúan sobre la base LOCAL.** `migrate.js` y `check-schema.js` cargan siempre `backend/.env` (con `override: false`). `backend/.env.aiven` **solo se carga si se pasa `--allow-remote`**, y en ese caso con `override: true`. Si existe un destino remoto en el entorno y falta `--allow-remote`, el script aborta.

Qué hace cada script de `backend/package.json` (la raíz no define scripts `db:*`):

| Script | Ejecuta | Qué hace |
| --- | --- | --- |
| `db:status` | `node ../database/migrate.js --status` | Solo lectura: muestra aplicadas/pendientes y el estado del checksum. No crea `schema_migrations`. |
| `db:dry-run` | `node ../database/migrate.js --dry-run` | Solo lectura: preflight de las pendientes sin escribir nada. En remoto omite 001 (solo local) y 005 (opcional) salvo `--include-optional`. |
| `db:migrate` | `node ../database/migrate.js --apply` | Aplica pendientes, ejecuta preflight y verificación posterior, y las registra en `schema_migrations`. En remoto exige `--allow-remote` **y** `ALLOW_AIVEN=true`. |
| `db:check` | `node ../database/check-schema.js` | Solo lectura: comprueba el esquema esperado (columnas, índices, enums, collations, `schema_migrations`). Sale con código 1 si hay `FAIL`. |
| `db:check:duplicates` | `node ../database/check-schema.js --duplicates` | Solo lectura: busca `stripe_session_id` duplicados en `orders`. |

Preparación del entorno temporal (ignorado por git):

1. Crear `backend/.env.aiven` con `DB_HOST`, `DB_PORT`, `DB_USERNAME`, `DB_PASSWORD` (contraseña vigente), `DB_NAME`, `DB_SSL=REQUIRED` y `DB_SSL_CA`.
2. `DB_SSL_CA` puede ser una **ruta absoluta** o una ruta **relativa a `backend/`** (por ejemplo `certs/aiven-ca.pem`); los scripts resuelven las relativas desde `backend/`. La CA de respaldo está en `C:\Backups\cbtomelloso\aiven-ca.pem`, fuera del repositorio; si se usa una copia local, guardarla en `backend/certs/` (también ignorado por git). No versionar ninguna.
3. Desde `backend/`, revisar primero (solo lectura) contra Aiven:

```powershell
npm run db:status -- --allow-remote
npm run db:dry-run -- --allow-remote
npm run db:check -- --allow-remote
```

4. Para aplicar, solo después de revisar el `--dry-run` y con copia de seguridad previa, definir `ALLOW_AIVEN` en la sesión de PowerShell, aplicar y quitarla después:

```powershell
$env:ALLOW_AIVEN = 'true'
npm run db:migrate -- --allow-remote
Remove-Item Env:ALLOW_AIVEN
```

`ALLOW_AIVEN` solo es obligatoria para aplicar (o hacer baseline) en remoto; no hace falta para `db:status`, `db:dry-run` ni `db:check`. Si el comando falla, ejecutar igualmente `Remove-Item Env:ALLOW_AIVEN` para no dejar la variable activa en la sesión. Se puede comprobar con `Test-Path Env:ALLOW_AIVEN` (debe devolver `False`).

5. Verificar de nuevo con `npm run db:status -- --allow-remote` y `npm run db:check -- --allow-remote`.

6. **Al terminar, borrar** `backend/.env.aiven` y cualquier copia local de la CA en `backend/certs/`. La copia de respaldo de la CA en `C:\Backups\cbtomelloso\aiven-ca.pem` se conserva fuera del repositorio.

No guardar valores reales en este documento ni en commits. `backend/.env.aiven` y `backend/certs/` ya están en `.gitignore`.

### 16.2 Renovación de la CA de Aiven

Si Aiven renueva o rota su CA, las conexiones con `DB_SSL=REQUIRED` y `DB_SSL_CA` fallarán al validar el certificado. En ese caso:

- Descargar la nueva CA desde el panel de Aiven y actualizar la copia de respaldo en `C:\Backups\cbtomelloso\aiven-ca.pem`.
- Actualizar la variable de entorno `DB_SSL_CA` en el servicio backend de Render con el PEM nuevo (manteniendo `DB_SSL=REQUIRED`).
- Aplicar el cambio con un **Manual Deploy** del backend (Auto-Deploy permanece en `Off`) y comprobar `GET /api/v1/health`.
- Sustituir también la CA local temporal antes de la siguiente migración.

### 16.3 Desactivación de la cuenta admin id 1 (2026-12-17)

Antes de tocar Aiven se hizo una copia de la tabla `users` en `C:\Backups\cbtomelloso\users_aiven_20261217_115608.sql` (fuera del repositorio) y se comprobó que la cuenta id 2 era administradora activa y que no había referencias externas a los usuarios.

La desactivación se hizo con una única sentencia parametrizada dentro de una transacción, después de verificar que la cuenta id 2 seguía siendo `admin` activa y antes del `COMMIT`:

```sql
UPDATE users SET is_active = 0, refresh_token = NULL WHERE id = 1;
```

Resultado: 1 fila afectada. La cuenta id 2 no se modificó. El login, la validación del JWT y la renovación del token rechazan a los usuarios con `is_active = 0`, por lo que la cuenta id 1 dejó de poder iniciar sesión y los tokens previos quedaron invalidados.

### 16.4 Reactivación de la cuenta admin id 1

Sentencia inversa, solo con autorización expresa y tras revisar qué cuentas admin existen:

```sql
UPDATE users SET is_active = 1 WHERE id = 1;
```

Notas:

- Ejecutarla de forma parametrizada y en transacción, verificando `id = 1` y que la cuenta id 2 sigue intacta antes del `COMMIT`.
- No hace falta tocar `refresh_token` (permanece en `NULL`): la cuenta tendrá que iniciar sesión de nuevo.
- No rotar los secretos JWT para esta operación.
- No usar el panel para borrar cuentas como sustituto de esta sentencia: el borrado de usuarios es lógico y no protege contra dejar el sistema sin administradores.

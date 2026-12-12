# Despliegue — CB Tomelloso

- **Fecha:** 2026-12-12
- **Rama de trabajo:** `chore/audit-hardening`
- **Servicios:** `cb-tomelloso-api` (NestJS) y `cb-tomelloso-web` (Angular SSR)
- **Rama que despliega Render:** `master`, en ambos servicios, con **Auto-Deploy: On Commit**
- **Estado:** documento de preparación. En esta fase **no se ha hecho push ni deploy**.

> **Aviso importante:** el panel de Render **no está sincronizado con `render.yaml`**. La configuración real de cada servicio vive en el panel y difiere del archivo del repositorio (health checks, comandos de build, variables ausentes). Cambiar `render.yaml` no cambia el servicio mientras no se conecte como Blueprint o se replique a mano. Las diferencias detectadas están en la sección 7.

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
- `render.yaml` lo declara a `8000`; el panel del frontend **no lo tiene definido**, así que hoy se aplica el valor por defecto del código.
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
3. **Backend primero**: push a `master` (Auto-Deploy On Commit) o *Manual Deploy* en el panel.
4. Esperar a que el servicio esté **Live** y comprobar:
   - `GET https://cb-tomelloso-api.onrender.com/api/v1/health` → `200` con `status: ok` y `database: ok`.
5. **Frontend después**: push a `master` o *Manual Deploy*.
6. Esperar a **Live** y comprobar:
   - `GET https://cb-tomelloso.onrender.com/api/health` → `200`.
7. Ejecutar el smoke test y las comprobaciones de la sección 5.

> Un push a `master` autodespliega ambos servicios. No hacer push sin confirmación expresa. El backend debe estar sano antes de desplegar el frontend para que el SSR encuentre datos.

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

## 7. Divergencias detectadas en Render (revisión read-only, 2026-12-12)

### 7.1 Backend `cb-tomelloso-api`

| Punto | Panel de Render | `render.yaml` | Veredicto |
| --- | --- | --- | --- |
| Rama | `master` | no declarada | OK (documentar que es `master`, no `main`) |
| Auto-Deploy | On Commit | — | OK |
| Plan / estado | Free / Live | `free` | OK |
| Root Directory | `backend` | `backend` | OK |
| Build Command | `npm install --include=dev && npm run build` | `npm ci && npm run build` | OK funcional; `ci` es más reproducible |
| Start Command | `npm run start:prod` (`node dist/main`) | `node dist/main` | OK |
| Health Check Path | `/api/v1/news` | `/api/v1/health` | **REVISAR**: usar `/api/v1/health`, que comprueba base de datos |
| `NODE_VERSION` | ausente | `22.23.4` | **REVISAR**: fijarlo para evitar cambios de versión |
| `TZ`, `DB_TIMEZONE` | ausentes | `UTC`, `Z` | OK / opcional |
| `MEDIA_PROXY_ALLOWED_DOMAINS` | ausente | definida | OK (el código tiene el mismo valor por defecto) |
| `MAIL_HOST`, `MAIL_PORT`, `MAIL_USER`, `MAIL_PASS`, `MAIL_FROM`, `ADMIN_EMAIL` | ausentes | definidas | **REVISAR**: sin `MAIL_USER`/`MAIL_PASS` el envío SMTP no se autentica; los avisos de contacto/pedido no llegarán |
| `STRIPE_PUBLIC_KEY` | presente | no declarada | INFO: no la usa el backend actual (checkout por redirección) |
| `PORT` | `3000` | no declarada | INFO: Render la inyecta igualmente |
| `DB_*`, `API_PREFIX`, `CORS_ORIGIN`, `FRONTEND_URL`, `BASE_URL`, `THROTTLE_*`, `NODE_ENV` | coinciden con `render.yaml` | — | OK |
| `JWT_SECRET` / `JWT_REFRESH_SECRET` | presentes, 128 y 128 caracteres, distintos | `sync: false` | OK |
| `STRIPE_SECRET_KEY` | prefijo `sk_test_` | `sync: false` | **REVISAR** si se esperan cobros reales: está en modo test |
| `STRIPE_WEBHOOK_SECRET` | prefijo `whsec_` | `sync: false` | OK |
| Logs (última hora) | arranque 12:22:51 correcto, `DatabaseModule` 704 ms, sin errores SSL/JWT | — | OK |
| Aviso en logs | `Ignoring invalid configuration option ... acquireTimeout` | — | **REVISAR**: viene del build antiguo; el código actual ya no la pasa, desaparece al desplegar |

### 7.2 Frontend `cb-tomelloso-web`

| Punto | Panel de Render | `render.yaml` | Veredicto |
| --- | --- | --- | --- |
| Rama | `master` | no declarada | OK |
| Auto-Deploy | On Commit | — | OK |
| Plan / estado | Free / Live | `free` | OK |
| Root Directory | vacío (raíz) | `.` | OK |
| Build Command | `npm install; npm run build` | `npm ci && npm run build` | OK funcional; `ci` es más reproducible |
| Start Command | `npm run start` (`node dist/.../server.mjs`) | `node dist/.../server.mjs` | OK |
| Health Check Path | **vacío** | `/api/health` | **REVISAR**: definir `/api/health` |
| Variables de entorno | **ninguna** | `SSR_TIMEOUT=8000`, `NODE_VERSION=22.23.4` | **REVISAR**: hoy se usa el 8000 por defecto del código; fijar ambas para que el panel sea explícito |

### 7.3 Disponibilidad medida

| Endpoint | Estado | Tiempo | Nota |
| --- | --- | --- | --- |
| `GET /api/v1/health` | 200 | 32.653 s | arranque en frío del API |
| `GET /api/v1/teams` | 200 | 0.219 s | ya caliente |
| `GET /api/health` (frontend) | 200 | 13.611 s | arranque en frío del SSR |

Conclusión: ambos servicios responden, pero el plan Free se duerme. Sin ping externo, la primera visita tras inactividad tarda decenas de segundos.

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

---

## 9. Pendiente de verificar (no cubierto aquí)

| Punto | Clasificación |
| --- | --- |
| Migraciones y e2e contra MySQL 8.4 real | **PENDIENTE EN MYSQL 8.4** (solo MariaDB 12.3.2 local) |
| Pago real con Stripe (`sk_live_`) y webhook firmado en Render | **PENDIENTE EN PRODUCCIÓN** |
| Envío real de correo SMTP (y variables `MAIL_*` en Render) | **PENDIENTE EN PRODUCCIÓN** |
| Importación real de Instagram en Render | **PENDIENTE EN PRODUCCIÓN** |
| Cabeceras CSP/HSTS servidas por Render tras el próximo deploy | **PENDIENTE EN PRODUCCIÓN** |
| Rotación de la contraseña de Aiven y borrado de `backend/.env.aiven` y `backend/certs/` | **PENDIENTE DE ACCIÓN DEL USUARIO** |
| Sincronización de `render.yaml` con el panel (Blueprint o ajuste manual) | **PENDIENTE DE DECISIÓN** |

---

## 10. Resumen de la secuencia corta

```text
1. Backup BD
2. Migraciones (si hay)
3. Deploy backend  -> /api/v1/health 200 ok/database ok
4. Deploy frontend -> /api/health 200
5. smoke-test.js (9/9)
6. Logs sin ERROR/SSL + navegador 5 rutas sin errores
7. Rollback = Deploys -> despliegue anterior -> Rollback
```

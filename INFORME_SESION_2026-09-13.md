# Informe de sesión — 2026-09-13 — Auditoría total y corrección

## Punto de partida
Backend huérfano en :3001 (PID 12468, de un `Start-Process -Hidden` anterior),
frontend con warnings NG8107 y errores de consola (CSP, preload). Entorno
pasado a **solo local** (sin Aiven ni Render): MariaDB local + `:3000` + `:4200`.

## Proceso corregido
- Nuevos scripts: `scripts/start-todo.ps1` (abre 2 ventanas PowerShell
  **visibles** y retorna al instante), `backend/scripts/run-backend-visible.ps1`
  (compila, libera el puerto de huérfanos previos, logea a `dev-backend.log`),
  `scripts/run-frontend-visible.ps1`, `backend/scripts/diag-backend.ps1`,
  `backend/scripts/dev-backend.ps1`.
- Regla: nada en segundo plano; cerrar ventanas = parar todo.

## Auditoría (4 pasadas en paralelo, ~70 hallazgos)
- **F0 repo/secretos**: password Aiven fuera del código (`_check_pwd.js` por env),
  `dump_completo.sql` desindexado, `schema_postgres` a `archive/`, `.gitignore`
  endurecido, `typeorm ^0.3.24` (instalado 0.3.31), `jest ^29.7.0`.
- **F1 backend crítico**: escape HTML en captions IG, borradores fuera de
  `findBySlug`, MIME `image/*` + `nosniff`, webhook 400 ante firma mala,
  `/admin/seed` bloqueado en prod, throttle en socios, `items` 1–50 y
  `quantity` ≤99, talla/color contra catálogo.
- **F2 backend mayor**: SSL según AGENTS.md, `findOnePublic` filtrado (7
  servicios), allowlist SSRF + DTO, proxy sin bypass de sufijo, descargas con
  tope real, clamps de paginación, 409 en duplicados, retry en nº de socio,
  fail-fast de secretos y `BASE_URL/FRONTEND_URL` en prod, `trust proxy`,
  DTO en `updateStatus` (+tracking), `featured=false` real, fecha local en
  upcoming, SMTP según puerto, `markAsRead` tras `findOne`, throttle en
  refresh, docs en `/docs`, `API_PREFIX` dinámico, `clubEmail` por config,
  sin `eager` redundante, `strict:true` + `noUnused*` (backend y front).
- **F3 frontend crítico**: pedido A→B recarga, total con `round2`, calendario
  con `computed(Map)` + mes determinista SSR, guard que renueva antes de
  expulsar, `retry` solo en GET, `toEmbed` allowlist, TransferState en noticia,
  sponsors sin retry en SSR.
- **F4 frontend (20 ficheros)**: doble-click carrito, descuentos, rollback
  optimista, `isSending` separados, keep-alive acotado, dims en imágenes,
  `type="button"`, paginación con ellipsis+URL, resultados fuera del loop,
  rAF cancelables, listeners PWA, loading explícitos, lightbox con foco,
  slug con `paramMap`, admin-productos paginado, sin PII en logs.
- **F5 contrato**: `createOrder` muerto eliminado, transiciones admin =
  backend, tracking persistente, sin éxitos falsos, `minLength` en checkout,
  `""→undefined`, email reintentable en pedido, `Order` con opcionales,
  `AdminStats` con 6 campos, IG vía proxy, tolerancia ±1 céntimo, `logout:
  void`, `joinedAt` del back, toasts 403/429, `isAdmin` en borrados.
- **F6 config**: `render.yaml` saneado (se conserva como documentación para
  volver a la nube), CSP en `server.ts`, SW sin `/api`, `postbuild` no
  destructivo, `.env.example` documentado, migración sin password real,
  canonical por ruta, `test` raíz honesto.
- **Consola del navegador**: CSP dev (`img-src http`, `frame-src` maps,
  `worker-src blob`), `/images` relativas al frontend, view transitions con
  fundido 200ms + `skipInitialTransition`, foco al cerrar carrito, limpieza
  de `$any` y entidad `product-review` muerta.

## Verificación final
- `nest build` (strict): exit 0. `ng build --configuration production`:
  exit 0, 0 warnings.
- Runtime: 13 endpoints 200 (`health` con `database: ok`, docs en `/docs`),
  404 correctos en slug/item inexistentes, throttle 400×3→429 en socios.
- Consola del navegador limpia salvo `VM*` de las DevTools (código inyectado
  por el propio Chrome, imposible de evitar desde la web; sale en todas las
  páginas con live metrics) y avisos informativos.

## Commits (rama master, solo local)
`9e826df`, `1afc17b`, `6f195ac`, `5483c4f`, `a9b150c` (+ limpieza posterior).
Sin push (no hay remoto nube activo).

## Pendiente consciente
- Rotar password Aiven y revisar secretos de Render **solo si se vuelve a la nube**.
- Subir `helmet`/`@types` (requiere installs), host Aiven en `render.yaml`
  (dashboard), single-session refresh (comportamiento), 0 `$any` restantes: ninguno.

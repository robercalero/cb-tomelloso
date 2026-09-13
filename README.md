# CB Tomelloso — Web Oficial

Proyecto local (sin Render ni Aiven por ahora): frontend Angular + backend NestJS + MariaDB local.

## Arranque (2 ventanas visibles)
```
powershell -ExecutionPolicy Bypass -File scripts\start-todo.ps1
```
- Backend: http://localhost:3000/api/v1 (health: `/api/v1/health`, docs: `/docs`)
- Frontend: http://localhost:4200/
- Parar todo: cerrar las ventanas. No usar procesos ocultos (dejan huérfanos).

## Stack técnico
- Frontend: Angular 21 standalone (OnPush, signals, SSR en dev con `ng serve`)
- Backend: NestJS 11 + TypeORM 0.3 + MariaDB local (`DB_SYNC=false`)
- Entorno local: `backend/.env` (nunca commitear el real; plantilla en `.env.example`)

## Panel de Administración
- Acceso: `/admin/login` con usuario de rol admin/editor
- Gestión de: noticias, partidos, equipos, jugadores, galería, actividades,
  patrocinadores, socios, mensajes, pedidos y tienda
- Los formularios incluyen protección contra doble envío; los 403/429 avisan por toast

## Limitaciones conocidas en local (no son bugs)
- **Stripe**: `.env` trae `sk_test_placeholder`. El checkout devuelve `400`
  y el pedido queda `cancelled`. Para compras reales: `sk_test_...` en `.env`
  y Stripe CLI para webhooks.
- **Email**: `MAIL_USER`/`MAIL_PASS` vacíos. Los envíos se omiten pero el
  mensaje y el pedido **sí se guardan** en BD.
- **placehold.co / fbcdn**: si tu red las bloquea o caducan, se ve el
  placeholder local. Reimportar con `POST /api/v1/admin/migrate-instagram-images`.
- **Esquema**: con `DB_SYNC=false`, los cambios de entidades exigen ALTER
  manual versionado en `database/migrations/`.
- **Admin local**: `database/migrations/001_create_admin_user.sql` trae
  placeholder de hash; genera el tuyo con bcrypt (ver el propio .sql).

## Verificación
```
cd backend && npm run build   # strict, 0 errores
npx ng build --configuration production   # 0 errores, 0 warnings
```

## Documentación
- `AGENTS.md`: reglas para agentes IA (stack, convenciones, despliegue).
- `INFORME_PROYECTO_PARTE1.md` / `PARTE2.md`: snapshot de arquitectura, código clave y seguridad.
- `INFORME_SESION_2026-09-13.md`: última auditoría completa y correcciones aplicadas.

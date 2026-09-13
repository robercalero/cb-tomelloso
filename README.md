# CB Tomelloso — Web Oficial

## URLs de producción
- Frontend: https://cb-tomelloso.onrender.com
- API:      https://cb-tomelloso-api.onrender.com/api/v1

## Stack técnico
- Frontend: Angular 21 (Static Site en Render CDN)
- Backend:  NestJS 11 + TypeORM (Web Service en Render)
- Base de datos: MySQL 8 (Aiven Cloud)
- Deploy: GitHub → Render (auto-deploy en push a main)

## Panel de Administración
- Acceso: `/admin/login` con credenciales de usuario con rol admin/editor
- Gestión de: noticias, partidos, equipos, jugadores, galería, actividades,
  patrocinadores, socios, mensajes, pedidos y tienda
- Los formularios incluyen protección contra doble envío

## Limitaciones del tier gratuito
- El backend se duerme tras 15 minutos de inactividad
- El primer visitante puede esperar 30-60 segundos (cold start)
- Solución recomendada: configurar UptimeRobot (https://uptimerobot.com)
  para hacer ping a https://cb-tomelloso-api.onrender.com/api/v1/health
  cada 5 minutos (plan gratuito: 50 monitores)

## Desarrollo local
```
# Terminal 1 — Backend
cd backend && npm run start:dev

# Terminal 2 — Frontend
cd frontend && ng serve

# Base de datos local (MariaDB/MySQL)
net start MariaDB  # o MySQL
```

## Limitaciones en local (sin servicios externos)

El proyecto funciona en local sin Render ni apps externas, con estas limitaciones
conocidas — **no son bugs**:

- **Stripe**: `.env` trae `sk_test_placeholder`. El checkout devuelve `400`
  ("Stripe no está configurado") y el pedido queda `cancelled` (no basura
  `pending`). Para probar compras reales: pon tus `sk_test_...` en `.env`
  y usa Stripe CLI para los webhooks.
- **Email**: `MAIL_USER`/`MAIL_PASS` vacíos. Los envíos fallan en silencio
  pero el mensaje de contacto y el pedido **sí se guardan** en BD.
- **Imágenes `placehold.co`**: si tu red las bloquea, verás el placeholder
  local (las cards hacen fallback con `onerror`). En producción cargan.
- **Imágenes firmadas de Instagram/Facebook (`fbcdn`)**: las URLs con
  parámetros `oh`/`oe` caducan. Si el proxy devuelve el placeholder,
  reimporta con `POST /api/v1/admin/migrate-instagram-images`.
- **Productos sin foto**: los seeds no traen imágenes (`images: null`);
  el frontend muestra su placeholder hasta que subas fotos desde `/admin`.
- **Esquema**: con `DB_SYNC=false` en `.env`, los cambios de entidades
  exigen ALTER manual. Hay registro versionado en
  `database/migrations/003_add_soft_delete_and_media.sql`.

## Despliegue
El despliegue es automático: cualquier push a `main` activa Render.
Para forzar un redeploy manual: Dashboard Render > Manual Deploy

## Base de datos en Aiven
Para inicializar la BD desde cero:
```
mysql -h [host] -P [port] -u [user] -p cbtomelloso < database/schema.sql
mysql -h [host] -P [port] -u [user] -p cbtomelloso < database/seeds/001_initial_data.sql
```

## Scripts de base de datos
Para desplegar BD local:
```
.\scripts\deploy-db.ps1
```

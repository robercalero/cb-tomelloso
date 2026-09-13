# Migraciones de Base de Datos — CB Tomelloso

Este directorio contiene migraciones SQL para aplicar cambios en la base de datos MySQL (Aiven Cloud).

## Cómo aplicar migraciones

1. Haz backup: `mysqldump -h [host] -P [port] -u [user] -p cbtomelloso > backup_YYYYMMDD.sql`
2. Conéctate a la base de datos Aiven vía CLI (con SSL) o HeidiSQL:
   `mysql -h [host] -P [port] -u [user] -p --ssl cbtomelloso`
3. Ejecuta los archivos **en orden numérico**, solo los que aún no estén aplicados
4. Verifica: `SHOW COLUMNS FROM matches LIKE 'is_active'; SHOW TABLES LIKE 'media';`

## Migraciones disponibles

| Archivo | Descripción | Estado |
|---------|-------------|--------|
| `001_create_admin_user.sql` | Admin inicial local (`admin@cbtomelloso.es` + hash bcrypt generado, ver el .sql) — SOLO local, NO aplicar en Aiven | Pendiente |
| `002_add_junior_u19_category.sql` | Añade 'Junior U19' al ENUM de teams.category | Pendiente |
| `003_add_soft_delete_and_media.sql` | `is_active` en matches/contact_messages, `tracking_number` en orders, tabla `media` (idempotente) | Pendiente |
| `004_add_member_types.sql` | Añade 'infantil' y 'protector' al ENUM de members.member_type | Pendiente |

## Notas

- Las migraciones se ejecutan directamente en Aiven MySQL, NO mediante TypeORM synchronize
- Siempre hacer backup antes de ejecutar migraciones en producción

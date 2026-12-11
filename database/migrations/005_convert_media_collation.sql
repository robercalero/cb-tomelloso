-- ============================================================
-- 005 - Convertir la tabla media a utf8mb4_unicode_ci
-- CB Tomelloso - MySQL 8.4 (Aiven)
-- Fecha: 2026-12-10
--
-- PROPUESTA: NO aplicar automaticamente.
-- Motivo: la tabla media se creo en produccion sin COLLATE explicito.
-- Con collation_server = utf8mb4_0900_ai_ci, media puede haber quedado
-- en 0900 mientras el resto de tablas usa utf8mb4_unicode_ci.
-- Ejecutar solo si check-schema muestra media con otra collation.
--
-- El runner NO aplica esta migracion salvo que se pase
-- --include-optional. Down: 005_convert_media_collation.down.sql
-- ============================================================

SET @current := (
  SELECT TABLE_COLLATION FROM information_schema.TABLES
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'media'
);

SET @sql := IF(
  @current IS NULL,
  'SELECT ''SKIP: media no existe''',
  IF(
    @current = 'utf8mb4_unicode_ci',
    'SELECT ''OK: media ya usa utf8mb4_unicode_ci''',
    'ALTER TABLE `media` CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci'
  )
);

PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- ============================================================
-- 005 DOWN - Revertir la collation de media
-- CB Tomelloso - MySQL 8.4 (Aiven)
-- Fecha: 2026-12-10
--
-- NO ejecutar en MariaDB: utf8mb4_0900_ai_ci no existe alli.
-- Asume que el estado anterior era el default de Aiven 8.4:
-- utf8mb4_0900_ai_ci. Si media tenia otra collation, ajustar el
-- valor antes de ejecutar.
-- ============================================================

SET @current := (
  SELECT TABLE_COLLATION FROM information_schema.TABLES
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'media'
);

SET @sql := IF(
  @current = 'utf8mb4_unicode_ci',
  'ALTER TABLE `media` CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci',
  'SELECT ''SKIP: media no esta en utf8mb4_unicode_ci'''
);

PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

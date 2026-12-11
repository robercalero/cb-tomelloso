-- ============================================================
-- 002 - Anade 'Junior U19' al ENUM teams.category
-- CB Tomelloso - MySQL 8.4 / MariaDB
-- Fecha: 2026-12-10
--
-- Idempotente: solo anade el valor si falta y conserva el resto
-- de valores, el orden, el default y la nulabilidad existentes.
-- No usa comillas dobles ni el operador || (ANSI_QUOTES /
-- PIPES_AS_CONCAT pueden estar activos en Aiven).
-- ============================================================

SET @col_type := NULL;
SET @col_default := NULL;
SET @is_nullable := NULL;

SELECT COLUMN_TYPE, COLUMN_DEFAULT, IS_NULLABLE
  INTO @col_type, @col_default, @is_nullable
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE()
  AND TABLE_NAME = 'teams'
  AND COLUMN_NAME = 'category';

SET @needle := CONCAT(CHAR(39), 'Junior U19', CHAR(39));
SET @has_value := IF(@col_type IS NULL, 0, INSTR(@col_type, @needle) > 0);
SET @new_type := IF(
  @col_type IS NULL,
  NULL,
  CONCAT(LEFT(@col_type, CHAR_LENGTH(@col_type) - 1), ',', @needle, ')')
);
SET @null_sql := IF(@is_nullable = 'YES', ' NULL', ' NOT NULL');
-- MariaDB devuelve la cadena 'NULL' en columnas anulables sin default;
-- MySQL 8.4 devuelve SQL NULL. Ambos casos significan "sin default".
SET @default_sql := IF(
  @col_default IS NULL OR @col_default = 'NULL',
  '',
  CONCAT(' DEFAULT ', IF(LEFT(@col_default, 1) = CHAR(39), @col_default, QUOTE(@col_default)))
);

SET @sql := IF(
  @col_type IS NULL,
  'SELECT ''ERROR: no existe teams.category''',
  IF(
    @has_value,
    'SELECT ''OK: Junior U19 ya existe en teams.category''',
    CONCAT('ALTER TABLE `teams` MODIFY COLUMN `category` ', @new_type, @null_sql, @default_sql)
  )
);

PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- ============================================================
-- 004 - Nuevos tipos de socio: 'infantil' y 'protector'
-- CB Tomelloso - MySQL 8.4 / MariaDB
-- Fecha: 2026-12-10 (revision idempotente)
--
-- Idempotente: anade solo los valores que falten y conserva el
-- resto de valores, el orden, el default y la nulabilidad.
-- No usa comillas dobles ni el operador ||.
-- ============================================================

SET @col_type := NULL;
SET @col_default := NULL;
SET @is_nullable := NULL;

SELECT COLUMN_TYPE, COLUMN_DEFAULT, IS_NULLABLE
  INTO @col_type, @col_default, @is_nullable
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE()
  AND TABLE_NAME = 'members'
  AND COLUMN_NAME = 'member_type';

SET @needle_inf := CONCAT(CHAR(39), 'infantil', CHAR(39));
SET @needle_pro := CONCAT(CHAR(39), 'protector', CHAR(39));

SET @extra := IF(
  @col_type IS NULL,
  NULL,
  CONCAT(
    IF(INSTR(@col_type, @needle_inf) = 0, CONCAT(',', @needle_inf), ''),
    IF(INSTR(@col_type, @needle_pro) = 0, CONCAT(',', @needle_pro), '')
  )
);

SET @new_type := IF(
  @col_type IS NULL,
  NULL,
  CONCAT(LEFT(@col_type, CHAR_LENGTH(@col_type) - 1), @extra, ')')
);

SET @null_sql := IF(@is_nullable = 'YES', ' NULL', ' NOT NULL');
-- Conserva el default real: si la columna no tenia default, no se anade.
-- MariaDB devuelve la cadena 'NULL' en columnas anulables sin default;
-- MySQL 8.4 devuelve SQL NULL. Ambos casos significan "sin default".
SET @default_sql := IF(
  @col_default IS NULL OR @col_default = 'NULL',
  '',
  CONCAT(' DEFAULT ', IF(LEFT(@col_default, 1) = CHAR(39), @col_default, QUOTE(@col_default)))
);

SET @sql := IF(
  @col_type IS NULL,
  'SELECT ''ERROR: no existe members.member_type''',
  IF(
    @extra = '',
    'SELECT ''OK: infantil y protector ya existen en members.member_type''',
    CONCAT('ALTER TABLE `members` MODIFY COLUMN `member_type` ', @new_type, @null_sql, @default_sql)
  )
);

PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

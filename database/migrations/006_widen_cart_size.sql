-- ============================================================
-- 006 - Ampliar cart_items.size y order_items.size a VARCHAR(50)
-- CB Tomelloso - MySQL 8.4 / MariaDB
-- Fecha: 2026-12-14
--
-- Motivo: las etiquetas de talla del catálogo pueden superar 10
-- caracteres ("Talla única" = 11, "T7 (Oficial)" = 12). El carrito
-- devolvía 500 (ER_DATA_TOO_LONG) al insertarlas. Se iguala el límite
-- al de `color` (VARCHAR(50)), que ya era suficiente.
--
-- Idempotente: solo modifica la columna si su longitud actual es < 50.
-- No elimina datos: ampliar un VARCHAR no trunca valores existentes.
-- ============================================================

-- 1. cart_items.size
SET @need := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'cart_items'
    AND COLUMN_NAME = 'size'
    AND CHARACTER_MAXIMUM_LENGTH < 50
);
SET @sql := IF(
  @need > 0,
  'ALTER TABLE `cart_items` MODIFY COLUMN `size` VARCHAR(50) NULL',
  'SELECT ''OK: cart_items.size ya admite 50 caracteres'''
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 2. order_items.size
SET @need := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'order_items'
    AND COLUMN_NAME = 'size'
    AND CHARACTER_MAXIMUM_LENGTH < 50
);
SET @sql := IF(
  @need > 0,
  'ALTER TABLE `order_items` MODIFY COLUMN `size` VARCHAR(50) NULL',
  'SELECT ''OK: order_items.size ya admite 50 caracteres'''
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

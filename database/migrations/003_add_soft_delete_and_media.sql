-- ============================================================
-- 003 - Soft delete (is_active), tracking_number, unique de
--       stripe_session_id y tabla media
-- CB Tomelloso - MySQL 8.4 / MariaDB
-- Fecha: 2026-12-10 (revision idempotente)
--
-- IMPORTANTE:
--   * MySQL 8.4 NO admite ALTER TABLE ... ADD COLUMN IF NOT EXISTS.
--     Por eso cada columna se comprueba en information_schema y se
--     ejecuta el ALTER solo si falta.
--   * No se elimina el indice no unico idx_orders_stripe_session.
--     Su retirada es un paso separado y opcional (ver nota final).
--   * Si hay stripe_session_id duplicados, el runner aborta antes
--     de ejecutar esta migracion. La consulta de localizacion es:
--       SELECT stripe_session_id, COUNT(*) AS total
--       FROM orders
--       WHERE stripe_session_id IS NOT NULL
--       GROUP BY stripe_session_id
--       HAVING COUNT(*) > 1
--       ORDER BY total DESC, stripe_session_id;
--   * Si se ejecuta a mano, la consulta anterior se muestra y el
--     ALTER del indice falla sin modificar el esquema.
-- ============================================================

-- 1. matches.is_active
SET @has_col := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'matches'
    AND COLUMN_NAME = 'is_active'
);
SET @sql := IF(
  @has_col = 0,
  'ALTER TABLE `matches` ADD COLUMN `is_active` TINYINT(1) NOT NULL DEFAULT 1',
  'SELECT ''OK: matches.is_active ya existe'''
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 2. contact_messages.is_active
SET @has_col := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'contact_messages'
    AND COLUMN_NAME = 'is_active'
);
SET @sql := IF(
  @has_col = 0,
  'ALTER TABLE `contact_messages` ADD COLUMN `is_active` TINYINT(1) NOT NULL DEFAULT 1',
  'SELECT ''OK: contact_messages.is_active ya existe'''
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 3. orders.tracking_number (ya existe en produccion; se conserva)
SET @has_col := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'orders'
    AND COLUMN_NAME = 'tracking_number'
);
SET @sql := IF(
  @has_col = 0,
  'ALTER TABLE `orders` ADD COLUMN `tracking_number` VARCHAR(100) NULL',
  'SELECT ''OK: orders.tracking_number ya existe'''
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 3b. Pre-check de duplicados: si devuelve filas, NO se debe crear
-- el indice unico. El runner lo comprueba antes y aborta.
SELECT `stripe_session_id`, COUNT(*) AS `total`
FROM `orders`
WHERE `stripe_session_id` IS NOT NULL
GROUP BY `stripe_session_id`
HAVING COUNT(*) > 1
ORDER BY `total` DESC, `stripe_session_id`;

-- 3c. Unicidad de sesion Stripe (solo si falta)
SET @has_idx := (
  SELECT COUNT(*) FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'orders'
    AND INDEX_NAME = 'uq_orders_stripe_session'
);
SET @sql := IF(
  @has_idx > 0,
  'SELECT ''OK: uq_orders_stripe_session ya existe''',
  'ALTER TABLE `orders` ADD UNIQUE KEY `uq_orders_stripe_session` (`stripe_session_id`)'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 4. Tabla media (cache de imagenes de Instagram/CDN)
CREATE TABLE IF NOT EXISTS `media` (
  `id`          INT UNSIGNED    NOT NULL AUTO_INCREMENT,
  `filename`    VARCHAR(255)    NOT NULL,
  `data`        MEDIUMBLOB      NOT NULL,
  `mimeType`    VARCHAR(50)     NOT NULL,
  `created_at`  TIMESTAMP       NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  INDEX `idx_media_filename` (`filename`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 5. Indices de rendimiento opcionales (no forman parte de 003)
-- CREATE INDEX `idx_matches_active` ON `matches` (`is_active`);
-- CREATE INDEX `idx_contact_active` ON `contact_messages` (`is_active`);
-- CREATE INDEX `idx_teams_active` ON `teams` (`is_active`);
-- CREATE INDEX `idx_players_active` ON `players` (`is_active`);
-- CREATE INDEX `idx_orders_created` ON `orders` (`created_at`);
-- CREATE INDEX `idx_orders_paid` ON `orders` (`paid_at`);
-- CREATE INDEX `idx_orders_items_product` ON `order_items` (`product_id`);

-- ============================================================
-- NOTA sobre el indice no unico existente:
--   Produccion tiene idx_orders_stripe_session (NO UNICO). Una vez
--   creado uq_orders_stripe_session, el no unico es redundante.
--   NO se elimina automaticamente. Paso separado y opcional:
--     ALTER TABLE `orders` DROP INDEX `idx_orders_stripe_session`;
--   Antes de ejecutarlo, confirmar con SHOW INDEX FROM `orders`.
-- ============================================================

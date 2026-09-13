-- ============================================================
-- 003 — Soft delete (is_active) + tabla media + tracking_number
-- CB Tomelloso — MySQL / MariaDB (Aiven Cloud y local)
-- Fecha: 2026-09-04
-- Idempotente: usa IF NOT EXISTS (requiere MariaDB >= 10.2 / MySQL 8)
-- Aplicar DESPUÉS de 002_add_junior_u19_category.sql
-- ============================================================

-- 1. matches.is_active (soft delete exigido por AGENTS.md)
ALTER TABLE `matches`
  ADD COLUMN IF NOT EXISTS `is_active` TINYINT(1) NOT NULL DEFAULT 1;

-- 2. contact_messages.is_active (soft delete exigido por AGENTS.md)
ALTER TABLE `contact_messages`
  ADD COLUMN IF NOT EXISTS `is_active` TINYINT(1) NOT NULL DEFAULT 1;

-- 3. orders.tracking_number (ya existe en migrate_add_shop_tables.sql;
--    incluido aquí por si la tienda se creó con el schema.sql antiguo)
ALTER TABLE `orders`
  ADD COLUMN IF NOT EXISTS `tracking_number` VARCHAR(100) NULL;

-- 3b. Unicidad de sesión Stripe: cierra la ventana de carrera ante
-- webhooks simultáneos (el segundo falla y Stripe reintenta → duplicate:true).
-- Los NULL (pedidos pendientes) no colisionan en MySQL/MariaDB.
ALTER TABLE `orders`
  ADD UNIQUE KEY `uq_orders_stripe_session` (`stripe_session_id`);

-- 4. Tabla media (caché de imágenes de Instagram/CDN)
CREATE TABLE IF NOT EXISTS `media` (
  `id`          INT UNSIGNED    NOT NULL AUTO_INCREMENT,
  `filename`    VARCHAR(255)    NOT NULL,
  `data`        MEDIUMBLOB      NOT NULL,
  `mimeType`    VARCHAR(50)     NOT NULL,
  `created_at`  TIMESTAMP       NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  INDEX `idx_media_filename` (`filename`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 5. Índices de rendimiento (ignorar error si ya existen)
-- CREATE INDEX `idx_matches_active` ON `matches` (`is_active`);
-- CREATE INDEX `idx_contact_active` ON `contact_messages` (`is_active`);
-- CREATE INDEX `idx_teams_active` ON `teams` (`is_active`);
-- CREATE INDEX `idx_players_active` ON `players` (`is_active`);
-- CREATE INDEX `idx_orders_created` ON `orders` (`created_at`);
-- CREATE INDEX `idx_orders_paid` ON `orders` (`paid_at`);
-- CREATE INDEX `idx_orders_items_product` ON `order_items` (`product_id`);

-- ============================================================
-- NOTA sobre nombres de columna (NO aplicar a ciegas):
-- schema.sql usa ahora `users.passwordHash` y
-- `matches.homeTeam`/`awayTeam` (igual que la BD de producción
-- y las entidades TypeORM). Si tu BD se creó con un schema.sql
-- antiguo (`password_hash`, `home_team`, `away_team`), verifica
-- primero con SHOW COLUMNS y migra los datos antes de renombrar.
-- ============================================================

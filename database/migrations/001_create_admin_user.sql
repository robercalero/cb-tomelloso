-- ============================================================
-- 001 — Usuario admin inicial
-- CB Tomelloso — MySQL / MariaDB
-- ============================================================
-- AVISO: credenciales SOLO para desarrollo local.
-- NO aplicar en producción (Aiven): crea el admin desde el
-- panel o con una password generada para ese entorno.
--
-- Login local:  admin@cbtomelloso.es
-- Password:     genera un hash bcrypt (cost 12) con tu password local y
--               pegalo abajo. NUNCA commitees una password real.
--   node -e "require('bcryptjs').hash('TU_PASSWORD',12).then(console.log)"
-- ============================================================

INSERT INTO `users` (`email`, `passwordHash`, `name`, `role`, `is_active`)
VALUES (
  'admin@cbtomelloso.es',
  'REEMPLAZA_POR_HASH_BCRYPT_GENERADO',
  'Admin',
  'admin',
  1
)
ON DUPLICATE KEY UPDATE
  `passwordHash` = VALUES(`passwordHash`),
  `name` = VALUES(`name`),
  `role` = VALUES(`role`),
  `is_active` = VALUES(`is_active`);

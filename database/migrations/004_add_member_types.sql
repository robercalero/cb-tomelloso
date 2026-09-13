-- ============================================================
-- 004 — Nuevos tipos de socio: 'infantil' y 'protector'
-- CB Tomelloso — MySQL / MariaDB
-- Fecha: 2026-09-12
-- Motivo: el admin ofrece infantil/protector y el ENUM los rechazaba (400).
-- Aplicar DESPUÉS de 003_add_soft_delete_and_media.sql
-- ============================================================

ALTER TABLE `members`
  MODIFY COLUMN `member_type` ENUM('adulto','juvenil','familia','honorario','infantil','protector')
  NOT NULL DEFAULT 'adulto';

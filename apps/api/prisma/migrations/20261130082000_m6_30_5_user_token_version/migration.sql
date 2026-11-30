-- AlterTable
-- M6-30-5：令牌版本。登出 / 管理员停用 / 重置口令 / 员工离职时 +1，
-- 守卫与 refresh 都比对 JWT 里的 tv，带旧版本的 access / refresh 令牌立即失效。
ALTER TABLE `sys_user` ADD COLUMN `tokenVersion` INTEGER NOT NULL DEFAULT 0;
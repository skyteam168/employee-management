# Flyknit 员工管理系统

工厂内部部门人员管理系统：员工档案、技能矩阵、谈话记录、车间考核、题库试卷、考试下发、成绩分析、班组长评选，支持中 / 越 / 英三语与多车间数据隔离，并预留 MCP / Agent 接入。

## 先读这两个文件

| 文件 | 作用 |
|---|---|
| `rule.md` | 架构与开发规范的唯一来源（分层、权限模型、表结构约定、MCP 规则、禁止清单） |
| `task.md` | 任务规划与进度台账（M0–M6，每个任务的验收标准与状态） |

> 开发前先看 `task.md` 找到当前任务；完成后立即回写状态。

## 目录

```
apps/api      NestJS 后端（Prisma + MySQL）
apps/web      Vue3 + Element Plus 管理端
packages/shared        权限码 / 错误码 / 公共类型（前后端与 MCP 共用）
packages/mcp-server    MCP 服务（M5）
infra         docker-compose、建库脚本、部署
docs          数据库设计、权限矩阵、接口清单
```

## 本地启动

```powershell
# 1. 数据库（Docker：MySQL 3308 / Redis 6380）
cd infra
powershell -ExecutionPolicy Bypass -File .\setup-db.ps1     # 首次加 -Recreate 重建容器
powershell -ExecutionPolicy Bypass -File .\setup-env.ps1    # 生成 JWT / 字段加密密钥

# 2. 依赖与数据
cd ..
pnpm install
pnpm build:shared
pnpm db:migrate
pnpm db:seed

# 3. 启动
pnpm dev:api     # http://localhost:3200/api/v1 ，Swagger: /api/docs
pnpm dev:web     # http://localhost:5173
```

数据库凭据由脚本随机生成并写入 `apps/api/.env` 与 `infra/.db-credential`（均已在 `.gitignore`）。

## 演示账号（开发环境）

| 账号 | 口令 | 角色 | 数据范围 |
|---|---|---|---|
| admin | Admin@2026 | 超级管理员 | 全厂 |
| hr01 | Hr@2026 | 人事管理员 | 全厂 |
| mgr01 | Mgr@2026 | 车间经理 | 一车间 + 二车间 |
| leader01 | Leader@2026 | 班组长 | 裁剪A班（含下级） |
| worker01 | Worker@2026 | 员工本人 | 仅本人 |

口令重置：`cd apps/api && npx tsx prisma/reset-demo-passwords.ts`

**上线前必须删除演示账号并更换全部密钥。**

## 常用命令

| 命令 | 说明 |
|---|---|
| `pnpm build:shared` | 编译共用包（改了 shared 必须重编） |
| `pnpm db:migrate` | 生成并应用迁移 |
| `pnpm db:seed` | 初始化角色/权限/组织/演示数据（幂等） |
| `pnpm build` | 全量构建 |
# M0 后端接口清单（v0.1.0）

> 运行：`cd apps/api && pnpm start:dev` → http://localhost:3200
> 统一前缀：`/api/v1`（健康检查例外：`/meta/health`）
> 文档：http://localhost:3200/docs
> 响应包体：`{ code: 0, message: 'ok', data, traceId }`；错误：`{ code: 非0, message, details?, traceId }`

## 认证 `/auth`（登录免鉴权）

| 方法 | 路径 | 权限码 | 说明 |
|---|---|---|---|
| POST | `/auth/login` | 公开 | 账号密码登录，返回 accessToken + refreshToken + 权限快照 |
| POST | `/auth/refresh` | 公开 | 用 refreshToken 换新 accessToken |
| POST | `/auth/logout` | 登录即可 | 登出并写审计 |
| POST | `/auth/change-password` | 登录即可 | 改本人密码 |
| GET | `/auth/me` | 登录即可 | 当前身份、角色、权限、数据范围 |

## 员工 `/employees`

| 方法 | 路径 | 权限码 |
|---|---|---|
| GET | `/employees` | `employee:read` |
| GET | `/employees/export` | `employee:export` |
| GET | `/employees/:id` | `employee:read` |
| POST | `/employees` | `employee:create` |
| PATCH | `/employees/:id` | `employee:update` |
| DELETE | `/employees/:id` | `employee:delete` |

要点：列表与导出都受数据范围裁剪；无 `employee:sensitive:read` 时身份证/手机/住址掩码；详情解密身份证会写审计。

## 组织 `/depts`

| 方法 | 路径 | 权限码 |
|---|---|---|
| GET | `/depts/tree` | `system:dept:read` |
| GET | `/depts` | `system:dept:read` |
| POST | `/depts` | `system:dept:manage` |
| PATCH | `/depts/:id` | `system:dept:manage` |
| DELETE | `/depts/:id` | `system:dept:manage` |

## 用户与授权 `/users` `/roles`

| 方法 | 路径 | 权限码 |
|---|---|---|
| GET | `/users`、`/users/:id` | `system:user:read` |
| POST | `/users` | `system:user:create` |
| PATCH | `/users/:id` | `system:user:update` |
| POST | `/users/:id/roles` | `system:user:update` |
| POST | `/users/:id/reset-password` | `system:user:reset-password` |
| DELETE | `/users/:id` | `system:user:update` |
| GET | `/roles`、`/roles/:id` | `system:role:read` |
| POST/PATCH/DELETE | `/roles…` | `system:role:manage` |
| POST | `/roles/:id/permissions` | `system:role:manage` |
| POST | `/roles/:id/data-scopes` | `system:role:manage` |

角色/权限/数据范围变更会立即失效该角色下所有用户的权限缓存；`SUPER_ADMIN` 的权限与数据范围禁止修改，内置角色禁止删除。

## 字典 `/dicts` `/dict-items`

| 方法 | 路径 | 权限码 |
|---|---|---|
| GET | `/dicts`、`/dicts/:code/items` | `system:dict:read` |
| POST/PATCH/DELETE | `/dicts…` | `system:dict:manage` |
| GET | `/dict-items?dictCode=` | `system:dict:read` |
| POST/PATCH/DELETE | `/dict-items…` | `system:dict:manage` |

## 审计 `/audit-logs`

| 方法 | 路径 | 权限码 |
|---|---|---|
| GET | `/audit-logs`（username/module/action/success/dateFrom/dateTo） | `audit:read` |
| GET | `/audit-logs/modules` | `audit:read` |
| GET | `/audit-logs/:id` | `audit:read` |

数据范围非 ALL 的账号只能看到自己的操作记录；入参中的密码类字段在落库前已脱敏。

## 元数据 `/meta`

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/meta/health` | 免鉴权健康检查 |
| GET | `/meta/permissions` | 全部权限码按模块分组（授权界面用） |
| GET | `/meta/menus` | 当前用户可见菜单（前端动态路由） |
| GET | `/meta/profile` | 当前身份快照 |

## 冒烟测试

```powershell
cd D:\AIWORK\employee-manager
powershell -ExecutionPolicy Bypass -File scripts\smoke-m0.ps1
```

覆盖 24 项：5 个演示账号登录、401/403 拦截、数据隔离（车间经理 7 人 / 班组长 3 人 / 工人 1 人）、字段掩码、新增→编辑（乐观锁）→解密→软删除、Excel 导出、审计查询、菜单裁剪。

> 注意：脚本用 Windows PowerShell 5.1 运行，文件必须带 UTF-8 BOM；`Invoke-WebRequest` 必须加 `-UseBasicParsing`，否则会卡在安全提示上。
# rule.md — Flyknit 员工管理系统 · 架构与开发规范

> 本文件是本项目**唯一的架构与开发规范来源**。所有代码必须符合本文件。
> 需要偏离时：先修改本文件并登记 ADR 编号 → 评审通过 → 再改代码。禁止"先写代码再补规范"。
>
> 关联文件：`task.md`（任务规划与进度台账）、`docs/`（数据库设计、权限矩阵、接口文档）
> 版本：v1.0 ｜ 生效：2026-11-21 ｜ 维护：IT 部门（CTO 审批）

---

## 0. 一句话架构

**Vue3 + Element Plus（中/越/英三语管理端） ↔ NestJS 用例层 ↔ Prisma / MySQL；
REST 与 MCP 是同一个用例层之上的两个薄适配器；
最终权限 = 功能权限码 ∩ 数据范围 ∩ 字段规则，三层缺一不可。**

---

## 1. 技术栈（版本锁定，升级需评审）

| 层 | 选型 | 版本 | 说明 |
|---|---|---|---|
| 运行时 | Node.js | 20 LTS 及以上（本机 24.x 已验证） | 不使用实验性 API |
| 包管理 | pnpm workspace | 10.x | 禁止 npm/yarn 混用，禁止提交 lock 冲突 |
| 后端框架 | NestJS | 10.x | 模块化 + DI + Guard/Interceptor |
| ORM | Prisma | 6.x | 只用 Prisma 访问数据库，禁止裸 SQL（除统计报表，须注释原因） |
| 数据库 | MySQL | 8.0 | 字符集 `utf8mb4` / 排序 `utf8mb4_0900_ai_ci`，时区 `Asia/Ho_Chi_Minh` |
| 前端框架 | Vue | 3.4+ | `<script setup lang="ts">` 组合式 API，禁止 Options API |
| UI | Element Plus | 2.8+ | 禁止手写基础组件（表格/表单/弹窗/树/上传一律用 EP） |
| 状态 | Pinia | 2.x | 按域分 store，禁止把后端数据长期驻留 store |
| 路由 | Vue Router | 4.x | Hash 模式（内网部署免 Nginx rewrite） |
| 国际化 | vue-i18n | 9.x | 中 / 越 / 英三语，禁止硬编码文案 |
| 图表 | ECharts | 5.x | 统计页统一封装 `BaseChart` 组件 |
| 接口文档 | @nestjs/swagger | OpenAPI 3 | 每个 Controller/DTO 必须带 `@ApiTags`/`@ApiProperty` |
| 文件存储 | LocalStorage（M0）→ MinIO（M4） | — | 统一走 `StorageService` 接口，业务代码不感知实现 |
| 缓存/队列 | Redis + BullMQ | 7.x / 5.x | M3 起启用（判分、导出、通知） |

---

## 2. 仓库结构（不得随意增删顶层目录）

```
employee-manager/
├─ rule.md                  # 本文件：架构与规范（唯一来源）
├─ task.md                  # 任务规划与进度台账（每个任务必须回写状态）
├─ apps/
│  ├─ api/                  # NestJS 后端
│  │  ├─ prisma/            # schema.prisma / seed.ts / migrations
│  │  └─ src/
│  │     ├─ core/           # 横切能力：上下文、守卫、数据范围、脱敏、审计、异常
│  │     ├─ common/         # Prisma、工具、通用 DTO
│  │     ├─ modules/        # 业务模块，一个模块一个目录
│  │     └─ adapters/       # http（Controller）/ mcp（Tool）——只做适配
│  └─ web/                  # Vue3 管理端
│     └─ src/{api,views,components,layout,stores,router,locales,directives,utils}
├─ packages/
│  ├─ shared/               # DTO 类型、权限码、错误码、i18n 词条（前后端 + MCP 共用）
│  └─ mcp-server/           # 可独立运行的 MCP 包（stdio / HTTP）
├─ infra/                   # docker-compose、nginx、备份脚本、部署说明
└─ docs/                    # 数据库设计、权限矩阵、接口清单、ADR
```

**依赖方向（单向，禁止反向引用）：**

```
apps/web ──┐
apps/api ──┼──> packages/shared
packages/mcp-server ──> packages/shared
apps/api  ──> packages/mcp-server（仅复用 Tool 定义层，不反向）
```

`packages/shared` 不得引用任何运行时框架（Vue / Nest / Prisma）。

---

## 3. 分层规则（后端）

```
Controller / MCP Tool   ← 适配层：只做参数校验、权限声明、调用用例、结果裁剪
        ↓
Application Service     ← 用例层：唯一的业务逻辑所在地（事务、规则、编排）
        ↓
Repository              ← 数据访问：唯一允许碰 Prisma 的地方，自动注入数据范围
        ↓
Prisma → MySQL
```

### 3.1 硬性禁令（代码评审必查）

1. **Controller 里禁止出现 `prisma.`**，禁止写业务判断超过 3 行。
2. **Service 禁止直接 `prisma.xxx`**，必须走对应 `XxxRepository`。
3. **Service 禁止接收前端传入的 `workshopId / deptId / scope` 作为过滤条件**，一律从 `AuthContext` 取。
4. **禁止在 SQL/查询里绕开 `ScopedRepository`**；确需全量查询（如统计）必须调 `repo.unscoped()` 并在代码注释说明 + 权限码校验。
5. **MCP Tool 禁止写业务逻辑**，只能：校验参数 → 转 Service 入参 → 按 Agent 视图裁剪返回。
6. **禁止在 Controller/Service 里 `throw new Error('...')`**，统一用 `BizException(ERROR_CODES.XXX)`。
7. **禁止跨模块直接引用别人的 Repository**；跨域数据通过对方 Service 暴露的只读方法获取。

### 3.2 新增一个业务模块的标准动作（五步）

```
1) prisma/schema.prisma 加模型 + 索引 → pnpm db:migrate
2) packages/shared 补 DTO 类型与权限码 → pnpm build:shared
3) modules/<name>/：<name>.module.ts / .service.ts / .repository.ts / dto/
4) adapters/http/<name>.controller.ts（声明权限码）+ 注册进 app.module.ts
5) task.md 回写状态 + docs/接口清单更新
```

---

## 4. 权限规则（全系统地基，任何模块不得绕过）

### 4.1 授权公式

```
可见行 = 功能权限码(module:action) ∧ 数据范围(scope) ∧ 字段规则(mask)
```

### 4.2 功能权限码规范

- 格式：`模块:对象:动作`，如 `employee:profile:read`、`exam:paper:publish`。
- 通配：`*`（全部）、`employee:*`（模块全部）、`employee:profile:*`。
- 权限码常量**只能**定义在 `packages/shared/src/permissions.ts`，前后端与 MCP 共用；禁止在业务代码里写字符串字面量判断。
- 后端用 `@RequirePermissions('employee:profile:read')` 声明；前端用 `v-permission="'employee:profile:create'"` 控制按钮。

### 4.3 数据范围

| 类型 | 含义 | 存储 |
|---|---|---|
| `ALL` | 全厂 | `sys_role_data_scope(scope_type='ALL', scope_id=NULL)` |
| `DEPT` | 指定组织节点及其所有下级 | `scope_id = sys_dept.id` |
| `SELF` | 仅本人 | `scope_id = 本人 employee_id` |

- 一个角色可绑多条范围，**同一用户多角色取并集**。
- 组织子树通过 `sys_dept.path`（形如 `/id1/id2/`）做前缀匹配，禁止递归查询。
- 实现位置：`core/data-scope/data-scope.service.ts` → `resolve(ctx)` 返回 `{ all: boolean, deptIds: string[], selfEmployeeId?: string }`；Repository 用 `withScope(where, scope)` 拼接。
- **组织筛选必须是子树语义**：员工实际挂在班组（`dept`）上，前端选车间/部门时不能让 Repository 用 `deptId = 选中值` 精确匹配（结果恒为 0）。标准做法是 Service 先在**本账号可见组织**内展开子树（`EmployeeService.collectDeptSubtree`），再以 `deptIdIn` 下发；列表与导出必须共用同一份筛选逻辑（参考 `modules/employee/employee.service.ts`）。
- **组织层级必须逐级**：工厂(FACTORY) → 车间(WORKSHOP) → 部门(DEPARTMENT) → 班组(TEAM)；顶级只能是工厂，班组不能再有下级。后端由 `DeptService.assertTypeRule` 兜底（前端只做交互约束，禁止只在界面限制），规则表 `CHILD_TYPES` 前后端各一份，改层级时必须同步 `dept.service.ts` 与 `DeptTree.vue` / `DeptFormDialog.vue`。
- **组织树在职人数口径**：`GET /depts/tree` 的 `employeeCount` 是**直属在职人数**（未软删除且 `employmentStatus != RESIGNED`），父子汇总由前端递归；删除组织前的占位校验用含离职的全部人数，防止历史记录失去归属。
- **改上级必须级联**：`PATCH /depts/:id` 改 `parentId` 时重算整棵子树的 `path/level`，并拒绝挂到自身或自己的下级（`ORG_CYCLE`）。前端拖拽只允许 `inner`（换上级），同级顺序走 `sortOrder` 字段，不靠拖拽位置。

### 4.4 字段规则（脱敏）

- 敏感字段：`idCardNo`（身份证/CCCD）、`phone`、`mobile`、`homeAddress`、`permanentAddress`、`bankAccount`。
- 没有 `employee:sensitive:read` 权限时，统一走 `FieldMaskService.maskEmployee()`，输出 `****1234` / `138****8888` 形式。
- 加密存储：`idCardNo` 用 AES-256-GCM，密钥来自 `FIELD_ENCRYPT_KEY` 环境变量，**禁止硬编码**；同时落 `idCardNoMask` 列用于模糊检索。
- 导出接口**必须**单独权限码（`employee:profile:export`）+ 写入审计日志（导出人、字段、条数、筛选条件）。

### 4.5 预置角色（seed 必须包含）

超级管理员 / HR 管理员 / 车间经理 / 部门主管 / 班组长 / 考官 / 员工本人 / 审计只读。

---

## 5. 数据模型规范

1. 表名前缀：`sys_`（系统）、`hr_`（人事）、`rec_`（过程记录）、`exam_`（考试）、`sel_`（评选）、`agent_`（Agent 接入）。
2. 主键：`id CHAR(36)`，`@default(uuid())`；业务唯一键单独建 unique 索引（如 `employee_no`）。
3. 审计字段：所有业务表必须有 `created_at / updated_at / created_by / updated_by`；可删除表加 `deleted_at`（软删除）+ `version INT`（乐观锁）。
4. 多语言字段：`name_zh / name_vi / name_en`，越南语另存 `name_vi_normalized`（去声调，用于搜索排序）。
5. 枚举：优先用 Prisma `enum`（落到 MySQL enum），禁止用魔法数字；状态值含义在 `docs/数据字典.md` 登记。
6. 金额/工时：`DECIMAL(12,2)`，禁止 `FLOAT`。
7. 所有外键必须有索引；高频筛选列（`dept_id`、`employment_status`、`hire_date`）单独建索引。
8. 禁止级联物理删除；删除一律软删除，通过 Service 校验引用关系。
9. 迁移文件必须提交，禁止直接改生产库结构。

---

## 6. API 规范

- 基址：`/api/v1`，资源名复数：`/employees`、`/exam-tasks`。
- 统一响应（由 `TransformInterceptor` 包装）：

```json
{ "code": 0, "message": "ok", "data": {}, "traceId": "..." }
```

- 分页统一 `page`（从 1 开始）、`pageSize`（默认 20，上限 200），返回 `{ items, total, page, pageSize }`。
- 错误码集中在 `packages/shared/src/error-codes.ts`，按域前缀：`AUTH_1xxx`、`EMP_1xxx`、`EXAM_2xxx`、`SYS_9xxx`。
- 写接口（POST/PUT/PATCH）必须支持 `Idempotency-Key` 头（M3 起强制）。
- 时间统一 ISO 8601 带时区；日期字段用 `YYYY-MM-DD`。
- 每个 Controller 必须 `@ApiTags`，每个 DTO 属性必须 `@ApiProperty`，保证 `docs/接口清单.md` 可从 Swagger 复现。

---

## 7. 前端规范

1. 目录：`views/<域>/<页面>.vue`，页面内不含业务计算，复杂逻辑抽 `composables/useXxx.ts`。
2. 列表页统一结构：筛选区（`el-form inline`）→ 操作按钮区 → `el-table` → `el-pagination`；空态、加载态、错误态必须有。
3. 表单统一 `el-form` + `rules`，提交前 `validate()`；新建/编辑复用同一 `XxxFormDialog.vue`。
4. 权限：路由用 `meta.permission` 控制，按钮用 `v-permission` 指令，菜单由后端 `GET /meta/menus` 返回，不在前端硬编码菜单树。
5. 国际化：所有可见文案走 `t('employee.field.name')`；词条放 `locales/zh-CN.ts`、`vi-VN.ts`、`en-US.ts`，**新增词条必须三语同时补齐**。
6. 请求统一走 `api/http.ts`（拦截器：注入 token、统一错误提示、401 跳登录、traceId 透传）。
7. 禁止在组件里拼接接口 URL；接口函数集中在 `api/<域>.ts`。
8. 表格列定义抽到 `columns.ts` 常量，避免模板膨胀。
9. 树形页面（组织架构）：左树右详情，树节点展示"名称 + 类型标签 + 在职人数"；拖拽只允许 `inner` 且用 `allow-drop` 校验层级，落库失败要重新拉树回滚（el-tree 会先本地移动）；展开/收起靠重建树（`:key`），不要动内部 store。三语词条放独立域文件（如 `locales/dept.ts`），由 `locales/index.ts` 合并。

---

## 8. 国际化与本地化（越南场景强制）

- 界面语言：简体中文 / Tiếng Việt / English，默认取浏览器语言，可手动切换并持久化。
- 数据层：员工姓名、部门名称、题干必须双/三语；越南语必须支持声调符号（`utf8mb4`），并保留去声调检索列。
- 日期展示按 `Asia/Ho_Chi_Minh`；导出 Excel 时表头使用当前界面语言。
- 任何"只有中文"的培训/考试材料视为缺陷。

---

## 9. 安全与合规

1. 密码：`bcryptjs` cost ≥ 10；禁止明文、禁止可逆加密；登录失败 5 次锁定 15 分钟。
2. 传输：生产强制 HTTPS；JWT 有效期 8h，refresh 30d，登出即失效（Redis 黑名单，M3 起）。
3. 文件：员工照片/实操视频走签名 URL（15 分钟），存储桶不公开；上传校验类型与大小（图片 ≤ 5MB，视频 ≤ 200MB）。
4. 审计：登录、增删改、导出、权限变更、Agent 调用**全部**写 `sys_audit_log`（谁、何时、对什么、改了什么、IP、UA、traceId）。
5. 越南个人数据保护（Decree 13/2023/ND-CP）：身份证号、住址、照片属个人数据，采集需告知；导出必须可追溯。
6. 禁止把生产数据、密钥、Token 提交进 Git；`.env` 已在 `.gitignore`。

---

## 10. MCP / Agent 接入规则（为后续扩展预留，M0 即须遵守）

### 10.1 设计原则

- **一个用例层，两个适配器**：MCP Tool 与 REST Controller 调用同一个 `Application Service`。
- 新增 Agent 能力的正确做法：`Service 加方法（若不存在）→ packages/mcp-server 注册 Tool → 配 agent_tool_grant → 写 task.md`。**禁止**为 MCP 单独写一套查询逻辑。

### 10.2 工具命名与粒度

- 命名：`<域>.<对象>.<动作>`，如 `employee.profile.get`、`exam.result.summary`；描述用英文 + 中越双语摘要。
- 一个工具只做一件事；返回结构稳定，带 `data / meta / masked_fields`。
- 默认只读；写操作必须 `requires_confirmation=true`，走"返回 confirm_token → 二次调用执行"。

### 10.3 授权与隔离

- Agent 身份：`agent_client(client_id, secret_hash, owner_user_id, status)`。
- **Agent 的数据范围 ⊆ 其 owner 的数据范围**（取交集，不得放大）。
- 敏感字段对 Agent 默认 `MASKED`；要明文需单独授权并留痕。
- 每次调用写 `mcp_call_log`（工具、入参摘要、返回条数、耗时、traceId、脱敏字段）。
- 限流：单 Agent 默认 60 次/分钟；超限返回 `AGENT_429`。

### 10.4 事件

- 领域事件走 Outbox：`exam.attempt.submitted`、`appraisal.effective`、`employee.resigned`、`election.result.published`。
- 事件载荷只含 ID 与摘要，不含敏感字段；订阅方自行回查（带自己的权限）。

---

## 11. 代码风格与提交

- TypeScript `strict: true`；禁止 `any`（确需时用 `unknown` + 类型收窄，并注释）。
- 命名：文件 `kebab-case.ts`；类 `PascalCase`；变量/函数 `camelCase`；常量 `UPPER_SNAKE`；数据库 `snake_case`。
- 注释：公共方法与复杂业务必须写"为什么"，不写"是什么"。
- 提交信息：`<type>(<scope>): <subject>`，type ∈ feat/fix/refactor/docs/chore/test；一次提交只做一件事。
- 分支：`main`（可部署）+ `feat/<模块>-<简述>`；禁止直接推 `main`。
- 提交前必须：`pnpm build` 通过 + `pnpm lint`（M1 起）通过 + `task.md` 状态已更新。

---

## 12. 验收与测试

- 每个模块交付前至少覆盖：正常流程、权限拒绝（403）、数据越权（看不到别的车间）、字段脱敏、参数非法（400）。
- 越权用例必须写进 `docs/权限矩阵.md` 的"验证记录"列。
- 关键接口用 `curl` 或 `.http` 文件留可复现脚本，放 `docs/api-samples/`。
- 冒烟脚本统一放 `scripts/smoke-*.ps1`，输出 `[PASS]/[FAIL]` 行并以退出码反映结果（参考 `scripts/smoke-m0.ps1`、`scripts/smoke-employee.ps1`）。
  **脚本必须存为 UTF-8 with BOM**：Windows PowerShell 5.1 会把无 BOM 的 UTF-8 当 ANSI 解析，脚本里的中文会吞掉后面的引号导致语法错误。

---

## 13. 变更流程

| 变更类型 | 动作 |
|---|---|
| 新增模块 | 按 §3.2 五步，更新 `task.md` + `docs/接口清单.md` |
| 改表结构 | 改 `schema.prisma` → 生成迁移 → 更新 `docs/数据库设计.md` → 通知前端 |
| 改权限模型 | 必须更新本文件 §4 + `docs/权限矩阵.md`，附 ADR |
| 改技术栈 | 提 ADR，CTO 审批 |
| 加 MCP 工具 | 按 §10.1，更新 `docs/mcp-tools.md` |

---

## 14. 禁止清单（违反即打回）

- ❌ Controller 直连 Prisma / Service 直连 Prisma
- ❌ 前端传 `deptId` 当过滤条件绕过数据范围
- ❌ 硬编码中文文案、硬编码权限字符串
- ❌ 明文存储身份证号、密码
- ❌ 物理删除业务数据
- ❌ 为 MCP 单独写一套业务逻辑
- ❌ 不更新 `task.md` 就提交代码
- ❌ 未评审就改本文件
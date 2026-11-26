# M5-03 Agent 鉴权（client_credentials）与数据范围收窄 · 设计方案

> 状态：**口径已确认（2026-11-26，领导确认 4 项均取推荐值）** ｜ 开工登记：2026-11-26 17:49 ｜ 维护：FlyknitBuddy
> 关联：`task.md` M5-03、`rule.md` §10.2 / §10.3、`docs/M5-01MCP Server骨架设计方案.md`（§后续里程碑预留）、`docs/M5-02只读业务工具实现说明.md`

---

## 1. 立项依据

| 来源 | 要求 |
|---|---|
| `task.md` M5-03 | 「Agent 鉴权（client_credentials）与数据范围收窄」 |
| `rule.md` §10.3 | Agent 的数据范围 ⊆ 其 owner 的数据范围（取交集，不得放大）；单 Agent 默认 60 次/分钟，超限 `AGENT_429` |
| `docs/M5-01…设计方案.md` §后续里程碑 | 「M5-03：`client_credentials` OAuth 授权端点与数据范围收窄（本次先用 owner 身份承载，不做范围过滤）」 |

**当前实现的两处不足**（M5-01 的已知欠账）：

1. **长期密钥裸露在每一个请求里**：现在是 `Authorization: Bearer <clientId>.<sk_xxx>`，即 `bcrypt` 原始密钥每次随请求传输，无过期概念；一旦被中间件/日志/抓包留存，只能靠轮换密钥止血，且无法判断"某次调用用的是轮换前后的哪把密钥"。
2. **Agent 与 owner 数据范围完全等同**：`McpRequestAuthService.resolve()` 直接返回 owner 的 `AuthPrincipal`，无法给「只服务某车间/某班组的数据分析助手」这类场景收窄可见范围（做不到最小权限）。

---

## 2. 现状（代码事实）

| 位置 | 事实 |
|---|---|
| `apps/api/prisma/schema.prisma:558` `AgentClient` | 字段：`clientId`、`clientSecretHash`、`name`、`description`、`ownerUserId`（注释已写「数据范围不得超过 owner（rule.md §10.3）」）、`status`、`lastUsedAt`；**无任何范围字段** |
| `apps/api/prisma/schema.prisma:578` `AgentToolGrant` | 工具级授权（`toolName` + `READ/WRITE` + `allowSensitive`），与范围无关 |
| `apps/api/src/mcp/mcp-auth.service.ts:31` | `parseAuthorization()` 只认 `<clientId>.<secret>`，按**第一个** `.` 切分 |
| `apps/api/src/mcp/mcp-auth.service.ts:51` | `authenticate()` → `bcrypt.compare` → 校验 `status===1` → 读 grants（每次调用都查库） |
| `apps/api/src/mcp/mcp-request-auth.service.ts:24` | `resolve()` 用 `AccessService.resolve(ownerUserId)` 还原 owner 身份，`RequestAuth` 的 `scope` 就是 owner 的 `ResolvedScope` |
| `apps/api/src/core/access/access.service.ts:24` | `AccessService.resolve()` 聚合角色/权限/数据范围，**结果缓存 60s**；`:63` `buildScope()` 把 DEPT 展开为子树 id 集合，`all=false` 时 `selfEmployeeId` 回落到用户本人 |
| `apps/api/src/core/data-scope/data-scope.service.ts:17` | 各业务 Service 只消费 `ResolvedScope`（`all / deptIds / selfEmployeeId`）拼 where |
| `apps/api/src/mcp/mcp-http.handler.ts` | raw express handler，鉴权在 `createMcpHttpHandler()` 内、JSON-RPC 之前 |
| `apps/api/src/main.ts:42` | `httpInstance.all(mcpPath, createMcpHttpHandler(...))`，MCP 不进 Nest 路由链 |
| `apps/api/package.json:26` | `@nestjs/jwt ^10.2.0` 已在依赖内（员工登录用），`app.module.ts:32` `JwtModule.registerAsync` 全局注册，密钥来自 `JWT_SECRET` |

**结论**：范围收窄的落点很干净 —— 只要 `McpRequestAuthService.resolve()` 返回的 `scope` 换成「owner ∩ agent 配置」的结果，7 个只读工具与后续所有工具**无需改动**（它们本来就走 `DataScopeService`）。令牌层则要动 `parseAuthorization()` 与 `authenticate()` 两个口子。

---

## 3. 目标与非目标

**目标**

1. 提供 OAuth 2.0 `client_credentials` 令牌端点，MCP 请求改用短期 `access_token`；密钥只用于换 token，不再每次随请求传输。
2. `agent_client` 增加数据范围配置（继承 / 指定部门 / 仅本人三档），与 owner 范围取交集，**只能收窄不能放大**。
3. 令牌具备生命周期：过期、客户端停用、密钥轮换三种情况**立即失效**。
4. 旧 `Bearer <clientId>.<secret>` 保留兼容开关，存量客户端与 `mcp-probe.mjs` 不被打破。

**非目标**

- 字段脱敏与 `mcp_call_log` 审计增强 → M5-04；
- 写操作 `confirm_token` 两步确认 → M5-05；
- 多 owner / 多租户、按工具维度分别设范围 → 本期不做（工具维度已有 `AgentToolGrant`）。

---

## 4. 方案设计

### 4.1 令牌端点（client_credentials）

```
POST /mcp/oauth/token
Content-Type: application/x-www-form-urlencoded

grant_type=client_credentials&client_id=agt_demo_hr&client_secret=sk_xxxxx
```
也接受 HTTP Basic：`Authorization: Basic base64(client_id:client_secret)`（两处都给时**以 body 为准**，避免歧义）。

成功 `200`：

```json
{
  "access_token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9....",
  "token_type": "Bearer",
  "expires_in": 900,
  "scope": "employee.search employee.get_profile ..."
}
```

失败沿用项目统一错误体（`code/message/…`），HTTP 状态按错误码映射：

| 场景 | 错误码 | HTTP |
|---|---|---|
| 缺 `grant_type` 或不为 `client_credentials` | `9001` 参数校验失败 | 400 |
| `client_id` / `client_secret` 缺失 | `9001` | 400 |
| 客户端不存在 / 密钥不符 / 已停用 | `9101` `AGENT_UNAUTHORIZED` | 401 |
| 频率超限（若本期做限流） | `9106` `AGENT_RATE_LIMITED` | 429 |

**Token 结构（JWT HS256，无状态）**：

```json
{ "typ": "agent", "cid": "<agent_client.id>", "clientId": "agt_demo_hr",
  "sfp": "<sha256(clientSecretHash) 前 16 位>", "iat": 1790000000, "exp": 1790000900 }
```

- 签名密钥：新增环境变量 `MCP_TOKEN_SECRET`，**未配置时回落 `JWT_SECRET`**；`MCP_TOKEN_TTL_SECONDS` 默认 `900`（15 分钟）。不回落到员工 JWT 的风险由 `typ:"agent"` + 员工侧 `JwtAuthGuard` 不校验 `typ` 的反向考虑一并在验收项 A6 覆盖（员工 token 带 `typ!=='agent'`，MCP 侧直接拒绝）。
- `sfp`（secret fingerprint）：让**密钥轮换即时失效**，不必新增 `credentialRotatedAt` 字段，也不依赖 `updatedAt`（`lastUsedAt` 写入会污染 `updatedAt`）。
- **范围配置不进 token**：token 只证明"是谁"，范围每次从库里读 —— 这样改范围/停用/撤授权都是即时生效，不会出现"旧 token 还带着旧范围"的窗口。

### 4.2 鉴权链改造（`mcp-auth.service.ts`）

`parseAuthorization()` 改为两段式识别，保持单入口：

```
Bearer <token>
  ├─ token 含 2 个 "."（JWT 三段） → verify 签名/exp/typ → 查库校验 status/sfp/grants
  └─ 否则 → 旧格式 <clientId>.<secret> → 原 bcrypt 逻辑（受开关控制）
```

- `verifyAccessToken()`：`JwtService.verifyAsync`（`algorithms: ['HS256']`，separate secret）→ 取 `cid` → `repo.findById(cid)` 读 `status`、`clientSecretHash`、`ownerUserId`、`grants` → `sfp` 比对 → 组 `McpPrincipal`。任何一步失败 → `9101`，**不区分原因**（与 `:57` 现有口径一致，防枚举）。
- 旧格式允许开关：`MCP_LEGACY_BEARER`（默认 `true`），关掉后旧格式一律 `9101`，`mcp-probe.mjs` 用 `--legacy` 参数覆盖这一段。
- `lastUsedAt` 的 60s 节流（`:76`）保留，逻辑不变。
- stdio 入口（`stdio.ts`）继续用 `EM_MCP_CLIENT_ID` / `EM_MCP_CLIENT_SECRET` 直接 `authenticate()`（本机进程，无网络暴露），**不改成换 token**；这样 stdio 不受 TTL 影响，长期运行的本地客户端不会半夜掉线。

### 4.3 数据范围收窄

**表结构变更**（`agent_client` 三列 + 一个枚举）：

```prisma
enum AgentScopeMode {
  INHERIT   // 默认：与 owner 完全一致（等于今天的行为）
  DEPT      // 限定在指定部门子树 ∩ owner 范围
  SELF      // 仅 owner 本人对应员工的档案
}
model AgentClient {
  // …现有字段不动…
  scopeMode    AgentScopeMode @default(INHERIT)
  scopeDeptIds Json?          // DEPT 模式下的部门 id 数组（订阅根节点，运行时展开子树）
  @@index([scopeMode])
}
```

**收窄算法**（新增 `McpScopeNarrowService.narrow(ownerScope, client): ResolvedScope`）：

```
owner = AccessService.resolve(ownerUserId).scope      // 可能 all=true

switch (client.scopeMode):
  INHERIT: return owner
  DEPT:
     base  = 展开 scopeDeptIds 的子树（AccessRepository.findDescendantDeptIds，path prefix）
     dept  = owner.all ? base : base ∩ owner.deptIds
     return { all:false, deptIds: dept, selfEmployeeId: null }      // 不给「本人」
  SELF:
     return { all:false, deptIds: [], selfEmployeeId: owner.employeeId /* 库里取 user.employeeId */ }
```

要点：

- **`all` 永不外放**：只有 `INHERIT` 且 owner 是 `all` 时才 `all=true`；`DEPT/SELF` 一律 `all=false`。
- **交集为空不报错**：返回 `deptIds: []`，`DataScopeService.employeeWhere()` 会生成 `{ id: { in: [] } }`（`:22` 已有此分支），工具返回空列表 —— 语义正确且无需在工具层加判断。
- **越权配置在写入时就拒绝**：`Create/UpdateAgentClient` 时校验 `scopeDeptIds ⊆ owner 子树`，越界 → 新错误码 `9105 AGENT_SCOPE_DENIED（403）`；`DEPT` 模式必须至少 1 个部门，`INHERIT/SELF` 忽略 `scopeDeptIds`（清空）。
- **落点唯一**：`McpRequestAuthService.resolve()` 里在拿到 owner `principal` 后套一层 `narrow()`，并把 `dataScopes` 同步替换为收窄后的表示（`DEPT` → 逐个 `{scopeType:'DEPT', scopeId}`），供 `meta` 与 M5-04 审计使用。工具层、`DataScopeService`、各业务 Service **零改动**。

### 4.4 前端（`apps/web/src/views/system/AgentClientList.vue`）

- 创建/编辑抽屉加「数据范围」：`el-radio-group`（继承主体账号（默认）/ 指定部门 / 仅本人）+ `el-tree-select` 多选部门（数据源 `deptApi.tree()`，已存在 `apps/web/src/api/dept.ts:51`）；选「指定部门」时必填。
- 列表加「数据范围」列：继承 / 指定部门（N 个）/ 仅本人。
- 三语词条 `agent.form.scope.*`、`agent.scope.*` 补 zh/vi/en；后端错误码 `9105` 三语齐全。
- 详情/编辑回显 `scopeMode` 与部门名称（后端返回 `scopeDeptNames` 便于渲染）。

### 4.5 日志与审计

- 令牌签发成功写一条 `AuditService` 审计（动作 `agent.token.issue`，记录 `clientId`、`ip`、`ttl`，**不记 token 与密钥**）；签发失败（9101）记 warn 日志，5 分钟聚合一行，避免爆破刷日志。
- `mcp_call_log` 本期不加列（脱敏与审计增强属 M5-04）；`McpCallContext` 增 `scopeMode` 字段，M5-04 落库时直接可用。

### 4.6 兼容与迁移

- `prisma migrate` 新增一个迁移：`AgentScopeMode` 枚举 + `agent_client.scopeMode`（默认 `INHERIT`）+ `scopeDeptIds`。**存量 `agt_demo_hr` 行为完全不变**。
- `.env` 新增 `MCP_TOKEN_SECRET`（可选，缺省用 `JWT_SECRET`）、`MCP_TOKEN_TTL_SECONDS=900`、`MCP_LEGACY_BEARER=true`；`.env.example` 同步。
- `scripts/mcp-probe.mjs` 扩展：**默认走新链路**（先换 token 再调工具），`--legacy` 跑旧 Bearer 兼容段，两段都要 PASS。

### 4.7 限流（`rule.md` §10.3 要求，是否本期做待确认）

内存滑动窗口（`Map<agentClientId, number[]>`，单实例足够；多实例上线时再换 Redis）：60 次/60s，超限 → `9106 AGENT_RATE_LIMITED（429）`，`Retry-After` 头给剩余秒数。**本期同批做**成本约 1 个 service + 3 条探针；若领导希望 M5-03 保持"只做鉴权与范围"，则移到 M5-04 一并做。

---

## 5. 接口契约（`packages/shared`）

```ts
// types.ts
export type AgentScopeMode = 'INHERIT' | 'DEPT' | 'SELF';
export interface AgentClientScopeView {
  scopeMode: AgentScopeMode;
  scopeDeptIds: string[];
  scopeDeptNames: string[];   // 渲染用（按请求语言）
}
export interface AgentTokenResponse {         // POST /mcp/oauth/token
  access_token: string;
  token_type: 'Bearer';
  expires_in: number;
  scope: string;                              // 空格分隔的已授权工具名
}

// error-codes.ts
AGENT_SCOPE_DENIED:   { code: 9105, httpStatus: 403, ...三语 }
AGENT_RATE_LIMITED:   { code: 9106, httpStatus: 429, ...三语 }   // 若本期做限流
```

`AgentClientRow`（`agent-client.service.ts:19`）增加 `scopeMode`、`scopeDeptIds`、`scopeDeptNames`。

---

## 6. 落点清单

| 层 | 文件 | 动作 |
|---|---|---|
| 数据 | `apps/api/prisma/schema.prisma` + 新 migration | `AgentScopeMode`、`scopeMode`、`scopeDeptIds` |
| 共享 | `packages/shared/src/{types,error-codes}.ts` | 上述类型 + `9105/9106` |
| 后端 | `apps/api/src/mcp/mcp-token.service.ts`（新） | 签发/验证 JWT、`sfp` 计算 |
| 后端 | `apps/api/src/mcp/mcp-auth.service.ts` | `parseAuthorization` 两段式、`authenticate` 分流 |
| 后端 | `apps/api/src/mcp/mcp-scope-narrow.service.ts`（新） | `narrow(ownerScope, client)` |
| 后端 | `apps/api/src/mcp/mcp-request-auth.service.ts` | 套 `narrow()`、替换 `dataScopes` |
| 后端 | `apps/api/src/mcp/mcp-http.handler.ts` + `main.ts` | 挂 `POST ${mcpPath}/oauth/token`（raw express，form 解析） |
| 后端 | `apps/api/src/mcp/mcp.module.ts` | 注册新 service、导出 token service |
| 后端 | `apps/api/src/modules/agent-client/{repository,service,dto}` | 范围字段读写 + 越权校验（9105） |
| 后端 | `apps/api/src/core/access/access.repository.ts` | 复用 `findDescendantDeptIds`（若需要，补按 id 取 dept 的方法已有 `findDeptsByIds`） |
| 前端 | `apps/web/src/views/system/AgentClientList.vue`、`api/agent.ts`、三语词条 | 范围配置与列 |
| 验证 | `apps/api/scripts/mcp-probe.mjs` | 新链路 + 旧链路 + 范围用例 |

---

## 7. 验收清单

| # | 用例 | 期望 |
|---|---|---|
| A1 | `POST /mcp/oauth/token` 正确密钥 | 200，`token_type=Bearer`、`expires_in=ttl`、`scope` 为已授权工具名 |
| A2 | 错误密钥 / 不存在的 clientId / 已停用客户端 | 均 `9101`（401），响应体不泄露原因 |
| A3 | `grant_type=password` 或缺参 | `9001`（400） |
| A4 | 用 token 调 `initialize` + 7 个只读工具 | 全 200、无 `isError`，返回与 M5-02 一致 |
| A5 | 篡改签名 / 篡改 `exp` 为过期 / `typ` 改为 `user` | 均 `9101` |
| A6 | 用员工登录 JWT 调 MCP | `9101`（`typ` 不匹配），确认两条链路不互通 |
| A7 | 签发 token 后轮换客户端密钥，再用旧 token | `9101`（`sfp` 不匹配） |
| A8 | 签发 token 后停用客户端，再用旧 token | `9101` |
| A9 | `scopeMode=DEPT`（某车间）调 `employee.search` | 结果全部落在该部门子树；`total` 与 owner 全量对比明显收窄 |
| A10 | `scopeMode=SELF` 调 `employee.get_profile` 他人 id | 无数据（`EMPLOYEE_NOT_FOUND` 或空），本人 id 正常 |
| A11 | 创建客户端时 `scopeDeptIds` 超出 owner 范围 | `9105`（403）；`DEPT` 模式不给部门 → `9001` |
| A12 | `MCP_LEGACY_BEARER=true` 下旧 `Bearer clientId.secret` | 仍可调用（兼容）；置 `false` → `9101` |
| A13 | （若做限流）61 次/分钟 | 第 61 次 `9106`（429），`Retry-After` 存在 |
| A14 | 存量 `agt_demo_hr`（`INHERIT`）行为 | 与 M5-02 完全一致（回归） |
| A15 | 前端范围配置三语、保存回显、列表列 | zh/vi/en 无原始 key；越权配置前端有提示 |
| A16 | `@em/shared build`、`@em/api build`、`@em/web type-check` + `build` | 全绿；`mcp-probe.mjs` 全 PASS |

---

## 8. 风险与回滚

| 风险 | 处置 |
|---|---|
| JWT 无状态 → 撤销依赖查库，每调用仍有一次 `agent_client` 读 + grants 读（M5-01 本来就每次查，无净增） | 可接受；后续量大再加进程内 60s 缓存（与 `AccessService` 同口径） |
| `MCP_TOKEN_SECRET` 未配 → 回落到员工 `JWT_SECRET`，两套 token 共密钥 | `typ` 双向校验（A5/A6）兜住；`.env.example` 明确建议独立配置 |
| `scopeDeptIds` 存 JSON，部门被删后残留 id | 展开时按 `deletedAt: null` 过滤（`access.repository.ts:31` 已有），残留自动失效 |
| 探针改动导致回归 | 新链路默认、旧链路 `--legacy` 分段，任一段失败即整体红 |
| 回滚 | 代码回退一个 commit；数据库列可保留（`scopeMode` 默认 `INHERIT` 不影响旧代码读写），无需立刻回滚迁移 |

---

## 9. 待确认口径（4 项 · 已确认）

> 2026-11-26 领导逐项确认，均取推荐值，下表即实施口径。

| # | 口径 | 确认结果 |
|---|---|---|
| 1 | 令牌形式与有效期 | ✅ JWT HS256、**15 分钟**（`MCP_TOKEN_TTL_SECONDS=900`） |
| 2 | 旧 Bearer 兼容期 | ✅ `MCP_LEGACY_BEARER` **默认开启**，M6 安全自查时关闭 |
| 3 | `DEPT` 收窄是否保留 owner 本人 | ✅ **只给部门**（`selfEmployeeId` 置 null） |
| 4 | 60 次/分钟限流 | ✅ **本期同批做**（`9106 AGENT_RATE_LIMITED`，内存滑动窗口） |

> 按 数据层 → shared → 后端 → 前端 → 探针 → 构建与三语实测 的顺序实施，每完成一层回写 `task.md`。
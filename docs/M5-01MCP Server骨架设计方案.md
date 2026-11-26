# M5-01 MCP Server 骨架设计方案

- 版本：v1.0（2026-11-26）
- 任务：`task.md` → M5 · M5-01 MCP Server 骨架（stdio + Streamable HTTP）
- 状态：**待领导确认**（确认后登记开工）

---

## 一、目标与范围

### 1.1 本次要做（M5-01）

| # | 能力 | 说明 |
|---|---|---|
| 1 | **传输层两种形态** | ① Streamable HTTP（远程 Agent 接入，与 REST 同进程）；② stdio（本机 Agent 作为子进程拉起） |
| 2 | **Agent 鉴权** | 复用 M5-00 的 `agent_client`（`clientId` + `sk_` 密钥）与 bcrypt 校验，失败返回 `9101 AGENT_UNAUTHORIZED` |
| 3 | **工具列表** | `tools/list` 按「该客户端已授权 ∩ 已实现」返回；工具元数据（三语名称/说明、READ/WRITE、是否敏感、是否需确认）全部取自 `packages/shared/src/mcp-tools.ts` |
| 4 | **工具调用骨架** | `tools/call` 走统一链路：鉴权 → 授权校验（`9102`）→ 执行 → 写 `mcp_call_log`；本次只挂内置工具 `system.ping` 做连通性验证 |
| 5 | **调用日志** | 每次 `tools/call` 落一条 `mcp_call_log`（工具名、耗时、成败、错误码、traceId），并更新 `agent_client.lastUsedAt` |

### 1.2 本次不做（后续里程碑）

- **M5-02**：7 个业务只读工具（`employee.search` 等）——本次脚手架已留注册位，业务实现另行开单。
- **M5-03**：`client_credentials` OAuth 授权端点与数据范围收窄（本次先用 owner 身份承载，不做范围过滤）。
- **M5-04**：字段脱敏策略与日志脱敏（本次只写基础字段，`requestSummary` 暂不落库以免泄露）。
- **M5-05**：写操作 `confirm_token` 两步确认（本次 READ 工具不需要；WRITE 工具在骨架中直接拒绝，提示「待 M5-05」）。

---

## 二、现状与可复用资产

| 资产 | 位置 | 本次用法 |
|---|---|---|
| 客户端表 `agent_client` | `prisma/schema.prisma` 558 行 | 读 `clientId` / `clientSecretHash` / `status` / `ownerUserId`，更新 `lastUsedAt` |
| 授权表 `agent_tool_grant` | 578 行 | 读 `toolName` / `mode` / `allowSensitive` / `requiresConfirmation` |
| 日志表 `mcp_call_log` | 593 行 | 每次调用写一条 |
| 客户端仓储 | `apps/api/src/modules/agent-client/agent-client.repository.ts` | 已有 `findByClientId()` / `findGrants()`，直接复用，不再写第二套 Prisma 查询 |
| 密钥生成与哈希 | `agent-client.service.ts` 94–98 / 224 行 | `agt_` + 12 hex 位；`sk_` + 24 字节 base64url；`bcrypt` cost 10 |
| 工具清单 | `packages/shared/src/mcp-tools.ts` | 名称、分组、模式、敏感、确认标记、三语文案 |
| 错误码 | `packages/shared/src/error-codes.ts` 132–134 | `9101` 未授权 / `9102` 工具未授权 / `9103` 需确认 |
| 全局认证 | `core/guards/jwt-auth.guard.ts` | MCP 端点**不走** JWT，靠 `sk_` 密钥；需要用既有 `@Public()` 或 express 层直挂（见 §4） |

**当前缺口**：`@modelcontextprotocol/sdk` 与 `zod` 未安装（SDK 最新 `1.32.2`，peer 要求 `zod ^3.25 || ^4.0`）。

---

## 三、总体架构

设计原则沿用本项目既有分层：**REST Controller 与 MCP Tool 是同一用例层上的两个薄适配器**，业务逻辑只有一份。

```mermaid
flowchart TD
  A1["远程 Agent（HTTP）"] -->|"POST /mcp<br/>Authorization: Bearer agt_x.sk_y"| B1["StreamableHTTPServerTransport<br/>（stateless）"]
  A2["本机 Agent（stdio 子进程）"] -->|"JSON-RPC over stdin/stdout"| B2["StdioServerTransport"]
  B1 --> C["MCP Gateway<br/>（Nest DI 容器内的同一份实例）"]
  B2 --> C
  C --> D["McpAuthService<br/>clientId + bcrypt 校验"]
  D --> E["McpToolRegistry<br/>授权 ∩ 已实现"]
  E --> F["Tool Handler<br/>（M5-02 起接业务 Service）"]
  F --> G["McpCallLogService<br/>写 mcp_call_log"]
  D -.->|"9101"| H["拒绝"]
  E -.->|"9102 / 9103"| H
```

---

## 四、进程形态与挂载点

### 4.1 Streamable HTTP（与 REST 同进程）

- **不进 Nest 路由链**：MCP 是 JSON-RPC 协议，若走 Nest Controller 会被全局 `ValidationPipe` / `TransformInterceptor`（统一 `{code,data,message}` 包装）/ `AllExceptionsFilter` 破坏报文。因此在 `main.ts` 里拿到 express 实例后直接挂载：
  ```ts
  const instance = app.getHttpAdapter().getInstance();
  instance.all('/mcp', mcpHttpHandler);   // 在 app.listen() 之前
  ```
- **stateless**：`new StreamableHTTPServerTransport({ sessionIdGenerator: undefined })`，每个请求独立建 server 与 transport，响应结束即销毁。理由：Agent 侧无会话粘滞需求，免去 session 存储与多实例扩容问题。代价：不支持服务端主动推送（`GET /mcp` 返回 405），本次不需要。
- **body 解析**：express 已解析 JSON，取 `req.body` 作为 `parsedBody` 传给 `handleRequest(req, res, req.body)`，避免 SDK 内部再读流。
- **端口**：沿用 API 的 `PORT`（默认 3200）。

### 4.2 stdio（本机拉起）

- 独立入口 `apps/api/src/mcp/stdio.ts` → 编译为 `dist/mcp/stdio.js`，`package.json` 加脚本 `"mcp:stdio": "node dist/mcp/stdio.js"`。
- 用 `NestFactory.createApplicationContext(AppModule, { logger: false })` 拿 DI 容器（复用 `PrismaService` / `AgentClientRepository` / `McpAuthService`），**不 listen 端口**。
- **stdout 只跑 JSON-RPC**：入口处把 `console.log/info/debug` 重定向到 `stderr`，Nest logger 关闭；否则任何一行日志都会让客户端解析失败。
- 凭据从环境变量读：`EM_MCP_CLIENT_ID` / `EM_MCP_CLIENT_SECRET`（也接受 CLI 参数），**启动时校验一次**，失败直接退出码 1 并往 stderr 打印 `AGENT_UNAUTHORIZED`。

---

## 五、鉴权设计

### 5.1 凭据格式（建议方案 A）

| 方案 | HTTP 头 | 优点 | 缺点 |
|---|---|---|---|
| **A（推荐）** | `Authorization: Bearer <clientId>.<clientSecret>` | 单头、与 OAuth Bearer 惯例一致、M5-03 平滑演进到 `client_credentials` 的 access token | 需约定分隔符 |
| B | `X-Agent-Id` + `X-Agent-Secret` 双头 | 语义直白 | 部分 MCP 客户端只支持一个自定义头 |
| C | `client_credentials` OAuth 换 token | 最标准 | 属 M5-03，本次做完不划算 |

方案 A 解析：前缀 `Bearer ` 之后按**第一个 `.`** 切分（`agt_` 与 `sk_` 均不含 `.`），任一段缺失或格式不符 → `9101`。

### 5.2 校验流程

```mermaid
sequenceDiagram
  participant C as Agent
  participant T as Transport
  participant A as McpAuthService
  participant R as AgentClientRepository
  C->>T: tools/call (Bearer agt_x.sk_y)
  T->>A: authenticate(clientId, secret)
  A->>A: 格式校验（agt_ / sk_ 前缀）
  A->>R: findByClientId
  R-->>A: client + clientSecretHash
  A->>A: bcrypt.compare(secret, hash)
  alt 不匹配 / status≠1 / 不存在
    A-->>C: 9101 AGENT_UNAUTHORIZED（401）
  else 通过
    A->>R: 更新 lastUsedAt（60s 节流）
    A-->>T: principal{clientId, ownerUserId, grants}
  end
```

要点：

1. **不区分**「客户端不存在」「密钥错」「已停用」，统一 `9101`（与 `JwtAuthGuard` 的取法一致，避免枚举探测）。
2. **bcrypt** 比对统一耗时；`status !== 1` 在比对**之后**判断，防止按响应时间判断账号是否存在。
3. **失败也写日志**：`mcp_call_log` 记 `success=false` + `errorCode=9101`，`agentClientId` 若能定位到客户端就写，否则写 `system` 占位（见 §7 约束）。
4. `lastUsedAt` 节流：同一客户端 60 秒内只写一次，避免每次调用都产生一次 UPDATE。

---

## 六、工具列表与调用

### 6.1 工具注册表

```ts
interface McpToolHandler {
  name: string;                       // 与 MCP_TOOLS 中的 name 一致
  def: McpToolDef;                    // 三语文案与模式
  inputSchema: Record<string, z.ZodTypeAny>;
  handler(principal: McpPrincipal, args: unknown, ctx: McpCallContext): Promise<McpToolResult>;
}
```

- 注册表 `MCP_TOOL_HANDLERS` 首批只含 **`system.ping`**；M5-02 起每个业务工具在此追加一行，不需要改网关。
- 新增 shared 工具定义 `system.ping`：`group: 'system'`、`mode: 'READ'`、`sensitive: false`、`requiresConfirmation: false`，三语名称「连通性测试 / Kiểm tra kết nối / Ping」，入参 `{}`，返回 `{ pong: true, clientId, serverTime }`。
- 工具名在 `MCP_TOOLS` 中**只追加不改名**（已有文件头注释的硬约束），因此授权页会自动多出一个 `system.ping` 项，属预期。

### 6.2 `tools/list` 口径（建议方案 A）

| 方案 | 返回内容 | 评价 |
|---|---|---|
| **A（推荐）** | 已授权 ∩ 已实现 | 最小信息暴露；Agent 看到的就是能用的 |
| B | 全部已实现工具，未授权项标红 | Agent 会反复试错，且泄露系统能力面 |

`tools/list` 返回的 `description` 取**请求语言**（按请求 `Accept-Language` 或入参 `locale`，缺省中文）；三语文案都已就绪。

### 6.3 `tools/call` 判定顺序

1. 工具名不在注册表 → 错误「工具未实现」（新增 `9104 AGENT_TOOL_NOT_IMPLEMENTED`，三语）。
2. 在注册表但**未授权** → `9102`。
3. `def.mode === 'WRITE'` 且 `requiresConfirmation` → `9103`（本次不实现 confirm 流程，直接提示待 M5-05）。
4. `def.sensitive && !grant.allowSensitive` → `9102` 并注明「缺敏感字段授权」。
5. 执行，捕获异常 → `success=false` 记日志，错误码透传。

### 6.4 返回体

统一 `content: [{type:'text', text: JSON.stringify(payload)}]` + `structuredContent`（SDK 现代写法），错误用 `isError: true` 而非抛异常，保证 Agent 侧能读到结构化错误码。

---

## 七、调用日志（为 M5-04 铺路）

写 `mcp_call_log`：`toolName`、`latencyMs`、`success`、`errorCode`、`traceId`（取 `x-trace-id`，stdio 模式自生成 uuid）。

**约束**：
- `requestSummary` 本次**不写**（脱敏规则属 M5-04），留空；
- `maskedFields` 留空；
- 鉴权失败时若无法定位客户端，用环境占位 `agentClientId` 会违反外键 → 此类日志**只在能定位到客户端时写入**，鉴权失败一律写应用日志（`Logger.warn`）+ 计数，待 M5-04 建独立审计表再补。
- 日志写失败**不得影响**工具调用结果（try/catch 吞掉并 `Logger.error`）。

---

## 八、配置项

| 变量 | 默认 | 说明 |
|---|---|---|
| `MCP_HTTP_ENABLED` | `true` | 是否挂载 `/mcp` |
| `MCP_HTTP_PATH` | `/mcp` | HTTP 端点路径 |
| `MCP_SERVER_NAME` | `employee-manager-mcp` | `serverInfo.name` |
| `EM_MCP_CLIENT_ID` | 空 | stdio 模式凭据 |
| `EM_MCP_CLIENT_SECRET` | 空 | stdio 模式凭据 |
| `MCP_TRUST_PROXY` | `false` | 取真实 IP 用（日志留痕） |

---

## 九、文件清单

### 新增

| 文件 | 内容 |
|---|---|
| `apps/api/src/mcp/mcp.module.ts` | 汇聚 `McpAuthService` / `McpToolRegistry` / `McpCallLogService`，导出给 HTTP 与 stdio 两个入口 |
| `apps/api/src/mcp/mcp-auth.service.ts` | 凭据解析、bcrypt 校验、`lastUsedAt` 节流 |
| `apps/api/src/mcp/mcp-tool.registry.ts` | 工具处理器注册表 + `system.ping` |
| `apps/api/src/mcp/mcp-gateway.ts` | 建 `McpServer`、挂 `tools/list` + `tools/call`、统一错误映射 |
| `apps/api/src/mcp/mcp-http.handler.ts` | `handleRequest` 包装：方法校验、`parsedBody`、CORS/Allow 头、405 处理 |
| `apps/api/src/mcp/mcp-call-log.service.ts` | 写 `mcp_call_log` |
| `apps/api/src/mcp/stdio.ts` | stdio 入口（重定向 stdout 日志、启动前校验凭据） |
| `apps/api/scripts/mcp-probe.mjs` | 探针：HTTP + stdio 全链路断言（不依赖测试框架） |
| `docs/M5-01MCP Server骨架设计方案.md` | 本文档 |

### 修改

| 文件 | 改动 |
|---|---|
| `packages/shared/src/mcp-tools.ts` | 追加 `system.ping` 定义 |
| `packages/shared/src/error-codes.ts` | 追加 `AGENT_TOOL_NOT_IMPLEMENTED: 9104`（三语） |
| `apps/api/src/main.ts` | 读取 `MCP_HTTP_ENABLED`，`listen` 前挂 `/mcp` |
| `apps/api/src/modules/agent-client/agent-client.repository.ts` | 追加 `touchLastUsed(id)` |
| `apps/api/package.json` | 加 `@modelcontextprotocol/sdk`、`zod`，脚本 `mcp:stdio` |
| `task.md` | 台账登记与回写 |
| `docs/接口清单.md`（可选） | 补 `/mcp` 一节 |

---

## 十、验收标准

1. `pnpm --filter @em/shared build`、`cd apps/api && npx tsc -p tsconfig.build.json --incremental false`、`pnpm --filter @em/web type-check`、`pnpm --filter @em/web build` 全部退出码 0。
2. **HTTP 探针**（`node apps/api/scripts/mcp-probe.mjs`）全 PASS：
   - 无 `Authorization` → 401 + `9101`
   - 错密钥 → 401 + `9101`
   - `initialize` → 200，`serverInfo.name = employee-manager-mcp`
   - `tools/list`（已授权 `system.ping`）→ 含且仅含 `system.ping`
   - `tools/list`（新建未授权客户端）→ 空数组
   - `tools/call system.ping` → `{pong:true, clientId:"agt_demo_hr"}`
   - `tools/call employee.search`（未实现）→ `9104`；给未授权客户端调 `system.ping` → `9102`
   - `GET /mcp` → 405；非法 JSON → 400（JSON-RPC parse error）
3. **stdio 探针**：`EM_MCP_CLIENT_ID/SECRET` 正确时 `initialize` + `tools/list` 正常；凭据错误时进程退出码 1，stderr 含 `9101`；stdout 除 JSON-RPC 外无任何杂字节。
4. **日志落库**：每次 `tools/call` 后 `mcp_call_log` 新增一条，`success` / `latencyMs` / `errorCode` 正确；`last_used_at` 在首次调用后更新。
5. **不影响既有功能**：M5-00 的客户端管理页、REST 接口 24 项冒烟不回归；`/api/v1/health` 正常。
6. 台账回写 + 提交（一个 commit）。

---

## 十一、风险与对策

| 风险 | 影响 | 对策 |
|---|---|---|
| SDK 依赖 express 5，本项目 Nest 用 express 4 | 类型不兼容或运行时行为差异 | 传输层只依赖 Node `IncomingMessage`/`ServerResponse`，不 `import express`；tsc 若报类型冲突用窄类型适配层（`as unknown as` 包裹一处，加注释说明） |
| `/mcp` 直挂绕过 Nest 管道 | 现有中间件（trace、日志）不生效 | 在 handler 内自行生成/透传 `traceId`，并写入调用日志 |
| SDK 1.32 的 `registerTool` 与 zod 版本差异 | 编译期类型报错 | 先装 `zod@^3.25`（SDK 首选），若类型报错再升 v4，只改注册表单处 |
| stdio 模式 Nest 容器带起全部模块 | 启动慢（~1s）、日志污染 stdout | `logger:false` + `console` 重定向 stderr；实测启动耗时与首响应延迟 |
| 鉴权失败日志无 `agentClientId` | 无法落 `mcp_call_log` | 本次写应用日志；M5-04 补独立审计表（已在 §7 记录） |
| 工具清单变更影响 M5-00 授权页 | 前端多出一项 | 属预期；实测授权页可见 `system.ping` |

---

## 十二、待领导确认的 3 项

| # | 议题 | 推荐 |
|---|---|---|
| 1 | 鉴权头格式 | **方案 A**：`Authorization: Bearer <clientId>.<clientSecret>` |
| 2 | `tools/list` 返回范围 | **方案 A**：只返回「已授权 ∩ 已实现」 |
| 3 | 端点路径 | **`/mcp`**（根路径，不带 `/api/v1` 前缀，符合 MCP 客户端默认习惯） |

确认后即按 §九 文件清单开工，并在 `task.md` 登记 M5-01。
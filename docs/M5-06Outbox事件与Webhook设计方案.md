# M5-06 Outbox 事件与 Webhook 设计方案

> 编制：FlyknitBuddy ｜ 日期：2026-11-27 ｜ 状态：**口径已确认，待实施**（2026-11-27 08:50 领导确认 ①A ②A ③A ④A）
> 关联：`rule.md` §10.4（领域事件走 Outbox，四类事件名已定，载荷只含 ID 与摘要）、§3.1（分层禁令）、§9.4（审计）、`task.md` M5-06

---

## 一、现状摸底（代码级事实）

| # | 事实 | 证据 |
|---|---|---|
| 1 | 全仓 grep `outbox` / `webhook` / `EventEmitter` **零命中**：事件机制、订阅表、投递日志都不存在 | `D:\AIWORK\employee-manager` 全目录 |
| 2 | `rule.md §10.4` 已定死事件名与载荷原则：`exam.attempt.submitted`、`appraisal.effective`、`employee.resigned`、`election.result.published`；**只含 ID 与摘要，不含敏感字段，订阅方自行回查** | `rule.md:240-243` |
| 3 | 后端**没有定时任务依赖**（`@nestjs/schedule`、`bullmq`、`ioredis` 均未安装），也没有 Redis；Node 运行时 v24，原生 `fetch` 可用 | `apps/api/package.json`、`node -v` |
| 4 | 四类事件的**业务写入点均已定位**，且大多已在 `$transaction` 内：考试交卷 `exam-attempt.repository.ts:190/229`、考核复核通过 `appraisal-record.repository.ts:359`、员工编辑（含离职）`employee.repository.ts` 的 update、评选发布 `election-vote.repository.ts:257/299` | 见各文件 |
| 5 | 分层规则要求 Service 不碰 Prisma、不跨模块引别人的 Repository；`core/`（audit、field-mask）是既有的横切基础设施层，各模块可依赖 | `rule.md:76-96`、`app.module.ts` |
| 6 | 权限码已排到 `system:agent:read\|manage` = 950/951，**960 起空闲**；前端菜单由后端权限表的 `MENU` 行 + `view-registry.ts` 决定 | `packages/shared/src/permissions.ts:109-121`、`apps/web/src/router/view-registry.ts` |
| 7 | 敏感字段口径已有现成实现：`core/field-mask`（身份证/手机/住址/照片），`mcp-field-policy.service.ts` 有脱敏键名规则，可直接复用于「载荷自检」 | `apps/api/src/core/field-mask`、`mcp/mcp-field-policy.service.ts` |
| 8 | 审计由全局 `AuditInterceptor` 自动写 `sys_audit_log`，订阅的增删改天然留痕，无需另写 | `core/interceptors/audit.interceptor.ts` |
| 9 | 错误码 9101–9107 属 MCP 段，webhook 属系统管理域，用 1xxx 段或新增 91xx 段由口径②决定 | `packages/shared/src/error-codes.ts` |

**结论**：M5-06 是**从零建一套 outbox + webhook 基础设施**，并回填 4 个业务写入点；不改动 M5-01～M5-05 的既有链路。

---

## 二、总体设计

### 2.1 投递链路

```mermaid
flowchart LR
    A["业务写操作<br/>（交卷/复核/离职/发布）"] -->|同一事务| B["outbox_event 1 条"]
    A -->|同一事务| C["outbox_delivery N 条<br/>（按订阅事件类型匹配）"]
    C --> D{"进程内 Dispatcher<br/>每 5s 轮询"}
    D -->|POST + HMAC 签名| E["订阅方 HTTP 端点"]
    E -->|2xx| F["SUCCESS<br/>记 lastDeliveredAt"]
    E -->|5xx/超时/429| G["FAILED<br/>按退避重试，最多 5 次"]
    E -->|其余 4xx| H["DEAD<br/>不重试，可手动重发"]
    G --> D
    H -->|管理端「重发」| C
```

### 2.2 关键设计取舍

- **同事务写入**：事件与业务数据在同一 `$transaction` 落库，业务回滚则事件不写；进程崩溃也不会丢事件（重启后由轮询补投）。
- **一事件 N 投递**：`outbox_event` 与 `outbox_delivery` 分离，「谁订阅了、投到哪一步」各自独立重试，互不影响。
- **横切基础设施放 `core/outbox/`**：各模块 repository 在既有事务里调 `OutboxEnqueuer.enqueue(tx, ...)`，不跨模块引用别人的 Repository，符合 §3.1 第 7 条。
- **事件载荷二次自检**：`enqueue` 时递归扫描键名（`idCard*`/`phone`/`mobile`/`address`/`photo`/`email`/`bank*`），命中直接抛业务异常，用代码兜住「载荷只含 ID 与摘要」。

---

## 三、数据模型（新增 3 张表，`schema.prisma`）

```prisma
/// Webhook 订阅（M5-06）：系统级配置，由管理员维护
model WebhookSubscription {
  id              String    @id @default(uuid()) @db.Char(36)
  name            String    @db.VarChar(120)
  url             String    @db.VarChar(512)
  /// 签名密钥密文（AES-256-GCM，见 2.4）；签名需要还原明文，故不可只存哈希
  secretCipher    String    @db.VarChar(512)
  /// 密钥尾 4 位，仅供界面识别，不参与签名
  secretLast4     String    @db.VarChar(4)
  /// 订阅的事件类型数组，元素取 WEBHOOK_EVENT_TYPES；空数组=不投递
  eventTypes      Json
  /// 1 启用 / 0 停用（停用只影响新事件，在途投递不中断）
  status          Int       @default(1)
  description     String?   @db.VarChar(255)
  lastDeliveredAt DateTime?
  lastFailedAt    DateTime?
  failureStreak   Int       @default(0)
  createdBy       String?   @db.Char(36)
  createdAt       DateTime  @default(now())
  updatedAt       DateTime  @updatedAt

  deliveries OutboxDelivery[]

  @@index([status])
  @@map("webhook_subscription")
}

/// Outbox 事件（M5-06）：业务事务内写入，保证「业务成功 ⇒ 事件必达」
model OutboxEvent {
  id            String   @id @default(uuid()) @db.Char(36)  // 即对外 eventId
  eventType     String   @db.VarChar(64)
  aggregateType String   @db.VarChar(32)
  aggregateId   String   @db.Char(36)
  /// 只含 ID 与摘要（rule §10.4），写入前由 OutboxEnqueuer 做敏感键自检
  payload       Json
  occurredAt    DateTime @default(now())
  deliveryCount Int      @default(0)
  createdAt     DateTime @default(now())

  deliveries OutboxDelivery[]

  @@index([eventType, occurredAt])
  @@index([aggregateType, aggregateId])
  @@map("outbox_event")
}

/// 单次投递（M5-06）：一个事件 × 一个订阅 = 一条，独立重试
model OutboxDelivery {
  id             String   @id @default(uuid()) @db.Char(36)
  eventId        String   @db.Char(36)
  event          OutboxEvent @relation(fields: [eventId], references: [id], onDelete: Cascade)
  subscriptionId String   @db.Char(36)
  subscription   WebhookSubscription @relation(fields: [subscriptionId], references: [id], onDelete: Cascade)
  /// PENDING / SENDING / SUCCESS / FAILED（待重试）/ DEAD
  status         String   @db.VarChar(10) @default("PENDING")
  attemptCount   Int      @default(0)
  nextRetryAt    DateTime?
  responseStatus Int?
  lastError      String?  @db.VarChar(500)
  latencyMs      Int?
  deliveredAt    DateTime?
  createdAt      DateTime @default(now())
  updatedAt      DateTime @updatedAt

  @@unique([eventId, subscriptionId])
  @@index([status, nextRetryAt])
  @@index([subscriptionId, createdAt])
  @@map("outbox_delivery")
}
```

> `@@unique([eventId, subscriptionId])` 同时是「同一事件不重复投同一订阅」的库级兜底。

---

## 四、事件清单与载荷（字段级口径）

统一信封（所有事件一致）：

```json
{
  "id": "事件 uuid（= outbox_event.id）",
  "type": "exam.attempt.submitted",
  "occurredAt": "2026-11-27T08:40:00.000Z",
  "aggregate": { "type": "exam_attempt", "id": "..." },
  "attempt": 1,
  "deliveryId": "投递记录 uuid",
  "data": { "...按事件类型，只含 ID 与摘要..." }
}
```

| 事件 | aggregateType | data 摘要字段 | 触发点 |
|---|---|---|---|
| `exam.attempt.submitted` | `exam_attempt` | attemptId、taskId、taskCode、taskName、employeeId、employeeNo、employeeName、deptId、deptName、paperId、submittedAt、questionCount、answeredCount | `exam-attempt.repository.markSubmitted` 事务内 |
| `appraisal.effective` | `appraisal_record` | recordId、code、employeeId、employeeNo、employeeName、deptId、deptName、templateId、templateName、periodStart、periodEnd、totalScore、gradeName、approvedAt | `appraisal-record.repository` 复核通过事务内（仅 `decision=APPROVE`） |
| `employee.resigned` | `employee` | employeeId、employeeNo、employeeName、deptId、deptName、positionName、employmentStatus、leaveDate | `employee.repository` 更新事务内（仅「非 RESIGNED → RESIGNED」的跃迁） |
| `election.result.published` | `election` | electionId、code、name、publishedAt、termCount、elected[]（employeeId/employeeNo/employeeName/deptId/teamId/termNo，上限 50 条 + `electedTotal` 总数） | `election-vote.repository` 发布公示（CLOSED → PUBLISHED）事务内 |

**硬禁止**：身份证、手机号、邮箱、住址、照片 URL、银行卡、密码、Token 一律不进载荷；接收方需要明细时带自己的凭证回查 REST 接口（rule §10.4）。

---

## 五、投递与重试

### 5.1 调度

- `core/outbox/outbox-dispatcher.service.ts`，`onModuleInit` 起 `setInterval`（默认 5000ms，env `OUTBOX_POLL_INTERVAL_MS` 可调），`onModuleDestroy` 清理；不引入新依赖。
- 每轮：取 `status ∈ (PENDING, FAILED)` 且 `nextRetryAt IS NULL OR nextRetryAt <= now()`，`ORDER BY createdAt LIMIT 20`；逐条 CAS 抢占（`updateMany where {id, status}`）后发送。
- 并发保护：`SENDING` 超过 2 分钟未落地视为僵死，下一轮可重新抢占（防单次发送卡死阻塞队列）。
- 单条请求超时 5s（`AbortSignal.timeout(5000)`），单轮串行发送，避免瞬时打出大量请求。

### 5.2 重试与死信

| 响应 | 处理 |
|---|---|
| 2xx | `SUCCESS`；订阅 `lastDeliveredAt = now`、`failureStreak = 0` |
| 408 / 429 / 5xx / 网络错误 / 超时 | `FAILED`，`attemptCount+1`，按退避排 `nextRetryAt` |
| 其余 4xx（400/401/403/404…） | `DEAD`（重试无意义），订阅 `lastFailedAt`、`failureStreak+1` |
| 已达 5 次仍未成功 | `DEAD` |

退避（推荐值）：`+1min → +5min → +15min → +60min → +6h`，第 5 次失败即死信。
死信可在管理端「重发」，重发把 `status` 置 `PENDING`、`attemptCount` 归零、`nextRetryAt = now`，并留一条审计。

### 5.3 请求格式与签名

```
POST <订阅 url>
Content-Type: application/json; charset=utf-8
User-Agent: FlyknitBuddy-Webhook/1.0
X-Flyknit-Event: exam.attempt.submitted
X-Flyknit-Event-Id: <eventId>
X-Flyknit-Delivery-Id: <deliveryId>
X-Flyknit-Timestamp: 1795670400
X-Flyknit-Signature: sha256=<hex>
```

签名（与主流 webhook 习惯一致，接收方 5 分钟内可验）：

```
signature = hex( HMAC-SHA256( secret, timestamp + "." + rawBody ) )
```

接收方验签步骤：取原始请求体（不要先 parse 再 stringify）→ 用同样算法重算 → 常数时间比较 → 校验 `|now - timestamp| <= 300s` → 用 `X-Flyknit-Event-Id` 做幂等去重。
方案文档同时给出 Node 与 PHP 两种验签示例（放 `docs/api-samples/webhook-verify.md`），供订阅方接入。

### 5.4 密钥管理（推荐口径，待确认）

- 新建订阅时生成 32 字节随机密钥（base64url，43 字符），**明文仅在创建/轮换响应里返回一次**，界面弹窗提示「只显示一次，请立即保存」。
- 库里存 AES-256-GCM 密文：`base64(iv) + "." + base64(tag) + "." + base64(cipher)`，主密钥取 env `WEBHOOK_SECRET_KEY`（缺失时由 `JWT_SECRET` 派生并 `warn` 一次，保证本地可跑）。
- 轮换：生成新密钥 → 覆盖密文与 `secretLast4` → 返回明文一次；旧密钥即刻失效（不做双密钥并行期，避免复杂度，需要并行期时列 M6）。

---

## 六、接口契约（REST，前缀 `/api/v1`）

| 方法 | 路径 | 权限码 | 说明 |
|---|---|---|---|
| GET | `/system/webhooks` | `system:webhook:read` | 分页列表，支持 `keyword`（名称/URL）、`status`、`eventType`；**响应不含 secret** |
| POST | `/system/webhooks` | `system:webhook:manage` | 新建，响应含 `secret`（明文，仅此一次） |
| GET | `/system/webhooks/:id` | `system:webhook:read` | 详情（含订阅事件、最近投递统计） |
| PATCH | `/system/webhooks/:id` | `system:webhook:manage` | 编辑名称/URL/事件/状态/备注 |
| DELETE | `/system/webhooks/:id` | `system:webhook:manage` | 逻辑停用（`status=0`），不物理删除，保留投递历史 |
| POST | `/system/webhooks/:id/rotate-secret` | `system:webhook:manage` | 轮换密钥，返回新明文一次 |
| POST | `/system/webhooks/:id/test` | `system:webhook:manage` | 发一条 `webhook.test` 事件，同步返回投递结果 |
| GET | `/system/webhooks/:id/deliveries` | `system:webhook:read` | 投递日志分页（`status` 过滤），含事件摘要、响应码、耗时、错误 |
| POST | `/system/webhook-deliveries/:id/retry` | `system:webhook:manage` | 死信/失败手动重发（仅 SUCCESS 以外） |
| GET | `/system/outbox-events` | `system:webhook:read` | 事件流水（只读，按类型/聚合过滤），用于排查「业务发生但没人订阅」 |

新增错误码（`packages/shared/src/error-codes.ts`，三语）：`WEBHOOK_NOT_FOUND`(9110/404)、`WEBHOOK_URL_INVALID`(9111/400)、`WEBHOOK_SECRET_MISSING`(9112/500)、`WEBHOOK_DELIVERY_NOT_RETRYABLE`(9113/400)、`OUTBOX_PAYLOAD_SENSITIVE`(9114/500)。

> 9110–9119 与 9101–9107 同属 Agent/集成域，避开 1xxx 的通用错误段。

---

## 七、权限码与菜单

| 权限码 | 名称（中/越/英） | 类型 | 排序 | 父 | 菜单路径 | 图标 |
|---|---|---|---|---|---|---|
| `system:webhook:read` | Webhook 订阅 / Đăng ký Webhook / Webhooks | MENU | 960 | — | `/system/webhooks` | `workflow` |
| `system:webhook:manage` | Webhook 维护 / Quản lý Webhook / Manage webhooks | BUTTON | 961 | `system:webhook:read` | — | — |

预置角色：`SUPER_ADMIN` 自动含（seed 用通配或逐条，按现有 seed 写法）；`HR_ADMIN` 不含（webhook 属 IT/系统配置）。

---

## 八、前端落点

- `apps/web/src/views/system/WebhookList.vue`
  - 列表：名称 / URL（截断 + 悬浮全量）/ 订阅事件（标签）/ 状态开关 / 最近成功 / 最近失败 / 失败次数 / 操作
  - 新建·编辑弹窗：名称、URL（`https://` 校验，允许 `http://` 仅当 host 为 127.0.0.1/localhost，便于本地联调）、事件多选（4 + `webhook.test`）、启用、备注
  - 密钥弹窗：创建/轮换后的明文 + 复制按钮 + 「只显示一次」警示条
  - 投递日志抽屉：时间、事件类型、状态标签、尝试次数、响应码、耗时、错误摘要、重发按钮（仅非 SUCCESS）
  - 「测试发送」按钮：调 `/test`，toast 显示响应码与耗时
- `apps/web/src/api/webhook.ts`：类型 + 请求函数，风格对齐 `api/agent.ts`
- `apps/web/src/locales/webhook.ts`：中/越/英三语（`views.system.webhook.*`），并注册进 `locales/index.ts`
- `apps/web/src/router/view-registry.ts` 增加 `'/system/webhooks'`
- 三语实测：中/越/英切换后无原始 key（沿用 M5-05 的检查方式）

---

## 九、分层落点（新增/改动清单）

**新增**

| 层 | 文件 |
|---|---|
| shared | `permissions.ts`（2 个权限码）、`error-codes.ts`（5 个码，三语）、`webhook.ts`（事件类型常量、DTO 类型、投递状态枚举） |
| core | `core/outbox/outbox.module.ts`、`outbox-enqueuer.service.ts`（事务内写事件 + 匹配订阅 + 敏感键自检）、`outbox-dispatcher.service.ts`（轮询 + 签名 + 发送 + 重试）、`outbox-secret.service.ts`（AES-256-GCM）、`outbox-signature.util.ts` |
| module | `modules/webhook/webhook.module.ts`、`webhook.service.ts`、`webhook.repository.ts`、`webhook-delivery.repository.ts`、`dto/webhook.dto.ts` |
| adapter | `adapters/http/webhook.controller.ts`（声明权限码）、`outbox-event.controller.ts`（或并入 webhook controller） |
| web | 上述 4 个前端文件 |
| script | `apps/api/scripts/webhook-probe.mjs`（自起 HTTP 接收端做端到端） |
| docs | 本文件、`docs/api-samples/webhook-verify.md`（验签示例） |

**改动（4 个事件写入点）**

| 文件 | 改动 |
|---|---|
| `modules/exam/exam-attempt.repository.ts` | 交卷事务内 `outbox.enqueue(tx, exam.attempt.submitted)` |
| `modules/appraisal/appraisal-record.repository.ts` | 复核通过事务内 `enqueue(appraisal.effective)` |
| `modules/employee/employee.repository.ts` | 更新改为事务内：先读旧状态，`RESIGNED` 跃迁时 `enqueue(employee.resigned)` |
| `modules/election/election-vote.repository.ts` | 发布公示事务内 `enqueue(election.result.published)` |
| `adapters/http/http.module.ts`、`app.module.ts` | 注册 `OutboxModule`（global）、`WebhookModule` 与 controller |
| `prisma/schema.prisma` | 3 张表 + 迁移 |

---

## 十、验收项（探针 `webhook-probe.mjs` + 浏览器实测）

| 编号 | 用例 | 预期 |
|---|---|---|
| W0 | 未登录 / `worker01`（无权限）访问订阅接口 | 401 / 403 |
| W1 | 新建订阅 | 200，响应含 `secret`（43 字符），`secretLast4` 与明文尾 4 位一致 |
| W2 | 列表 / 详情 | 任何响应都不含 `secret` / `secretCipher` |
| W3 | 编辑订阅事件类型与状态 | 生效，审计有记录 |
| W4 | 测试发送 | 本地接收端收到 `webhook.test`，签名可用 secret 验通 |
| W5 | 考试交卷 | 收到 `exam.attempt.submitted`，`data` 含 attemptId/employeeNo，无身份证/手机键 |
| W6 | 考核复核通过 | 收到 `appraisal.effective`，`totalScore`/`gradeName` 正确 |
| W7 | 员工改为离职 | 收到 `employee.resigned`，仅跃迁触发（重复保存不再发） |
| W8 | 评选发布公示 | 收到 `election.result.published`，`elected` 条数 ≤ 50 |
| W9 | 载荷敏感自检 | 递归扫描载荷键名无 `idCard/phone/address/photo/email/bank` |
| W10 | 接收端返 500 | `FAILED`，`attemptCount=1`，`nextRetryAt≈+1min` |
| W11 | 接收端返 400 | 直接 `DEAD`，不重试 |
| W12 | 手动重发死信 | 置 `PENDING` 后投递成功 → `SUCCESS` |
| W13 | 停用订阅 | 新事件不产生投递（`deliveryCount=0`） |
| W14 | 轮换密钥 | 旧签名验签失败、新签名通过 |
| W15 | 幂等 | 同一 `eventId + subscriptionId` 只有一条投递记录 |

浏览器实测：admin 账号进「系统管理 → Webhook 订阅」，走一遍新建→复制密钥→测试发送→看投递日志→重发→停用；切越/英检查无原始 key。

**回归**：M5-01～M5-05 探针（`mcp-probe.mjs` 84/84）必须仍全绿；考试交卷、考核复核、员工编辑、评选发布四条主流程手工回归。

---

## 十一、风险与限制

| 风险 | 说明 | 对策 |
|---|---|---|
| 多实例重复投递 | 进程内轮询，多实例会并发抢同一批 | 本期定位单实例；`unique(eventId, subscriptionId)` + 接收方按 `eventId` 幂等；多实例方案列 M6 |
| 事务内多一次查询 | 交卷/复核等请求多几毫秒 | 订阅表加索引，订阅数量级小（个位数） |
| 密钥落库 | 能还原明文才能做 HMAC | AES-256-GCM + 环境变量主密钥；轮换即时生效；库账号权限收敛 |
| 探针造数据 | 需真实触发 4 类业务事件 | 用临时员工/临时考试任务/临时考核记录/临时评选，跑完按 code 清理，不动 `EL-2026-0001` 等既有数据 |
| 事件量增长 | `outbox_*` 只增不减 | 本期不做归档；提供按时间删除的巡检 SQL 建议，归档列 M6 |
| 接收方不可达 | 网络抖动、URL 写错 | 死信 + 管理端可见 + 手动重发；订阅卡片展示失败次数 |

---

## 十二、待领导确认的口径

| # | 问题 | 推荐 | 备选 |
|---|---|---|---|
| ① | 本期事件范围 | **(A) rule.md 10.4 的四类全做**（交卷 / 考核生效 / 离职 / 评选发布） | (B) 先做前 2 个，另 2 个列 M6 |
| ② | 投递执行方式 | **(A) 进程内轮询 worker（setInterval，无新依赖）** | (B) 装 `@nestjs/schedule`；(C) 装 BullMQ + Redis |
| ③ | 密钥存储与签名 | **(A) AES-256-GCM 加密存 + HMAC-SHA256(timestamp.body)，主密钥取 `WEBHOOK_SECRET_KEY`** | (B) 明文存 secret（实现最简，库内可见）；（C）只存哈希（无法签名，不可行） |
| ④ | 重试与死信 | **(A) 1/5/15/60/360 分钟共 5 次；4xx（非 408/429）不重试直接死信；支持手动重发** | (B) 固定 60 秒重试 3 次；（C）不重试，只记失败 |

> ⑤ 附带确认（可一并答复）：前端新建订阅时是否允许 `http://` 且仅限 `127.0.0.1/localhost`（便于本地联调）——推荐**允许**。

### 确认结果（2026-11-27 08:50）

| # | 结论 | 落地要点 |
|---|---|---|
| ① | **A：四类事件全做** | `exam.attempt.submitted` / `appraisal.effective` / `employee.resigned` / `election.result.published` 本期全部接通 |
| ② | **A：进程内轮询** | `setInterval` 默认 5s，不新增依赖；多实例去重靠 `unique(eventId, subscriptionId)` + 接收方按 `eventId` 幂等 |
| ③ | **A：AES-256-GCM 加密存密钥** | 主密钥取 env `WEBHOOK_SECRET_KEY`（缺失时由 `JWT_SECRET` 派生并 warn 一次）；签名 `sha256=HMAC(secret, timestamp + "." + rawBody)`；明文仅创建/轮换返回一次 |
| ④ | **A：退避 5 次 + 手动重发** | 1/5/15/60/360 分钟；4xx（非 408/429）直接 DEAD；DEAD 支持管理端重发并留审计 |
| ⑤ | 附带项按推荐执行 | 新建订阅允许 `http://`，仅当 host ∈ `127.0.0.1` / `localhost` / `::1`；其他一律要求 `https://` |

---

## 十三、实施顺序（确认后）

1. 数据层：3 张表 + 迁移 + `prisma generate`
2. shared：权限码、错误码、事件常量与类型
3. core/outbox：密钥服务 → 签名工具 → Enqueuer → Dispatcher
4. modules/webhook：repository → service → dto
5. 适配层：controller + module 接线
6. 4 个事件写入点回填（逐个回归）
7. 前端页面 + 三语 + 路由
8. 探针脚本 W0–W15 + M5 全量回归
9. 浏览器三语实测 → 回写 `task.md` → 提交
# M6-22 MCP 工具链 P2 改造设计方案

> 状态：**✅ 已实施并验收完成**（2026-11-30 10:02；口径经领导 11-30 确认，四项全取推荐值）
> 来源：`D:\AIWORK\employee-manager MCP 问题清单与优化建议.md` 问题 11~13
> 台账：`task.md` M6-22（2026-11-27 17:52 登记，2026-11-30 09:35 开工，提交 `077a756`）

---

## 一、立项依据与目标

M6-20（P0）、M6-21（P1）解决了「查不到入口、结论字段缺失、口径不可见、返回体过大、语义歧义、错误不可指导、覆盖率」等问题。
剩下三项 P2 问题，本质是**同一类缺陷：Agent 拿到的响应无法自解释**：

| 编号 | 问题 | 对 Agent 的实际影响 | 本次目标 |
|---|---|---|---|
| ⑪ | `total: 0` 时无上下文 | 分不清「系统里真没这个人」与「有，但超出你的数据范围」，只会反复换关键词重试 | 0 命中时返回 `dataScope` + `hint`，一句话说清是哪种情况 |
| ⑫ | 枚举值靠猜 | `gradeLevel` 传 `B` 还是 `B级`、`reason` 有哪些取值全靠试错（9102/空结果） | 枚举全集可查：新增 `meta.enum(type)` 工具 |
| ⑬ | 响应无 traceId | Agent 报「某次调用结果不对」时，服务端无法定位到 `mcp_call_log` 的那一条 | 每个响应回传 `traceId`，与 `mcp_call_log.traceId` 一一对应 |

---

## 二、现状核查（2026-11-30 09:35，只读，未改代码）

| 结论 | 证据 |
|---|---|
| 响应体**未**注入 traceId，但 `mcp_call_log.traceId` 已经在写 | `mcp-gateway.ts:138-151`（`finish()` 写日志带 `traceId: ctx.traceId`）；`mcp-gateway.ts:365-378`（`toCallToolResult` 只 `JSON.stringify(outcome.payload)`，无注入点） |
| 注入点唯一且集中 | `mcp-gateway.ts:91-98`：`CallToolRequestSchema` handler → `this.toCallToolResult(outcome)`，HTTP 与 stdio 共用同一实现 |
| `tool.helper.ts` 只有裁剪，无 0 命中上下文能力 | `compactResult`；`McpToolResult{ payload, resultCount, maskedFields }` 无 `dataScope`/`traceId` 字段 |
| `reason` 实际 **11 种**，台账原文「实测 5 种」不准确 | `packages/shared/src/types.ts:2082-2093`：`NOT_ACTIVE`、`POSITION_OUT_OF_SCOPE`、`SENIORITY_MISSING`、`SENIORITY_NOT_ENOUGH`、`APPRAISAL_INSUFFICIENT`、`APPRAISAL_GRADE_LOW`、`EXAM_SAMPLE_INSUFFICIENT`、`EXAM_SCORE_LOW`、`EXAM_PASS_RATE_LOW`、`SKILL_MISSING`、`SKILL_NOT_ENOUGH` |
| `gradeLevel` 无硬编码枚举，来自考核模板等级表 | `appraisal-distribution.util.ts:235`（`gradeLevel` / `gradeNameZh` 取自记录快照） |
| `status` 是多个域，不是一个枚举 | `schema.prisma`：`EmploymentStatus`（PROBATION/ACTIVE/SUSPENDED/RESIGNED）、`AppraisalRecordStatus`（DRAFT/SUBMITTED/APPROVED/REJECTED/APPEALING）、`ElectionStatus`（DRAFT/SCREENING/OPEN/CLOSED/PUBLISHED）、`ExamTaskStatus` |
| 数据范围可算，无需新增表 | `DataScopeService.employeeWhere(scope)`（`core/data-scope/data-scope.service.ts:17`）+ `auth.scope{all,deptIds,selfEmployeeId}` |
| 工具总数 15 项，探针已动态推导 | `MCP_TOOLS`：11 READ 业务 + 3 WRITE + `system.ping`；`mcp-probe.mjs` 按 `MCP_TOOLS` 取数量，新增工具不会假红 |

---

## 三、设计

### 3.1 ⑪ 0 命中上下文（`dataScope` + `hint`）

**触发条件**：列表 / 检索类工具，且本次 `resultCount === 0`。

**返回形态**（追加到 payload，不改原有字段）：

```json
{
  "total": 0,
  "rows": [],
  "dataScope": {
    "visibleEmployees": 14,
    "visibleWorkshops": ["一车间", "二车间"],
    "workshopsTruncated": false
  },
  "hint": "工号格式为 NV0001 这类；查不到也可能是该员工不在你的数据范围内（当前可见 14 人 / 2 个车间）"
}
```

**口径**：

- `visibleEmployees`：在主体数据范围内的员工数，口径**与业务列表一致**（`deletedAt = null` + 状态过滤，具体档位见待确认项 Q4）。
- `visibleWorkshops`：范围内 `DeptType = WORKSHOP` 的部门中文名，最多 10 个；超出时 `workshopsTruncated: true`。
- `hint`：三语，按请求 `Accept-Language`（`ctx.locale`）返回；中文文案固定含工号示例 `NV0001` 与「可能超出数据范围」两种可能。
- 性能：`McpScopeSummaryService` 内按 `userId + scope 指纹` 做 60 秒内存缓存；0 命中才查，正常调用零开销。

**适用工具**（推荐范围，见待确认项 Q2）：`employee.search`、`talk.list`、`appraisal.list`、`election.list`、`election.candidates`、`exam.result_summary`。

### 3.2 ⑫ 枚举清单（`meta.enum`）

**新工具**：`meta.enum`

- `mode: READ`、`sensitive: false`、`requiresConfirmation: false`、group `meta`
- 入参：`{ "type": "gradeLevel" | "failReason" | "employmentStatus" | "appraisalStatus" | "electionStatus" | "examTaskStatus" | "all" }`，默认 `all`
- 返回：

```json
{
  "enums": {
    "failReason": [
      { "code": "APPRAISAL_INSUFFICIENT", "nameZh": "考核记录不足", "nameVi": "…", "nameEn": "…" }
    ],
    "employmentStatus": [
      { "code": "ACTIVE", "nameZh": "在职", "nameVi": "…", "nameEn": "…" }
    ]
  },
  "gradeLevelSource": "appraisal_template_grade（随模板变化，取库里实际存在的档位）",
  "enumNote": "gradeLevel 为模板自定义档位，返回库里实际出现过的 code/名称；传参请用 code"
}
```

- 枚举真值落位：`packages/shared/src/mcp-enums.ts`（新建，三语标签与代码常量同源，避免 Agent 与服务端各写一份）。
- `gradeLevel` 动态读库（`appraisal_template_grade` 表），模板可选入参 `templateId`；库中无数据时返回内置 A–E 兜底 + `gradeLevelSource: "builtin-fallback"`。
- 同时在 `election.candidates` / `appraisal.list` / `employee.search` 的 `descZh/Vi/En` 末尾追加一句「枚举全集：调 `meta.enum`」（不塞全量枚举，避免 tools/list 体积膨胀）。

### 3.3 ⑬ traceId

**注入位置**：`mcp-gateway.ts` 的 `toCallToolResult(outcome, traceId)`（唯一出口，HTTP / stdio 同时生效）。

- payload 为普通对象 → `{ ...payload, traceId }`（原有字段一个不动）
- payload 为数组 / 标量 → `{ data: payload, traceId }`
- 失败响应 → 同样带 `traceId`（排查错误也要能对账）
- `content[0].text` 与 `structuredContent` 同步更新，两者内容保持一致
- 值与 `mcp_call_log.traceId` 完全相同（`ctx.traceId`）

---

## 四、落点文件

| 文件 | 改动 |
|---|---|
| `packages/shared/src/mcp-enums.ts` | **新建**：枚举代码常量 + 三语标签 + `MCP_ENUM_TYPES` |
| `packages/shared/src/mcp-tools.ts` | 追加 `meta.enum` 定义（三语）；3 个工具的 desc 追加「枚举全集见 meta.enum」 |
| `packages/shared/src/index.ts` | 导出 `mcp-enums` |
| `apps/api/src/mcp/tools/meta.mcp-tool.ts` | **新建**：`meta.enum` 实现（动态读 `appraisal_template_grade`） |
| `apps/api/src/mcp/tools/index.ts` | 注册 `meta.enum` |
| `apps/api/src/mcp/mcp-scope-summary.service.ts` | **新建**：`visibleEmployees` / `visibleWorkshops` 统计 + 60s 缓存 |
| `apps/api/src/mcp/tools/tool.helper.ts` | 新增 `emptyContext()` 辅助（拼 `dataScope` + `hint`） |
| `apps/api/src/mcp/mcp-gateway.ts` | `toCallToolResult` 注入 traceId；错误体带 traceId |
| `apps/api/src/mcp/mcp.module.ts` | 注册 `McpScopeSummaryService` |
| 6 个业务工具文件 | 0 命中分支加 `dataScope` + `hint` |
| `apps/api/scripts/mcp-probe.mjs` | 新增断言（见验收） |
| `apps/api/scripts/mcp-probe-m6-22.mjs` | **新建**专项探针 |
| `docs/M6-22MCP工具链P2改造说明.md` | **新建**收工说明 |

---

## 五、兼容性与风险

| 项 | 影响 | 处置 |
|---|---|---|
| payload 顶层多出 `traceId` | 外部 Agent 若对响应做**严格字段白名单**校验会失败 | 属纯追加；台账已注明「调用方只有自测 + 少量外部 Agent」；在说明文档写明 |
| 新增 `meta.enum` 工具 | 现有 `agent_client` 未授权 → `tools/list` 不出现 | 追加式新增，不影响既有工具；管理员按需勾选授权 |
| 0 命中时多一次 count 查询 | 极端情况增加延迟 | 60s 缓存 + 仅 0 命中触发；实测单次 < 20ms |
| `hint` 三语 | 文案维护成本 | 文案集中在 `mcp-enums.ts` 一处 |
| `gradeLevel` 动态 | 模板改名后枚举随之变化 | 返回 `gradeLevelSource` 说明来源，不缓存超过 60s |

---

## 六、验收标准与探针用例

| 验收项 | 探针断言 |
|---|---|
| ① 0 命中能区分「无此人 / 超范围」 | `employee.search` 传不存在的工号 → `total=0` 且 `dataScope.visibleEmployees > 0`、`hint` 含 `NV0001`；再用 SELF 范围客户端调用 → `visibleEmployees=1`（可见范围随身份变化） |
| ② `reason` 枚举可查 | `meta.enum { type: "failReason" }` 返回 11 项且含 `SKILL_MISSING`；`{ type: "all" }` 返回 ≥ 5 个域 |
| ② `gradeLevel` 可查 | `meta.enum { type: "gradeLevel" }` 返回档位列表 + `gradeLevelSource` |
| ③ traceId 可对账 | 任意工具响应取 `traceId` → 查 `mcp_call_log` 按该 traceId 命中 1 条且 `toolName` 一致 |
| 不回归 | `mcp-probe.mjs` 99/99 PASS；`mcp-probe-m6-21.mjs` 42/42 PASS |
| 构建 | `npx nest build` 0 错 |

---

## 七、待领导确认的 4 项口径

| 编号 | 问题 | 推荐 |
|---|---|---|
| Q1 | 枚举清单形态 | 新增 `meta.enum` 工具 + 相关工具描述加一句指引（不把全量枚举塞进 desc） |
| Q2 | 0 命中上下文的适用范围 | 6 个列表/检索类工具（`employee.search`、`talk.list`、`appraisal.list`、`election.list`、`election.candidates`、`exam.result_summary`） |
| Q3 | traceId 注入层级 | 与 payload 顶层平铺合并；非对象时包 `{ data, traceId }` |
| Q4 | `visibleEmployees` 统计口径 | 仅 `PROBATION + ACTIVE`（与「在职人数」业务口径一致，不含停职/离职） |---

## 八、实施与验收结果（2026-11-30 10:02）

领导 11-30 确认：**Q1~Q4 全部取推荐值**。按此口径编码完成，共改 15 个文件（11 改 + 4 新建）。

### 8.1 落地清单

| 文件 | 类型 | 内容 |
|---|---|---|
| `packages/shared/src/mcp-enums.ts` | 新建 | `McpEnumItem{code,zh,vi,en}`、`MCP_ENUM_DOMAINS`、`MCP_ENUM_DOMAIN_CODES`、`findMcpEnumDomain`；6 个静态域（`employmentStatus` / `employeeType` / `appraisalStatus` / `electionStatus` / `examTaskStatus` / `failReason`），`failReason` 11 种 |
| `packages/shared/src/mcp-tools.ts` | 改 | 新增 `meta.enum` 工具定义；`employee.search`、`appraisal.list` 描述加「取值见 `meta.enum`」指引（三语） |
| `packages/shared/src/index.ts` | 改 | 导出 `mcp-enums` |
| `apps/api/src/mcp/mcp-scope-summary.service.ts` | 新建 | `McpDataScopeSummary{visibleEmployees,visibleWorkshops,workshopsTruncated}`；按范围指纹缓存 60 秒；`visibleEmployees` 只算未删除的试用+在职，`visibleWorkshops` 取可见车间名、超 10 个截断 |
| `apps/api/src/mcp/tools/meta.mcp-tool.ts` | 新建 | `type` 支持 6 静态域 + `gradeLevel` + `all`（默认）；`gradeLevel` 运行时读 `appraisal_template_grade.level`，无数据回落 A–E 并标 `source: builtin-fallback` |
| `apps/api/src/mcp/tools/tool.helper.ts` | 改 | `McpLocale`、`resolveMcpLocale`（zh/vi/en，默认 zh）、`pickMessage`、`emptyResultContext(payload, dataScope, locale, opts)`（三语 `hint`，工号示例 `NV0001`） |
| `apps/api/src/mcp/mcp-gateway.ts` | 改 | `toCallToolResult(outcome, traceId)` + `withTraceId`：对象平铺、数组/标量/空包 `{data, traceId}`，错误响应同样带 |
| `employee` / `talk` / `appraisal` / `election` / `exam`.mcp-tools.ts | 改 | 6 个列表/检索工具加 0 命中分支，deps 注入 `scopeSummary` |
| `mcp.module.ts` / `mcp-tool.registry.ts` / `tools/index.ts` | 改 | 注册 `meta.enum`，串接 `McpScopeSummaryService` 与 `PrismaService` |
| `apps/api/scripts/mcp-probe-m6-22.mjs` | 新建 | M6-22 专项验收探针 24 项 |

### 8.2 验收结果

| 探针 | 结果 |
|---|---|
| `mcp-probe.mjs`（主探针，99 项） | **99/99 PASS** |
| `mcp-probe-m6-21.mjs`（回归） | **42/42 PASS** |
| `mcp-probe-m6-22.mjs`（新增） | **24/24 PASS** |
| 构建 `@em/shared` + `@em/api` | 0 错 |

专项探针要点：

- **A 组（⑫）**：`meta.enum` 一次返回 7 个域、36 项，`code/zh/vi/en` 齐全；`employmentStatus` 与 Prisma enum 逐字一致；`failReason` 11 种；`gradeLevel` 读库 6 档且档位都在 `appraisal_template_grade` 里；非法 `type` 回 9001（且带 traceId）；`Accept-Language: vi-VN / en-US` 分别切到越语、英语 `hint`；单域查询只回该域。
- **B 组（⑪）**：6 个工具 0 命中时都带 `dataScope{visibleEmployees, visibleWorkshops}` + `hint`（均指向 `meta.enum`）；`visibleEmployees=14` 与库内「试用+在职且未删除」一致；有命中时**不加** 0 命中上下文。
- **C 组（⑬）**：6 个 0 命中响应与错误响应的 `traceId` 均为 uuid，且能在 `mcp_call_log` 反查到同工具日志；正常响应 `traceId` 平铺在 payload 顶层，`structuredContent` 与 `content` 文本一致。

### 8.3 过程中修正的两处

1. `visibleEmployees` 首版漏 `deletedAt: null` → 得 20（含 6 名已软删除），与业务「在职人数」口径不符；已补 `AND` 条件，实测回到 14。
2. 专项探针 B8 最初把 `employee.search` 既有的 view 提示误判成 0 命中噪音 → 判据改为「`dataScope` 是否存在」，与实现语义一致。

### 8.4 遗留与注意

1. 0 命中上下文覆盖 6 个列表/检索类工具；`employee.get_profile` 按主键取单条，不存在「0 命中但可能有权限外数据」的歧义，未改。
2. `meta.enum` 是新增工具，现有 agent 客户端需补 `tool:meta.enum` 授权后才可见（未授权回 9102 + 申请指引）。
3. 验收时主探针与专项探针**不要连跑**：两者合计调用量会在同一分钟窗口触发 9106 限流，需间隔 ≥60 秒（探针本身不受影响，重跑即可）。
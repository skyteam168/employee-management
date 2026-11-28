# M6-20 MCP 工具链 P0 改造说明

- 完成时间：2026-11-27 18:10（17:52 登记，18:00 开工）；2026-11-28 08:36 补齐 P0 缺口并同步部署 8443
- 依据：`D:\AIWORK\employee-manager MCP 问题清单与优化建议.md` 问题 1~4（领导实测复盘）
- 口径确认：返回体可破坏性改（调用方只有自测，无外部兼容包袱）
- 验收：`apps/api/scripts/mcp-probe.mjs` **99/99 PASS**（两轮共新增 14 条用例）

---

## 一、为什么要改（实测暴露的四个卡点）

| # | 卡点 | 现场证据 |
|---|---|---|
| P0-1 | 没有发现入口，工具只吃 UUID | 领导按 `EL-2026-0001` 提问，工具没有 `code` 参数、也没有列表工具，只能让 AI 直连 MySQL 换出 UUID `83489b62-…` 才能继续 |
| P0-2 | 只能拿到"资格筛查快照"，拿不到结论 | `election.candidates` 只回四类指标与淘汰原因，最终分 / 排名 / 当选结果都在 `sel_election_score` 里，工具够不着 |
| P0-3 | 分数口径不可见 | 返回体没有权重与满分规则，AI 无法解释「30/25/20/15/10 怎么折成最终分」，只能反问人 |
| P0-4 | 返回体过大被平台截断 | `appraisal.list` 15 条 = 14.2KB、`employee.search` 14 人 = 6.4KB、`election.candidates` 14 人 = 6.4KB，三次都被截断，AI 只能转去读落盘文件 |

## 二、改了什么

### P0-1 入口发现

- **新增工具 `election.list`**：`keyword`（认业务编号 `EL-YYYY-NNNN` 与名称）、`status`（DRAFT/SCREENING/OPEN/CLOSED/PUBLISHED）、`year`、`page/pageSize`、`fields`。
- **`election.candidates` / `election.result` 新增 `electionCode` 入参**：不传则仍取最新一届。
- **后端落点**：
  - `ElectionRepository.findIdByCode(code)`：按业务编号取 id；
  - `ElectionService.resolveId(idOrCode)`：uuid / 业务编号双通道解析，编号大小写不敏感，找不到报既有 `ELECT_NOT_FOUND`（不新增错误码）。

### P0-2 结论字段

- **新增工具 `election.result`**（复用 `ElectionVoteService.result()`），逐行返回：
  `dimensionScores{appraisal,exam,skill,seniority,vote}`、`objectiveScore`、`finalScore`、`rank`、`elected`、`termLimitSkipped`、`voteApprove/Reject/Abstain`、`voteApproveRate`。
- 同时回批次头：`code / name / status / voterCount / votedCount / voteCount / publishing / publishStartAt / publishEndAt`，以及 `terms`（任期）与 `objectionCount`（异议只回条数，长文本留在页面看）。
- `election.candidates` 补 `election{id,code,nameZh,nameVi,status,candidateCount,eligibleCount,screenedAt}` 头 + `hint` 指向 `election.result`，避免 AI 拿筛查快照当结论。

### P0-3 口径可见

- `election.candidates` 回 `scoringConfig`、`election.result` 回 `config`，实测内容：

```json
{"weights":{"appraisal":30,"exam":25,"skill":15,"seniority":10,"vote":20},
 "targetSeniorityMonths":60,"quotaMode":"...","quotaPerTeam":1}
```

- 与 Q-05 已确认口径一致（考核 30 / 考试 25 / 评议 20 / 技能 15 / 工龄 10、每班组 1 人）。

### P0-4 返回体裁剪

- `apps/api/src/mcp/tools/tool.helper.ts` 新增 `compactResult(base, rows, { rowsKey, fields, maxBytes })`：
  1. 去掉 `null` / 空串字段；
  2. 支持 `fields` 白名单（逗号分隔，只回指定字段）；
  3. 按 `MCP_RESULT_BUDGET_BYTES`（默认 8000）逐行累加裁剪；
  4. 超预算时显式回 `truncated: true`、`omittedRows`、`bytes`、`hint`（提示改用 `fields` / 翻页 / 收窄条件）。
- 已接入：`employee.search`、`appraisal.list`、`election.candidates`、`election.list`、`election.result`。
- 实测：`appraisal.list` pageSize=100 → `bytes=7499`、`returned=8/20`、`truncated=true`，平台侧不再截断。

## 三、接口变化一览

| 工具 | 变化 |
|---|---|
| `election.list` | **新增**（只读） |
| `election.result` | **新增**（只读） |
| `election.candidates` | 新增入参 `electionCode` / `fields`；返回加 `election` 头、`scoringConfig`、`returned/bytes/truncated` |
| `employee.search` | 新增入参 `fields`；返回加 `returned/bytes/truncated`（`items` 键名不变） |
| `appraisal.list` | 新增入参 `fields`；返回加 `returned/bytes/truncated`（`items` 键名不变） |

## 四、验收证据

- 构建：`pnpm --filter @em/shared build`、`pnpm --filter @em/api build` 通过；`tsc -p tsconfig.json --noEmit` 仅剩 `prisma/seed-election.ts` 两处改动前既有 TS2322。
- 服务：宿主 3200 用新 `dist`（18:02 构建）重启，进程 PID 9688，18:04:01 启动完成。
- 探针新增 8 条用例（全 PASS）：

| 用例 | 实测 |
|---|---|
| `election.list` 返回批次编号与状态 | `rows=1 code=EL-2026-0001` |
| `election.list` keyword 按编号定位 | 命中同一 id |
| `election.candidates` 支持 `electionCode` | `tool id == db id` |
| `election.candidates` 回 `scoringConfig` | `weights={appraisal:30,exam:25,skill:15,seniority:10,vote:20}` |
| `election.candidates` 编号不存在 | `isError`（5001 ELECT_NOT_FOUND） |
| `election.result` 支持 `electionCode` + 回权重 | 与库一致 |
| `election.result` 行内含 finalScore/rank/elected/dimensionScores | `returned=5 == db 5` |
| 字节预算 + `fields` 白名单 | `bytes=7499 / truncated=true`；白名单只回 `employeeNo,status` |

> 备注：探针连跑间隔需 ≥60 秒，否则会撞 Agent 限流（60 次/分钟）返回 429，表现为若干用例 `code=undefined`，属预期而非缺陷。

## 五、授权（需要人工确认的一步）

新工具要在 Agent 侧可见，必须在「系统管理 → Agent 客户端」给对应客户端追加授权。本次已用脚本给 `agt_bedf0aa5343f`（FlyknitBuddy）补了 `election.list`、`election.result` 两条 READ 授权：

```bash
node apps/api/scripts/m6-20-grant-election-tools.mjs agt_bedf0aa5343f
```

脚本只追加 READ 授权，不改已有授权、不动客户端密钥、不碰业务数据；重复执行会跳过已存在项。

## 六、第二轮补充（2026-11-28 08:36）

第一轮把四项主任务做完了，但对照 P0 原文还有三处缺口，本轮补齐：

### 6.1 `view: summary | detail` 视图投影

- `compactResult()` 新增 `view` 与 `summaryFields` 两个选项：`summary`（默认）只回结论字段，`detail` 回全部字段（仍受 `fields` 白名单与字节预算约束）。
- 接入范围：`employee.search`、`appraisal.list`、`election.list`、`election.candidates`、`election.result`、`talk.list`。
- 两个容易踩的细节：
  - `election.result` 的 summary **保留** `dimensionScores`（五维分），只把逐人投票明细（`voteApprove/Reject/Abstain`）挤到 detail；
  - `employee.search` 的 summary **保留** `id`——探针 A9（DEPT 收窄）要用行 `id` 续调 `employee.get_profile`，去掉 `id` 会让该用例 FAIL（已实测踩到并修正）。

### 6.2 运维字段默认剔除

- `tool.helper.ts` 新增 `OPS_FIELDS`（`version`、`createdAt`、`updatedAt`、`submittedAt`、`reviewedAt`、`appraiserName` 等）。
- 规则：不传 `fields` 时按 `OPS_FIELDS` 剔除；显式在 `fields` 里点名则照回（不阻断调试）。

### 6.3 错误体可指导（9102）

- `mcp-gateway.ts` 的 `failure()` 增加 `extra?: Record<string, unknown>`，以合并方式并入 `error.data`，不影响原有 `errorCode/message`。
- 未授权分支现在返回：

```json
{"errorCode":9102,"message":"...","data":{"missingScopes":["tool:<toolName>"],"applyUrl":"...","fallback":"..."}}
```

- 沿用既有 `AGENT_TOOL_FORBIDDEN`=9102，**不新增错误码**；`missingScopes` 只描述缺的授权项，不改鉴权逻辑。

### 6.4 本轮验收

| 项 | 结果 |
|---|---|
| `tsc -p tsconfig.build.json --noEmit` | 退出码 0 |
| `pnpm --filter @em/api build` | 通过 |
| `mcp-probe.mjs`（99 条） | **99/99 PASS** |
| 新增用例 | `appraisal.list` summary 默认投影、`view=detail` 全字段、`fields` 显式点名运维字段仍回、`employee.search` summary 投影、9102 `missingScopes`（敏感工具）、9102 `missingScopes`（未授权客户端） |

## 七、8443 同步部署（docker em-api / em-web）

领导要求在 8443 上实测 MCP，执行步骤与结果：

1. `docker compose -f infra/docker-compose.prod.yml --env-file infra/.env.prod build api` —— 重建 `em-api:latest`（前端无改动，`em-web` 不重建）；
2. `... up -d --no-build` —— 容器 `em-api` Healthy，`em-web` 保持 Running；
3. 一致性校验：`docker exec em-api md5sum /app/apps/api/dist/mcp/tools/{employee,election}.mcp-tools.js tool.helper.js` 与宿主 `dist` 同文件 MD5 逐一相等；
4. 链路实测：`GET https://127.0.0.1:8443/` → **200**；`POST /mcp`（无鉴权）→ **401**；`POST /mcp/oauth/token`（缺凭据）→ **400 + 9001**；`GET /mcp` → 405（stateless 仅收 POST，符合预期）。

> 环境顺序注意：该套栈的 MySQL 也是容器（`em-mysql`，宿主 3308）。机器重启后要先等 Docker 引擎就绪、MySQL 容器起来，API 才能连库；本轮就踩到了这个顺序（先起 API → `P1001 Can't reach database server at 127.0.0.1:3308`）。

## 八、未覆盖 / 转后续

登记时的 P0 范围里还有几项没做，转入 M6-21 及后续批次：

- `exam_task_list`、`appraisal_cycle_list` 两个列表入口（与 `election.list` 同法）；
- cursor 分页（现在只有 `page/pageSize` + 字节预算 `truncated`）；
- 逐维度 `formula` + `detail[]` 换算说明（P0-3 只做到了「口径可见」，还没做到「每一步怎么算」）；
- `applyUrl` 指向的页面：`view-registry.ts` 目前只有 `/system/users`、`/system/roles`、`/system/audit`，还没有 Agent 客户端授权页，指向需另行确认。
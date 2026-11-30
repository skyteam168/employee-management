# M6-21 MCP 工具链 P1 改造说明

- 日期：2026-11-30
- 范围：MCP 工具口径（问题 5~10、14），对应 task.md 台账 **M6-21**
- 不变的前提：**工具名已发布不改名**；新增工具一律追加（`appraisal.distribution`、`exam.kp_summary`）
- 验收：`scripts/mcp-probe.mjs`（回归）**99/99 PASS**，`scripts/mcp-probe-m6-21.mjs`（专项）**42/42 PASS**

---

## 1. 改造起因

Agent 侧按现有工具返回的数据，回答不了业务问得最多的几类问题，甚至会把「未录入」读成「0 分」：

| # | 原问题 | 典型现象 |
|---|---|---|
| ⑤ | 技能只有单一 `skillLevel` | NV0001 只回 2/2，库内实为「自动裁床 3/3、面料识别 1/2」，50 分技能维度的扣分无法用 MCP 数据解释 |
| ⑥ | 考核只有分页列表 | 没有 A/B/C/D 分布与分组聚合，Agent 要自己拉全量再算 |
| ⑦ | 考核期数、重复记录口径不明 | NV0001 2026-09 有 `AR-2026-0006/0008/0011` 三条，不手工去重时 A/B 分布从 3/10 被放大成 3/12 |
| ⑧ | 考试只有整卷维度 | 无法回答「哪个知识点最薄弱」；业务说「编织」时 Agent 找不到对应维度 |
| ⑨ | `maxScore` / `minScore` 语义歧义 | 字面像「试卷满分」，实际是「学生最高分 / 最低分」 |
| ⑩ | 权限不足整条拒绝 | `employee.get_profile` 无敏感授权直接 9102，连姓名工号都拿不到；错误体没有可执行的下一步 |
| ⑭ | 汇总类工具无覆盖率 | 区间内应考 14 人、实考 7 人时，均分/达标率看起来像「全员 0 分」 |

---

## 2. 逐项改造

### ⑤ 技能多值化（`employee.skill_detail`、`election.candidates`）

- 新增只读工具 `employee.skill_detail`：返回 `skills[{ code, nameZh, nameVi, level, requiredLevel, met, gap }]`，`requiredLevel` 由岗位技能要求计算，无要求时为 `null`（`met` 同步为 `null`，不臆造达标）。
- 补 `weakestSkill{ code, nameZh, level, requiredLevel, margin }`——取 `level - requiredLevel` 最小项，与评选「技能维度按最弱技能取分」口径一致；NV0001 为「面料识别 1/2，margin = -1」。
- `election.candidates` 每行追加 `skills[]` 与 `weakestSkill`；旧的 `skillLevel` / `requiredSkillLevel` **保留**作向后兼容，但工具 `hint` 已写明「技能为多值 skills[]，skillLevel 仅作向后兼容」。

### ⑥ 聚合统一：新增 `appraisal.distribution`

- 入参：`groupBy`（`dept` | `team` | `grade` | `month`，默认 `dept`）、`includeDistribution`（默认 `true`）、`deptId`（子树语义）、`employeeId`、`templateId`、`from` / `to`。
- 出参：`groups[{ key, label, recordCount, employeeCount, appraisedEmployeeCount, coverageRate, distribution{A..D}, ungradedCount, avgScoreRate }]` + 全局 `distribution` + `total`。
- `includeDistribution=false` 时只回总数不返回 `groups`，并附 `hint`，供只要体量的场景省 token。
- 与 `employee.skill_matrix` 的看板风格对齐（同一套 `groups[]` 表达），但**不做**跨工具自动拼接。
- 实现拆出纯函数 `apps/api/src/modules/appraisal/appraisal-distribution.util.ts`，探针与后续单测可独立复算。

### ⑦ 考核期数与去重口径

写进工具描述、并由 `dataQuality` 显式回传，Agent 不必猜：

- 只统计生效状态：`APPROVED` + `APPEALING`（已定稿）；`DRAFT` / `SUBMITTED` / `REJECTED` 计入 `dataQuality.ignoredStatusCount`，不进分布。
- 同员工同 `periodStart` 多条时只保留最新一条（复核时间 → 创建时间倒序），其余进 `dataQuality.duplicates`（含 `recordCodes`、`keptCode`），并给出 `duplicateCount` / `duplicateRowCount`。
- `periodCount` 按「实际生效的考核期间去重」计数，同时回 `periodLabel`（如「按 4 期」）；`election.candidates` 同步给 `appraisalPeriodCount` + `appraisalPeriodLabel`。
- 实测：NV0001 场景 20 条候选 → 17 条生效 → 去重后 15 人，A4 / B11 与库内一致，`duplicateCount=1`、`dropped=2`、`ignoredStatusCount=3`。

### ⑧ 知识点维度：新增 `exam.kp_summary`

- 按「新增工具」路线落地（不改 `exam.result_summary` 的行结构，避免既有 Agent 解析失效）。
- 入参：`from` / `to` / `taskId` / `deptId` / `positionId` / `minSample`（默认 3）/ `orderBy`（`scoreRate` 升序默认，最薄弱在前）/ `onlySampleEnough` / `limit`（默认 20）。
- 出参：`rows[{ knowledgePointCode, code, nameZh, nameVi, questionCount, answeredCount, avgScoreRate, masteryRate, sampleEnough }]` + `kpi` + `truncated` / `totalMatched`。
- `metricNote` 说明三个率的口径差异：`avgScoreRate` 得分和÷满分和、`masteryRate` 全对率、及格率只在整卷粒度（用 `exam.result_summary.passRate`）。
- `dimensionNote` 明确：**本系统没有「工序」维度**，岗位只有平车工 / 锁边工 / 裁剪工 / 质检员 / 班组长，业务说的「编织」请映射为知识点 `KP-2026-001`。

### ⑨ 字段命名澄清（`exam.result_summary`）

| 改造前 | 改造后 | 说明 |
|---|---|---|
| `kpi.maxScore` | `kpi.highestStudentScore` | 学生最高分 |
| `kpi.minScore` | `kpi.lowestStudentScore` | 学生最低分 |
| — | `fullScore` + `paperFullScore` | 区间内单场考试给卷面满分，多场满分不一致时为 `null` |
| — | `fullScoreNote` | 说清 `fullScore` 为什么是 `null` |

> ⚠️ **breaking**：`kpi.maxScore` / `kpi.minScore` 已移除、不改名不兼容。外部 Agent 若在用需同步改为 `highestStudentScore` / `lowestStudentScore`（本仓库演示客户端与探针均已改）。

### ⑩ 权限降级 + 错误可指导

- `employee.get_profile` 声明 `degradeOnSensitiveDenied`：无 `allowSensitive` 时不整条拒绝，返回基础档案 + `degraded: true` + `degradeReason: 'SENSITIVE_NOT_GRANTED'` + `maskedFields[]`，敏感键（`idCardNo` / `phone` / `mobile` / `homeAddress` / `permanentAddress`）连同掩码列 `idCardNoMask` 一并剔除。
- 未声明降级的工具（如 `talk.list`）保持原行为：9102。
- 9102 错误体补齐可执行信息：`missingScopes`（如 `["tool:employee.skill_matrix"]`）、`applyUrl`（`/system/agents`）、`fallback`（同组可用工具），Agent 能直接告诉用户「去哪个页面勾哪个权限」。

### ⑭ 数据完整度 `coverage`

- `exam.result_summary`：`coverage{ participantCount, attemptedCount, publishedCount, missingAttemptCount, unpublishedCount, attendanceRate, publishRate, note }`；0 数据时追加 `dataHint`，明确「不是接口出错，是区间内没有数据」。
- `appraisal.distribution`：`coverage{ expected, evaluated, missing, rate }`，分母为数据范围内在职（`PROBATION` / `ACTIVE`），`deptId` 按部门子树 path 前缀收口。
- `employee.skill_detail`：`coverage{ requiredCount, metCount, unmetCount }`。
- `exam.kp_summary`：`kpi.questionCount` / `taggedQuestionCount`，空结果给 `emptyHint` 说明是「题目未打标签」还是「区间内没有作答」。

---

## 3. 口径落位（写进工具描述，Agent 不必猜）

| 主题 | 落地位置 | 结论 |
|---|---|---|
| 考核分布统计范围 | `appraisal.distribution.description` + `appraisal-distribution.util.ts` 头注释 | 只算 APPROVED + APPEALING |
| 重复记录 | 同上 | 同员工同 periodStart 只留最新，其余进 `dataQuality.duplicates` |
| 覆盖率分母 | 同上 | 数据范围内在职员工 |
| 技能达标 | `employee.skill_detail` / `election.candidates` | `level >= requiredLevel`；无要求时为 `null` 不判达标 |
| 考试满分 | `exam.result_summary.fullScoreNote` | 单场给值，多场给 `null` + 分场见 `byTask[].totalScore` |
| 维度映射 | `exam.kp_summary.dimensionNote` | 无工序维度，「编织」= 知识点 |

`APPRAISAL_GROUP_BY = ['dept', 'team', 'grade', 'month'] as const`（必须 `as const`，否则 `z.enum` 只读元组报错）。

---

## 4. 验证

### 4.1 构建

| 命令 | 结果 |
|---|---|
| `pnpm --filter @em/shared build` | 通过 |
| `cd apps/api && npx nest build` | 通过（EXIT=0） |
| `pnpm --filter @em/web type-check` / `build` | 通过 |

### 4.2 探针

| 探针 | 结果 | 覆盖 |
|---|---|---|
| `node scripts/mcp-probe.mjs --base http://127.0.0.1:3211` | **99/99 PASS** | M5-01~05 全量回归（鉴权 / 列表 / 调用 / 限流 / 脱敏 / 审计 / stdio） |
| `node scripts/mcp-probe-m6-21.mjs --base http://127.0.0.1:3211` | **42/42 PASS** | A 技能多值化 / B 考核分布去重 / C 考试汇总与知识点 / D 权限降级 |

专项探针关键结论（均与库内真值交叉校验）：

- NV0001：自动裁床 3/3 `met=true`、面料识别 1/2 `met=false`，`weakestSkill = 面料识别 margin=-1`。
- 考核分布：20 候选 → 17 生效 → 去重 15，A4 / B11 与库内一致，`duplicateCount=1`、`ignoredStatusCount=3`、`periodCount=4「按 4 期」`、`coverage 14/7`；二车间 0 条时仍回 `coverage{3,0,3}` 而不是报错。
- 权限：9102 带 `missingScopes` / `applyUrl` / `fallback`；`get_profile` 降级返回 `degraded=true` + `maskedFields`。

### 4.3 探针自身的去写死（本次一并做完）

`scripts/mcp-probe.mjs` 原先写死「system.ping + 7 个只读工具」，每加一个工具就红。现改为从 `@em/shared` 的 `MCP_TOOLS`（已发布工具唯一真源）动态推导：

- `ALL_TOOLS` = 全部 `mode === 'READ'` 工具；`BUSINESS_TOOLS` = 去掉 `system.ping`；
- `SENSITIVE_TOOLS` = `sensitive === true` 的工具（授权时自动开 `allowSensitive`）；
- 日志断言改为「本次实际调用过的只读工具都应落库且带 `resultCount`」；
- `B7` 从「未授权敏感 → 9102」改为「`get_profile` 降级返回 + 无明文」（9102 行为由 `talk.list` 用例继续覆盖）。

今后新增工具只需改 `packages/shared/src/mcp-tools.ts` + `apps/api/src/mcp/tools/`，探针无需再动。

---

## 5. 变更文件

| 文件 | 变更 |
|---|---|
| `packages/shared/src/mcp-tools.ts` | 新增 `appraisal.distribution`、`exam.kp_summary` 定义与三语文案；`employee.get_profile` 加 `degradeOnSensitiveDenied` |
| `apps/api/src/mcp/mcp.types.ts` | `McpToolDef` 加 `degradeOnSensitiveDenied`；`McpCallContext` 加 `sensitiveDegraded` |
| `apps/api/src/mcp/mcp-gateway.ts` | 敏感未授权时按 `degradeOnSensitiveDenied` 走降级而非 9102 |
| `apps/api/src/mcp/mcp-tool.registry.ts` / `mcp.module.ts` / `tools/index.ts` | 注册 2 个新工具与 `EmployeeSkillService` / `ExamAnalyticsService` 依赖 |
| `apps/api/src/mcp/tools/employee.mcp-tools.ts` | 新增 `employee.skill_detail`；`get_profile` 降级 + `maskedFields` |
| `apps/api/src/mcp/tools/election.mcp-tools.ts` | 候选人 `skills[]` / `weakestSkill` / 期数标注 |
| `apps/api/src/mcp/tools/appraisal.mcp-tools.ts` | 新增 `appraisal.distribution` |
| `apps/api/src/mcp/tools/exam.mcp-tools.ts` | `result_summary` 改名 + `fullScore` + `coverage` + `dataHint`；新增 `exam.kp_summary` |
| `apps/api/src/modules/appraisal/appraisal-record.repository.ts` / `.service.ts` / `appraisal-distribution.util.ts` | 分布取数、去重、coverage 计算（纯函数） |
| `apps/api/src/modules/election/election.repository.ts` / `election.service.ts` | 候选人技能多值化取数 |
| `apps/api/scripts/mcp-probe.mjs` | 去写死 + B7 断言改降级 |
| `apps/api/scripts/mcp-probe-m6-21.mjs` | 新增专项探针（42 项） |

---

## 6. 已知限制与后续

1. `knowledgePoint` 主表当前 0 条，知识点行数据来自 `ExamQuestionKnowledgePoint` 多对多关联；题库打标签率低时 `exam.kp_summary` 会返回 `emptyHint`——属于数据问题，不是工具缺陷。
2. `fullScore` 在多场不同满分时为 `null`，Agent 需回落到 `byTask[].totalScore`；这是刻意的「不臆造单一值」。
3. `appraisal.distribution` 的 `groupBy=grade` 时无 `employeeCount` / `coverageRate`（等级不是人员维度），前端/Agent 需按 `null` 处理。
4. 遗留待办（不在本单）：`periodCount` 的「规则实际生效值」目前按去重后的生效期间数计算，若后续引入考核模板的应评期数配置，需再对齐一次。
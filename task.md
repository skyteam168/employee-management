# task.md — Flyknit 员工管理系统 · 任务规划与进度台账

> **本文件是项目进度的唯一台账。**
> 规则：
> 1. 任何开发动作前，先在对应里程碑找到/新建任务条目；
> 2. 每个任务必须有：编号、内容、验收标准、状态、产出路径；
> 3. **每完成一项立即回写状态**（禁止攒到最后一起改）；
> 4. 开工/收工各更新一次「当前进行中」与「进度日志」；
> 5. 任务无法继续时标 ⛔ 并写阻塞原因，不要静默跳过；
> 6. 新增任务插到对应里程碑末尾，编号不复用。
>
> 状态图例：⬜ 待开始 ｜ 🔄 进行中 ｜ ✅ 已完成 ｜ ⛔ 阻塞 ｜ ⏸ 暂停 ｜ 🚫 已取消
> 关联：`rule.md`（架构与规范）、`docs/`（详设）

最近更新：2026-11-23 17:57 ｜ 维护：FlyknitBuddy

---

## 里程碑总览

| 里程碑 | 内容 | 周数 | 进度 | 状态 |
|---|---|---|---|---|
| M0 | 骨架 + 认证 + RBAC + 数据范围 + 组织 + 字典 + 审计 + 员工档案基础 | 2 | 100% | ✅ |
| M1 | 员工档案完善（子表/照片/导入导出）+ 技能矩阵 + 员工 360 视图 | 2 | 90% | 🔄 |
| M2 | 谈话记录 + 车间考核 | 2 | 50% | 🔄 |
| M3 | 题库 + 组卷 + 下发 + 作答 + 判分 | 3 | 56% | 🔄 |
| M4 | 成绩统计分析 + 班组长评选 | 2 | 0% | ⬜ |
| M5 | MCP / Agent 接入 | 2 | 0% | ⬜ |
| M6 | 加固、压测、UAT、上线 | 1 | 0% | ⬜ |

---

## M0 · 骨架与地基（已完成）

| 编号 | 任务 | 验收标准 | 状态 | 产出 |
|---|---|---|---|---|
| M0-01 | 根目录 `rule.md` | 含技术栈、分层、权限模型、MCP 规则、禁止清单 | ✅ | `rule.md` |
| M0-02 | 根目录 `task.md` | 含里程碑、任务编号、状态回写规则 | ✅ | `task.md` |
| M0-03 | monorepo 根配置 | `package.json` + `pnpm-workspace.yaml` + `.gitignore` 齐备 | ✅ | 根目录 |
| M0-04 | 开发库（Docker MySQL 8，端口 3308） | 容器 healthy，`employee_manager` 库可连 | ✅ | `infra/docker-compose.yml` |
| M0-05 | 环境变量 | `apps/api/.env` 可被 dotenv 解析，DATABASE_URL 可连通 | ✅ | `apps/api/.env` |
| M0-06 | `packages/shared` | 权限码、错误码、DTO 类型可编译并被引用 | ✅ | `packages/shared/src/*` |
| M0-07 | Prisma schema（M0 范围） | 系统表 + 组织 + 员工主档及子表 + 技能 + Agent 表，`prisma validate` 通过 | ✅ | `apps/api/prisma/schema.prisma` |
| M0-08 | 首次迁移 | `prisma migrate dev` 生成迁移并落库成功（24 张表） | ✅ | `apps/api/prisma/migrations/20261121073444_init/` |
| M0-09 | 种子数据 | 8 个角色/52 权限/11 组织/5 账号/8 员工/5 技能 | ✅ | `apps/api/prisma/seed.ts` |
| M0-10 | API 骨架 | Nest 启动，`/meta/health` 返回 200，Swagger 在 `/docs` | ✅ | `apps/api/src/main.ts` |
| M0-11 | 认证模块 | 登录/刷新/登出/个人资料；密码 bcrypt；失败锁定 | ✅ | `modules/auth/*` |
| M0-12 | RBAC 守卫 | 无权限 403，权限码统一走 `core/permissions.ts` 启动校验 | ✅ | `core/guards/*` |
| M0-13 | 数据范围 | 车间经理 7 人 / 班组长 3 人 / 工人 1 人，互相隔离 | ✅ | `core/data-scope/*` |
| M0-14 | 字段脱敏 | 无 `employee:sensitive:read` 时身份证/手机/住址被掩码 | ✅ | `core/field-mask/*` |
| M0-15 | 组织架构模块 | 树查询、增删改、四级类型（工厂/车间/部门/班组） | ✅ | `modules/dept/*` |
| M0-16 | 员工档案模块 | 列表（筛选/分页/数据范围）、详情、增改、软删除、Excel 导入导出 | ✅（照片上传 M1 随附件模块补） | `modules/employee/*` |
| M0-17 | 字典模块 | 字典 CRUD + 按 code 取项 | ✅ | `modules/dict/*` |
| M0-18 | 审计日志 | 写操作自动记录，可按人/模块/时间/成功失败查 | ✅ | `core/audit/*` |
| M0-19 | 前端骨架 | 登录页、布局、菜单、三语切换、401 跳转 | ✅ | `apps/web/src/*` |
| M0-20 | 前端页面 | 员工列表/表单、组织树、用户/角色、权限分配、审计日志 | ✅（员工档案、组织架构、用户（增改/分配角色/重置口令）、角色（增改/授权/数据范围）、审计日志（筛选/分页/详情抽屉）全部落地；接口冒烟 35/35 通过，`vue-tsc` 通过；浏览器人工验收已完成（用户/角色/审计三页实测，修掉 3 个缺陷：关联员工列显示 UUID、时间列早 7 小时、审计对象列前缀 `users:`/`user:` 混用）；新增用户弹窗 2026-11-21 17:10 人工自验通过（空口令拦截、建号、编辑、分配角色、删除 5 项 PASS，见 `docs/M0-20新增用户弹窗自验.md`；2 项可访问性缺陷记 M0-23，已于 2026-11-21 17:26 修复）） | `apps/web/src/views/*` |
| M0-21 | 联调验收 | 用 3 个不同角色登录，验证越权拒绝与脱敏 | ✅（37 项全 PASS：15 项越权 403、7 项数据范围、4 项脱敏、4 项正向权限、4 项菜单；修复班组长员工页 403 报错） | `docs/权限矩阵.md`、`docs/M0-21三角色联调记录.md`、`scripts/smoke-rbac-m0-21.ps1` |
| M0-22 | 文档 | `docs/数据库设计.md`、`docs/权限矩阵.md`、`docs/接口清单.md` | ✅（三份齐：`数据库设计.md`（24 表 + ER + 索引 + 敏感字段）、`接口清单.md`（8 个 controller / 47 个接口 / 权限码映射 / 三层校验）、`权限矩阵.md`；两份新文档逐字段对照 `schema.prisma` 与 controller/DTO 校对） | `docs/` |
| M0-23 | 用户/角色弹窗可访问性 | 「新增/编辑用户」角色多选与「分配角色」弹窗的角色项能在无障碍树里定位并选中（补 `aria-label` 或改 `el-checkbox-group`） | ✅（新增 `RoleCheckboxGroup`：原生 checkbox + `aria-label`「角色名 编码」+ `role=group` + `data-role-code`；两处弹窗改为复用；`vue-tsc` 通过，浏览器实测 6 PASS / 0 FAIL——新增用户弹窗 8 项可定位可勾选、分配角色弹窗 8 项可定位且 mgr01 预勾选正确、可勾选/反选） | `apps/web/src/components/RoleCheckboxGroup.vue`、`apps/web/src/views/system/*`、`docs/M0-23角色多选可访问性.md` |

---

## M1 · 员工档案完善 + 技能矩阵（进行中）

- [x] M1-01 员工子表：教育经历、合同、厂内调动历史、紧急联系人 —— 2026-11-23 完成，后端 19 项冒烟全 PASS，前端抽屉四页签浏览器实测通过
- [x] M1-02 Excel 导入（模板下载、逐行校验、错误回执）—— 已于 M0-20 提前完成并冒烟通过
- [x] M1-03 Excel 导出（按当前筛选、字段权限、导出审计）—— 已于 M0-16/M0-20 完成（二进制流 + 前端 Blob 下载）
- [x] M1-04 员工 360 视图（技能 + 考核 + 谈话 + 考试聚合）—— ✅ 2026-11-23 完成 **A 段**（按领导指示暂停 M1-07 先做本项）；**A 段交付**：一次请求 `GET /employees/:id/360` 返回五块——档案概览（复用 `EmployeeService.detail`，数据范围/字段脱敏/审计与档案页一致）、技能块（真实数据 + `gapCount`/`requiredCount` 缺口统计）、证书块（真实数据 + 过期/30/60/90 天累计汇总，与提醒页同口径）、考核/谈话/考试三块固定 `status: 'MODULE_PENDING'` + 空数组（M2/M3 数据源未落地，契约先定死）；区块级按功能权限码降级为 `FORBIDDEN`，不影响整接口；前端员工列表操作列「360 视图」抽屉（档案 + 6 项指标 + 技能/证书双表 + 三块占位）与中/越/英词条；`pnpm --filter @em/api build` 通过、`vue-tsc` 零错误、冒烟 `scripts/smoke-employee-360-m1-04.ps1` **30 PASS / 0 FAIL**、admin 浏览器实测通过；**B 段**见 M1-09
- [x] M1-05 技能库与等级（1–5 级定义、岗位要求矩阵）—— 2026-11-23 完成：迁移 `20261123010723_skill_position_matrix`、后端 9 个路由、前端 `/skills` 页与矩阵页签、冒烟 24 PASS
- [x] M1-06 员工技能录入、证书及有效期提醒 —— 2026-11-23 完成：`/employees/:id/skills` 评定 upsert + 删除、`/employees/:id/certificates` CRUD、`/certificates/expiring` 到期提醒（过期/30/60/90 天汇总 + 部门筛选，按数据范围裁剪），后端判定到期状态与剩余天数；前端员工列表「技能证书」抽屉（双页签）+ `/certificates` 提醒页 + 三语词条；冒烟 33 PASS；**2026-11-23 admin 浏览器界面验收通过**（详见进度日志）
- [x] M1-07 技能矩阵看板（车间 × 技能 × 人数热力图）—— **2026-11-23 完成**（08:47 开工登记）；**交付**：①`GET /skill-board`（新增 `modules/skill-board/` + `adapters/http/skill-board.controller.ts`，挂 `employee:skill:read`，数据范围经 `DataScopeService.employeeWhere` 强制拼装）一次返回「车间 × 技能」矩阵：每格 1–5 级分布 + 持有人数 + 平均等级，另汇总在职工数/已评定人数/覆盖率/技能列数/评定记录数/缺口人数/车间行数，支持 `workshopId` / `keyword` / `category` 筛选；**不新增表**，直接聚合 `Employee.workshopId` + `hr_employee_skill` + `hr_position_skill`（缺口口径与 M1-06 一致），未挂车间的员工归「未归属车间」行并置底；②前端 `/skills` 第三页签「能力热力图」：车间行 × 技能列热力矩阵、人数/平均等级双色阶口径、5 张概览指标卡、列合计列与合计行、图例、`generatedDate` 统计日期、空态，中越英三语齐备；③`scripts/smoke-skill-board-m1-07.ps1` **28 PASS / 0 FAIL**，`build:shared` / `@em/api build` / `vue-tsc` / `vite build` 全绿，admin 浏览器实测通过（见进度日志）
- [x] M1-08 证书表单前端预校验 —— 2026-11-23 完成：`EmployeeSkillDrawer.vue` 增 `validateExpireDate` 自定义规则（到期早于发证即本地红字拦截、不发请求），改发证日期后自动重算到期校验（防止先填到期再改发证绕过），三语词条 `empSkill.form.expireBeforeIssue`；浏览器实测发证 2026-12-01 / 到期 2026-01-01 提交被拦「到期日期不能早于发证日期」、未落库
- [ ] M1-09 员工 360 视图 B 段：把考核 / 谈话 / 考试接进聚合（依赖 M2-01 谈话记录、M2-04 考核录入、M3-06 判分落地；M1-04 A 段已把契约定死为 `Employee360Section<T>`（`status: READY/FORBIDDEN/MODULE_PENDING` + `total` + `items`）并预留空态结构，届时只改 `Employee360Service` 取数与前端三块占位卡，不动接口路径与字段）

## M2 · 谈话记录 + 车间考核（已完成 ✅ 待验收）

- [x] M2-01 谈话记录（类型、参与人、内容、附件、保密级别）—— ✅ **2026-11-23 完成**（09:06 开工登记）。**交付**：①迁移 `20261123020629_talk_record_m2_01` 建 `rec_talk` / `rec_talk_participant` / `rec_talk_attachment`（uuid 主键、审计字段、软删、`version` 乐观锁、`secrecy` 三档）；②后端 `modules/talk/`（dto / repository / service / module）+ `adapters/http/talk.controller.ts`，6 个路由：`GET /talks`（分页 + 员工/部门/类型/保密级别/日期区间/关键字）、`GET /talks/stats`、`GET /talks/:id`、`POST /talks`、`PATCH /talks/:id`、`DELETE /talks/:id`，附件 `POST /talks/:id/attachments`、`GET /talks/attachments/:id/download`、`DELETE /talks/attachments/:id`；数据范围经 `DataScopeService` 拼装、机密正文与附件按 `employee:sensitive:read` + 创建人/谈话人判定，其余返回 `contentRestricted` 摘要；写操作 `@Audit`；③`LocalStorageService`（`uploads/` 落盘 + `sys_file` 元数据）；④shared 契约（列表项/详情/查询/入参/附件项）+ 错误码 `TALK_NOT_FOUND`(3001) / `TALK_ATTACHMENT_NOT_FOUND`(3002) / `TALK_CONTENT_RESTRICTED`(3003)；⑤前端 `apps/web/src/views/talk/`（指标卡 + 筛选 + 列表 + 新建/编辑抽屉 + 详情抽屉含附件上传下载删除）+ `api/talk.ts` + `api/dict.ts` + `locales/talk.ts` 三语 + 路由登记；⑥`prisma/seed-talk.ts` 演示数据 4 条（幂等）；⑦`scripts/smoke-talk-m2-01.ps1` **34 PASS**；⑧admin 浏览器实测通过（列表/统计同口径、关键字筛选联动统计、编辑保存回显、中越英三语切换、机密详情正文可见、审计日志 `talk` 模块 update/create/delete 留痕）。**遗留**：字典 `talk_type` 的 `labelEn` / `nameEn` 为空（seed 只写了 zh/vi，全局字典同病），导致英语界面类型列回退中文 → 另立任务处理。原验收标准：**验收标准**：①新表 `rec_talk` / `rec_talk_participant` / `rec_talk_attachment`（软删 + 审计字段 + 版本号，rule.md §5）；②`GET/POST/PATCH/DELETE /talks` + 列表分页筛选（员工、部门、类型、保密级别、日期区间、关键字），数据范围经 `DataScopeService` 强制拼装；③谈话类型取字典 `talk_type`，参与人支持多行（谈话人/参与人/记录人），附件上传下载走本地存储 + `sys_file`；④保密级别三档，`CONFIDENTIAL` 的正文与附件仅具备 `employee:sensitive:read` 或记录创建人/谈话人可见，其余返回 `contentRestricted` 摘要；⑤权限码 `talk:record:read/create/update/delete`，写操作带 `@Audit`；⑥前端 `/talks` 页面（指标卡 + 筛选 + 列表 + 新建/编辑抽屉 + 详情抽屉），中越英三语齐备；⑦冒烟脚本全 PASS，多角色浏览器实测通过
- [x] M2-02 谈话跟进事项（责任人、截止日期、逾期提醒）—— ✅ **2026-11-23 完成**（09:40 开工登记）。**交付**：①迁移 `20261123023413_talk_follow_up_m2_02` 建 `rec_talk_follow_up`（uuid、审计字段、软删、`version` 乐观锁、`status` PENDING/DONE、`ownerName` 快照）；②后端 `modules/talk/talk-follow-up.repository.ts` + `dto/talk-follow-up.dto.ts` + 服务层用例（按谈话查列表/新增/编辑/删除/完成/撤销 + 待办分页 + 统计），数据范围经 `ScopedRepository` 继承谈话所属员工部门，权限 `talk:followup:read|update`；③逾期/剩余天数由后端按 UTC 当天计算，前端只渲染；④前端谈话详情抽屉「跟进事项」区段 + `/talk-follow-ups` 待办页（5 张指标卡、逾期标红、日期区间、完成/撤销）+ 三语词条齐全；⑤`scripts/smoke-talk-followup-m2-02.ps1` **58 PASS / 0 FAIL**；⑥admin 浏览器实测通过（详情内增改完成撤销、待办页统计 5/4/1/3/1、关键字筛选同口径、越南语词条、详情联动）。**内容**：谈话记录下的跟进事项（事项/责任人/截止日期/完成状态/备注），详情抽屉内维护，另设待办页按状态与逾期筛选。**验收标准**：①迁移建 `rec_talk_follow_up`（uuid、审计字段、软删、`version` 乐观锁、状态 PENDING/DONE）；②接口 `/talks/:id/follow-ups`（增/改/删/完成）＋ `GET /talks/follow-ups` 待办分页＋ `GET /talks/follow-ups/summary` 统计，全部走数据范围（继承谈话记录所属员工部门）与 `talk:followup:read|update` 权限；③逾期天数与剩余天数由后端算，前端只渲染；④前端：谈话详情抽屉「跟进事项」页签、`/talk-follow-ups` 待办页（指标卡 + 逾期标红 + 完成/撤销）、三语词条齐全；⑤冒烟脚本 `scripts/smoke-talk-followup-m2-02.ps1` 覆盖口径/权限/逾期/软删/乐观锁/审计，PASS；⑥浏览器实测。**产出路径**：`apps/api/src/modules/talk/`（follow-up dto/repository/service）、`apps/api/prisma/migrations/`、`apps/web/src/views/talk/`、`scripts/smoke-talk-followup-m2-02.ps1`
- [x] M2-03 考核模板（指标、权重、评分区间）—— ✅ **2026-11-23 10:05 完成**（09:55 开工登记）。**交付**：①迁移 `20261123025214_appraisal_template_m2_03` 已应用，新建 `rec_appraisal_template` / `rec_appraisal_template_indicator` / `rec_appraisal_template_grade`（uuid 主键、审计字段、软删、`version` 乐观锁、`code` 唯一、权重 DECIMAL(5,2)）；②后端 `modules/appraisal/`（dto / repository / service / module）+ `adapters/http/appraisal-template.controller.ts`，接口 `GET /appraisal-templates`、`GET /appraisal-templates/stats`、`GET /appraisal-templates/:id`、`POST`、`PATCH /:id`、`PATCH /:id/status`、`DELETE /:id`（带 version），权限 `appraisal:template:read` / `appraisal:template:manage`，写操作全部 `@Audit`；③服务端强校验：指标 ≥1 且权重合计 = 100（±0.01，`APPRAISAL_TEMPLATE_WEIGHT_INVALID` 3105）、指标满分 > 0、指标名称中越必填、评分区间不重叠且连续覆盖 0～模板满分（3106）、等级编码不重复、编号唯一（软删记录仍占号，3104 409）、启用前结构必须完整、ACTIVE 禁止删除（3102）；④前端 `/appraisal/templates`：5 张指标卡（总数/草稿/启用/归档/启用模板指标数）+ 关键字与状态筛选 + 列表（权重合计异常标红）+ 新建/编辑抽屉（指标行内增删、权重合计实时提示、评分区间表格、结构问题展示、启用/归档/退回草稿/删除），中越英三语齐备；⑤`scripts/smoke-appraisal-template-m2-03.ps1` **50 PASS / 0 FAIL**；⑥`build:shared` / `@em/api build` / `@em/web build` 全绿；⑦`prisma db seed` 新增两套演示模板（`AP-2026-MONTHLY` 启用 4 指标 + A/B/C/D 区间、`AP-2026-PROBATION` 草稿 3 指标）。浏览器界面验收待领导登录后补（AI 不代填密码）—— **2026-11-23 10:06 已补验收通过**：admin 浏览器实测列表 3 条统计（总数/草稿/启用/归档/启用模板指标数）同口径、关键字筛选「月度」降为 1 条、新建（空必填拦截 → 权重 60% 实时提示 → 调回 100% → 保存成功）、编辑回填与保存、启用（指标卡启用中 2 / 启用模板指标数 5）、归档（已归档 1，按钮变 编辑/启用/退回草稿/删除）、软删（列表回到 2 条），中越英三语切换正确，审计日志出现 `appraisal-template` 的 create/update/status/delete 成功与失败记录；**验收中发现并修复 1 处词条路径缺陷**：`AppraisalTemplateFormDrawer.vue` 两个按钮误用 `appraisal.template.form.addIndicator|addGrade`（页面显示原始 key），改为 `appraisal.template.action.*`，`@em/web build` 退出码 0；另用临时脚本核对 `locales/appraisal.ts` 三语 81 个 key 无缺失
- [ ] M2-04 考核录入、复核、申诉 —— 🔄 **2026-11-23 10:08 开工登记**。**内容**：按启用中的考核模板（M2-03）为员工录入考核，逐指标打分并自动汇总加权总分与等级；班组长/HR 复核（通过/驳回），员工对已生效结果申诉，复核人处理（维持/改判），全过程按时间线留痕。**口径**：①状态机 `DRAFT → SUBMITTED → APPROVED / REJECTED`（驳回可修改后重提），`APPROVED` 可申诉 → `APPEALING` → 维持或改判回到 `APPROVED`；②总分 = Σ(指标得分 × 权重 ÷ 100)，两位小数，等级按模板评分区间匹配并连同指标名称/权重/满分一起快照，模板后续改动不影响历史记录；③考核期间用 `periodStart`/`periodEnd`（`YYYY-MM-DD`，rule.md §8）；④数据范围按被考核人员工部门 + 本人（`DataScopeService` 同口径），越权与不存在统一 404；⑤权限复用 `appraisal:record:read`(302) / `create`(303) / `review`(304)，新增 `update` / `appeal` / `delete`，写操作全部 `@Audit`；⑥复核人不得与录入人相同（内控），申诉仅被考核人本人或持有 `appeal` 权限者发起。**验收标准**：新建草稿与直接提交；分数超指标满分/期间起止倒置/模板未启用被 400 拦截；总分与等级服务端计算且与前端一致；提交→复核通过/驳回→修改重提闭环；非 `APPROVED` 不可申诉、重复申诉被拦；申诉维持/改判后状态与总分正确、时间线完整；worker01 越权 403 且列表不串数据、mgr01 跨车间 404；乐观锁 409、软删草稿后 404；冒烟脚本全 PASS + 构建全绿 + admin 浏览器验收。**产出**：`rec_appraisal_record` / `rec_appraisal_score` / `rec_appraisal_event` 三表与迁移、`modules/appraisal/` 录入模块、`adapters/http/appraisal-record.controller.ts`、`views/appraisal/AppraisalRecordList.vue` + 录入/详情抽屉、三语词条、`prisma/seed-appraisal-record.ts`、`scripts/smoke-appraisal-record-m2-04.ps1`。
- [x] M2-05 考核结果与员工档案联动 —— ✅ **2026-11-23 10:44 完成**（10:36 开工登记）。**内容**：把 M2-04 考核结果接入员工档案：①员工 360 视图「车间考核」区块由 `MODULE_PENDING` 改为真实数据（最近 5 条）；②新增 `GET /appraisals/latest?employeeIds=` 批量取每个员工最近一次考核结果，员工列表新增「最近考核」列；③考核记录详情提供「查看 360」入口。**口径**：仅 `APPROVED` / `APPEALING` 视为考核结果（草稿/待复核/已驳回不进档案）；「最近」按 `periodStart` 倒序、同期间按 `reviewedAt` 倒序取第一条；数据范围复用 `AppraisalRecordRepository` 的部门+本人裁剪，功能权限 `appraisal:record:read`，无权限时 360 区块返回 `FORBIDDEN` 而不是整接口报错；批量接口单次 ≤50 个员工 id，越权员工静默不返回。**验收标准**：①shared 扩展 `EmployeeAppraisalItem`（状态/模板/复核人/满分）并新增 `AppraisalLatestItem`；②后端 `AppraisalRecordRepository` 增两个只读查询 + `AppraisalRecordService.listByEmployee` / `latestByEmployees` + `GET /appraisals/latest`（静态路由排在 `:id` 前），无新增迁移；③`Employee360Service` 注入 `AppraisalRecordService`，`appraisals` 区块 READY/FORBIDDEN，档案 404 优先；④前端 360 考核块专用列（期间/模板/总分/等级/状态/复核人）、员工列表「最近考核」列（无权限隐藏）、考核详情「查看 360」入口，三语词条齐全；⑤冒烟脚本 `scripts/smoke-appraisal-link-m2-05.ps1` 覆盖口径/权限/数据范围/批量上限，PASS；⑥构建全绿 + 浏览器实测。**产出路径**：`packages/shared/src/types.ts`、`apps/api/src/modules/appraisal/`（dto / repository / service）、`apps/api/src/adapters/http/appraisal-record.controller.ts`、`apps/api/src/modules/employee-360/`、`apps/web/src/api/appraisal.ts`、`apps/web/src/views/employee/EmployeeList.vue`、`apps/web/src/views/employee/Employee360Drawer.vue`、`apps/web/src/views/appraisal/AppraisalRecordDetailDrawer.vue`、`apps/web/src/locales/employee360.ts`、`apps/web/src/locales/employee.ts`、`scripts/smoke-appraisal-link-m2-05.ps1`。**交付**：①`GET /appraisals/latest?employeeIds=`（静态路由排在 `:id` 前，`@ArrayMaxSize(50)` + `ParseArrayPipe` 校验，越权员工静默不返回）；②`Employee360Service` 考核块改真数据（仅 APPROVED/APPEALING，最近 5 条，`total` 为全部结果数，无权限 `FORBIDDEN`）；③员工列表新增「最近考核」列（无 `appraisal:record:read` 不显示不发请求；一页 200 条按 50 一批并发合并）；④考核详情新增「查看 360」入口（无员工档案查看权限则隐藏，父级取档案后开抽屉）；⑤`scripts/smoke-appraisal-link-m2-05.ps1` **30 PASS / 0 FAIL**；`@em/web type-check` + `build` 退出码 0；admin 浏览器实测：员工列表列显示 92/100 优秀·申诉中、80/100 良好·已通过、其余 —，360 考核块 4 条按期间倒序，考核详情「查看 360」跳转正常，中越双语无原始 key。待领导浏览器验收
- [x] M2-06 表单回车误触原生提交缺陷修复 —— ✅ **2026-11-23 完成**。`views/talk/TalkFormDrawer.vue`、`views/dept/DeptFormDialog.vue`、`views/employee/EmployeeProfileDrawer.vue`、`views/employee/EmployeeSkillDrawer.vue`（2 处）、`views/skill/SkillFormDialog.vue` 共 6 处 `el-form` 补 `@submit.prevent`；`pnpm --filter @em/web build` 退出码 0；浏览器复测：新增抽屉员工搜索框回车后抽屉保持打开、输入值保留、URL 不再被追加提交参数

## M3 · 考试闭环（进行中）

- [x] M3-01 题库（6 题型 + 实操评分表，中越双语） —— ✅ **2026-11-23 11:05 完成**（10:52 开工登记）。**交付**：①迁移 `20261123034920_exam_question_m3_01` 建 `exam_question` / `exam_question_option` / `exam_question_rubric` 三表（题干与解析中越双语 + 英语选填、软删 `deletedAt`、`version` 乐观锁；答案分落入选项 `isCorrect`、`fillAnswers` 按空顺序、`answerZh/Vi`、评分表 `maxScore`）；②后端 `modules/exam/`（DTO / Repository / Service / Module）+ `ExamQuestionController` 六路由：`GET /exam-questions`（分页 + 关键字 + 题型）、`GET /exam-questions/stats`、`GET /:id`、`POST`、`PATCH`、`DELETE`，挂 `exam:question:read/create/update/delete`，写操作全带 `@Audit`；③校验口径：中越题干必填、单选恰 1 个正确、多选 ≥3 项且 ≥2 正确、判断固定 2 项、填空至少 1 个非空答案、实操评分项合计等于题目分值；错误码 4008 编号重复 / 4009 结构不符 / 4010 评分表不符 / 4011 题目不存在；④`/stats` 与列表同一 where（随筛选联动），返回各题型计数、实操数、评分表异常数、平均分值；⑤前端 `/exam/questions`（指标卡 + 筛选 + 列表 + 按题型动态表单的新增/编辑抽屉）与三语词条，已登记 `view-registry.ts`；⑥演示题 9 道（`prisma/seed-exam-question.ts`，幂等，覆盖六题型）；⑦`scripts/smoke-exam-question-m3-01.ps1` **36 PASS / 0 FAIL**
- [x] M3-02 知识点标签与难度、题目审核发布 —— ✅ **2026-11-23 17:55 完成**（12:53 开工登记）。**交付**：①迁移 `20261123055811_exam_question_m3_02` 建 `exam_knowledge_point`（编号唯一、中越必填英选填、启用、排序、软删、`version`）+ `exam_question_knowledge_point` 关联表 + `ExamQuestionDifficulty`（EASY/MEDIUM/HARD）/ `ExamQuestionStatus`（DRAFT/PENDING/PUBLISHED/REJECTED）两枚举 + `exam_question` 增难度/状态/审核人/审核时间/审核意见/发布时刻；②后端 `modules/exam/` 知识点 DTO·Repository·Service + `ExamKnowledgePointController`（列表带引用题数、`$transaction` 避免 N+1；`PATCH`/`DELETE` 带乐观锁，被引用不可停用删除），题目仓库增难度/状态/知识点筛选与 `pending`/`published`/`byDifficulty` 统计，服务增 `submit`/`review`/`withdraw` 状态机（发布前中越题干校验 4002、驳回必填意见 4016、停用知识点不可关联 4017）；③权限码 `exam:question:review` / `exam:knowledge-point:read` / `manage`，错误码 4012–4017；④前端题库页增难度/审核状态/知识点筛选与列、待审核/已发布/难度分布指标卡、按状态给提交/审核/撤回动作、审核弹窗、知识点管理弹窗，表单抽屉增难度（默认中等）与知识点多选，三语词条齐全；⑤演示知识点 6 个（`prisma/seed-exam-knowledge-point.ts`），9 道题回填难度/标签/状态；⑥`scripts/smoke-exam-review-m3-02.ps1` **46 PASS / 0 FAIL**；⑦shared / api / web 构建全绿，admin 浏览器点验通过（含越南语界面）
- [x] M3-03 组卷（手动/随机规则、分值、及格线） —— ✅ **2026-11-25 09:37 完成**（09:22 开工登记）。**交付**：①迁移 `20261125022227_exam_paper_m3_03` 建 `exam_paper` / `exam_paper_question` / `exam_paper_rule` 三表与 `ExamPaperMode` / `ExamPaperStatus` 枚举；②shared 增组卷契约类型与错误码（4003 试卷不存在 / 4004 总分不符 / 4019–4024 等）、权限码 `exam:paper:read`(410) / `manage`(411) / `publish`(412)；③后端 `modules/exam`（`exam-paper.dto/repository/service`）+ `ExamPaperController` 八路由：列表（关键字/方式/状态 + 分页）、`stats`（与列表同一 where 联动）、`next-code`（`P-YYYY-####` 流水）、详情、新增、修改（`version` 乐观锁）、发布/撤回、软删；④口径：只有 `PUBLISHED` 题可入卷、同一题不重复；总分服务端按题目分值合计（随机卷 = Σ 数量×每题分值），及格线 `0 < passScore ≤ totalScore`；随机卷保存前可 `POST /exam-papers/preview` 试算（题量不足即报错不落库）；已发布冻结不可改/删，需先撤回；⑤`prisma/seed-exam-paper.ts` 授权三个权限码并造演示卷 P-2026-0001（手动 5 题 31 分已发布）、P-2026-0002（随机 3 题 14 分 2 条规则草稿）；⑥前端 `/exam/papers` 列表（6 张指标卡 + 三筛选 + 发布/撤回/删除二次确认）、`ExamPaperFormDrawer.vue`（手动选题弹窗逐题改分值 / 随机规则表 + 试算，实时合计总分）、三语词条、`view-registry.ts` 路由登记；⑦`scripts/smoke-exam-paper-m3-03.ps1` **49 PASS / 0 FAIL**；⑧构建全绿（shared / api / web `type-check` + `vite build`）；⑨admin 浏览器实测：列表与指标、编辑抽屉（详情回填 + 规则试算「3 题 / 14 分」）、新建随机卷全链路（P-2026-0003 → 发布 → 撤回 → 删除，数据已清理回 2 卷）、关键字筛选指标联动、空题保存拦截。踩坑：抽屉初版用 `pageSize: 200` 拉已发布题被后端上限 100 拦成 400（页面提示「参数校验失败」+「试卷详情加载失败」），改为按页 100 循环拉取后正常 |
- [ ] M3-04 考试下发（按车间/岗位/指定人、时间窗、重考次数）
- [ ] M3-05 作答端（PC + 平板 H5）、断线续答
- [ ] M3-06 客观题自动判分、主观题人工阅卷
- [ ] M3-07 防作弊（切屏记录、题目乱序、选项乱序）
- [x] M3-08 题库「实操题」指标卡副标题修正 —— ✅ **2026-11-23 11:26 完成**（11:20 开工登记，来源：M3-01 点验记录的 P3 待改进项）。**问题**：`ExamQuestionList.vue` 实操题卡副标题复用全库 `avgScore`，无筛选时与相邻「评分表异常」卡同值（均 10.56），信息重复。**交付**：①`ExamQuestionSummary` 增 `avgPracticalScore`（与列表同一个 where，只统 `type=PRACTICAL` 的默认分值均值，两位小数），repository/service 逐层透传；②实操题卡副标题改「实操题平均分值 25」，筛选范围内无实操题时留空；③「评分表异常」卡无异常时不再回退显示全库均分（留空），两卡彻底不重复；④三语词条新增 `exam.question.metric.avgPracticalScore`（实操题平均分值 / Điểm trung bình câu thực hành / Practical avg score）；⑤**顺带修正同类缺陷**：原 `summary` 把 `type` 覆盖在 `where` 之后，题型筛选为非实操类时 `rubricMismatch` / 实操均分仍按全库实操题算（`type=SINGLE_CHOICE` 下实操均分误返 25），现改为筛选非实操题型时实操集合置空。**验证**：`@em/shared` / `@em/api`（nest build）/ `@em/web`（vue-tsc + build）全绿；接口复验三条筛选——无筛选 `avgPracticalScore=25`、`type=PRACTICAL` 25、`type=SINGLE_CHOICE` 0（`practical=0`）；前端构建产物已含新分支，界面目视复验待领导登录后进行。**产出路径**：`packages/shared/src/types.ts`、`apps/api/src/modules/exam/exam-question.repository.ts`、`exam-question.service.ts`、`apps/web/src/views/exam/ExamQuestionList.vue`、`apps/web/src/locales/exam.ts`。**领导验收**：2026-11-23 12:52 领导验收通过（提交 `8c0ac92`）
- [x] M3-09 顶部语言切换按钮中文文字变形修复 —— ✅ **2026-11-23 17:57 完成**（17:56 开工登记，来源：领导截图反馈「语言选择的文字，调整下，你看上图，中文都变形了」）。**问题**：`AppNavbar.vue` 的语言按钮复用了 `.header-icon-btn`（固定 `32px × 32px`、`display: grid`、无 `white-space` 约束），12px 字号的中文标签「简体中文」在 32px 内被逐字折行成竖排，并向下溢出 header。**交付**：①`styles/index.css` 新增 `.header-locale-btn`（`inline-flex` + `flex: 0 0 auto`、`width: auto`、`min-width: 32px`、`max-width: 120px`、`padding: 0 8px`、`white-space: nowrap`、`text-overflow: ellipsis`，字体 12px/600 从内联样式移入 CSS）；②`AppNavbar.vue` 语言按钮改挂 `header-icon-btn header-locale-btn` 并去掉内联字号，下拉选项与三语切换逻辑未动，`header-icon-btn` 其他用法（折叠按钮、用户菜单）不受影响。**验证**：playwright 实测——中文按钮 `64.8 × 32`、文字 span 高 `12px`（单行）、`white-space: nowrap`、`scrollWidth ≤ clientWidth` 无溢出；越南语「Tiếng Việt」`74.9 × 32` 单行；相邻折叠按钮仍 `32 × 32`、header 高 `58px` 未撑高；`@em/web` `type-check` + `vite build` 通过。**产出**：`apps/web/src/layout/components/AppNavbar.vue`、`apps/web/src/styles/index.css`、截屏 `_work/m3-09-navbar-locale-zh.png`

## M4 · 统计分析与班组长评选（未开始）

- [ ] M4-01 成绩统计（通过率、平均分、分布、趋势）
- [ ] M4-02 知识点掌握热力图
- [ ] M4-03 车间/班组排名与个人成长曲线
- [ ] M4-04 评选资格门槛（工龄、考核等级、考试成绩、技能等级）
- [ ] M4-05 多维加权评分 + 评议投票 + 公示 + 任期

## M5 · MCP / Agent 接入（未开始）

- [ ] M5-01 MCP Server 骨架（stdio + Streamable HTTP）
- [ ] M5-02 只读工具 7 个（employee.search / get_profile / skill_matrix / talk.list / appraisal.list / exam.result_summary / election.candidates）
- [ ] M5-03 Agent 鉴权（client_credentials）与数据范围收窄
- [ ] M5-04 字段脱敏与调用审计（mcp_call_log）
- [ ] M5-05 写操作两步确认（confirm_token）
- [ ] M5-06 Outbox 事件与 Webhook

## M6 · 加固上线（未开始）

- [ ] M6-01 压测（500 并发考场）
- [ ] M6-02 备份恢复演练
- [ ] M6-03 安全自查（越权、注入、上传）
- [ ] M6-04 三语词条校对
- [ ] M6-05 管理员培训材料

---

## 当前进行中

| 编号 | 任务 | 下一步动作 |
|---|---|---|
| M1-01 | 员工子表（教育/合同/调动/紧急联系人） | ✅ 已完成：后端 8 个 CRUD 路由 + 前端抽屉四页签，待领导验收 |
| M1-05 | 技能库与岗位技能要求矩阵 | ✅ 已完成：技能 CRUD + 1–5 级定义整体保存 + 岗位矩阵，冒烟 24 PASS，待领导验收 |
| M1-04 | 员工 360 视图（A 段） | ✅ 已完成：`GET /employees/:id/360` 五块聚合（档案/技能/证书真实数据 + 考核/谈话/考试占位）、前端「360 视图」抽屉三语、冒烟 30 PASS、admin 浏览器验收通过，待领导验收；B 段见 M1-09 |
| M1-07 | 技能矩阵看板（车间 × 技能 × 人数热力图） | ✅ 已完成：`GET /skill-board` 聚合接口 + `/skills` 第三页签热力图（双色阶口径、指标卡、合计行列、三语），冒烟 28 PASS，浏览器实测通过，待领导验收 |
| M1-08 | 证书表单前端日期预校验 | ✅ 已完成：发证晚于到期时本地红字拦截并自动重算，浏览器实测通过，待领导验收 |
| M1 | 里程碑推进 | 🔄 M1-01～M1-08 已全部交付（90%）；剩 M1-09 员工 360 B 段，依赖 M2/M3 的谈话、考核、考试模块落地 |
| M2-01 | 谈话记录 | ✅ 已完成：`rec_talk` 三表 + `/talks` 六接口 + 附件上传下载 + 保密级别遮蔽 + `/talks` 页面三语，冒烟 34 PASS，admin 浏览器实测通过，待领导验收 |
| M2-06 | 表单回车缺陷修复 | ✅ 已完成：6 处 `el-form` 补 `@submit.prevent`（谈话/部门/员工档案/员工技能证/技能表单），构建通过，浏览器复测回车不再关闭抽屉，待领导验收 |
| M2-02 | 谈话跟进事项 | ✅ 已完成：`rec_talk_follow_up` + 跟进事项增改删完成撤销 + `/talk-follow-ups` 待办页（指标卡/逾期标红/筛选）+ 详情抽屉跟进区段 + 三语，冒烟 58 PASS，admin 浏览器实测通过，待领导验收 |
| M2-03 | 考核模板（指标、权重、评分区间） | ✅ 已完成：三表 `rec_appraisal_template*` + 七接口（含 stats 与 status）+ 权重/区间强校验 + `/appraisal/templates` 列表与编辑抽屉三语，冒烟 50 PASS，构建全绿；**2026-11-23 10:06 admin 浏览器验收通过**（含 1 处词条路径缺陷修复），待领导验收 |
| M2-04 | 考核录入、复核、申诉 | ✅ **2026-11-23 10:18 完成**（10:08 开工登记）。**交付**：①迁移 `20261123030856_appraisal_record_m2_04` 建 `rec_appraisal_record` / `rec_appraisal_score` / `rec_appraisal_event`（uuid、审计字段、软删、`version` 乐观锁、指标名称/权重/满分与等级名称快照，模板改动不影响历史）；②shared 增 `appraisal:record:update`(305) / `appeal`(306) / `delete`(307) 权限码与错误码 `APPRAISAL_SCORE_INVALID`(3107/400)、`APPRAISAL_PERIOD_INVALID`(3108/400)、`APPRAISAL_TEMPLATE_INACTIVE`(3109/400)、`APPRAISAL_GRADE_NOT_MATCHED`(3110/400)、`APPRAISAL_APPEAL_INVALID`(3111/400)、`APPRAISAL_REVIEWER_INVALID`(3112/400)；③后端 `modules/appraisal/dto/appraisal-record.dto.ts` + `appraisal-record.repository.ts` + `appraisal-record.service.ts` + `adapters/http/appraisal-record.controller.ts`：录入/编辑/提交/复核/申诉/撤回/处理/删除 + 列表与 `stats`；总分 = Σ(得分 ÷ 指标满分 × 权重) × 满分 ÷ 100 两位小数，等级按区间匹配；状态机 `DRAFT → SUBMITTED → APPROVED/REJECTED`（驳回可改后重提）、`APPROVED → APPEALING → 维持/改判回 APPROVED`；复核人与录入人同一人拒（3112）；数据范围按被考核人部门 + 本人；④前端 `api/appraisal.ts` 记录段 + `views/appraisal/AppraisalRecordList.vue` + `AppraisalRecordFormDrawer.vue` + `AppraisalRecordDetailDrawer.vue`（指标卡 7 项、筛选、行内提交/删除、录入抽屉实时预览加权总分与等级、详情抽屉按状态给复核/申诉/撤回/处理动作 + 时间线）+ 三语词条 + 路由 `/appraisals`；⑤`scripts/smoke-appraisal-record-m2-04.ps1` **42 PASS / 0 FAIL**；构建全绿（shared / api / web），待领导浏览器验收 |
| M2-05 | 考核结果与员工档案联动 | ✅ **2026-11-23 10:44 完成**（10:36 开工登记）。**交付**：①`GET /appraisals/latest?employeeIds=` 批量取每个员工最近一次考核结果（≤50 个 id、越权静默不返回）；②员工 360 考核块接真数据（仅 APPROVED/APPEALING、最近 5 条、`total` 为结果总数、无权限`FORBIDDEN`）；③员工列表「最近考核」列（无权限隐藏）与考核详情「查看 360」入口（无档案权限隐藏）；④`scripts/smoke-appraisal-link-m2-05.ps1` **30 PASS / 0 FAIL**，`@em/web type-check` + `build` 全绿，admin 浏览器实测通过（含中越双语），待领导验收 |
| M2 | 里程碑推进 | 🔄 M2-01、M2-02、M2-03、M2-04、M2-05、M2-06 已全部交付（M2 进度 100%），待领导验收 |
| M3-01 | 题库（六题型 + 实操评分表） | ✅ **2026-11-23 11:05 完成**（10:52 开工登记）：三表迁移 + `/exam-questions` 六接口 + `/exam/questions` 页 + 9 道演示题 + 冒烟 36 PASS；**11:16 admin 浏览器界面点验通过**（列表/关键字筛选/新增抽屉/单选与实操编辑抽屉/删除二次确认/三语切换），待领导验收；下一步 M3-02 知识点/难度/审核发布 |
| M3-08 | 题库实操题指标卡副标题修正 | ✅ 2026-11-23 11:26 完成：stats 增 `avgPracticalScore`（实操题均分），实操题卡副标题改显该题型均分、「评分表异常」卡无异常时留空；顺带修正题型筛选非实操类时实操统计越界的缺陷；shared/api/web 构建全绿；**2026-11-23 12:52 领导验收通过**（提交 `8c0ac92`） |
| M3-02 | 知识点标签与难度、题目审核发布 | ✅ **2026-11-23 17:55 完成**（12:53 开工登记）：知识点表 + 两枚举 + 审核状态机 + 前端筛选/审核弹窗/知识点管理，冒烟 46 PASS，admin 浏览器点验通过，待领导验收 |
| M3-09 | 顶部语言切换按钮文字变形修复 | ✅ **2026-11-23 17:57 完成**（17:56 开工登记）：新增 `.header-locale-btn` 让语言按钮宽度自适应（32–120px）+ `nowrap`，文字不再逐字竖排；playwright 实测中文 64.8×32、越南语 74.9×32 均单行无溢出，相邻按钮仍 32×32，`vue-tsc` + `vite build` 通过，待领导验收 |
| M3-03 | 组卷（手动/随机规则、分值、及格线） | ✅ **2026-11-25 09:37 完成**（09:22 开工登记）：试卷三表 + `ExamPaperController` 八路由 + `/exam/papers` 列表与组卷抽屉（手动选题/随机规则 + 试算）+ 三语词条，冒烟 49 PASS，shared/api/web 构建全绿，admin 浏览器全链路实测通过，待领导验收 |
| M3 | 里程碑推进 | 🔄 M3-01、M3-02、M3-03、M3-08、M3-09 已交付（9 项中 5 项完成，约 56%）；下一步 M3-04 考试下发（按车间/岗位/指定人、时间窗、重考次数） |

---

## 阻塞与待决策

| 编号 | 事项 | 影响 | 需要谁定 |
|---|---|---|---|
| Q-01 | 考试端形态（PC / 平板 H5） | M3 工期 ±1 周 | 领导 |
| Q-02 | 实操题判分方式（现场打分 / 视频远程阅卷） | M3 存储与流程设计 | 领导 |
| Q-03 | 是否与设备管家/考勤/企业微信做单点登录 | M1 集成工作量 | 领导 |
| Q-04 | 历史花名册 Excel 的来源与字段 | M1 导入适配 | HR |
| Q-05 | 班组长评选权重规则 | M4 参数设计 | 领导 / HR |
| Q-06 | 生产部署环境（服务器规格、是否允许 Docker） | M6 部署方案 | 领导 / IT |

---

## 进度日志

| 时间 | 事项 | 结果 |
|---|---|---|
| 2026-11-25 09:37 | M3-03 收工 | ①面板/后端/前端全部就位：试卷三表迁移 + shared 类型与错误码 + `ExamPaperController` 八路由（列表/stats/next-code/详情/新增/修改/发布撤销/软删）+ `prisma/seed-exam-paper.ts` 演示卷 2 张；②`scripts/smoke-exam-paper-m3-03.ps1` **49 PASS / 0 FAIL**；③`@em/shared build`、`@em/api build`、`@em/web type-check`、`@em/web build` 均通过；④admin 浏览器实测：`/exam/papers` 列表与 6 张指标卡（总数 2 / 草稿 1 / 已发布 1 / 手动 1 / 随机 1 / 平均及格率 60%）、编辑抽屉详情回填与规则试算（3 题 / 14 分）、新建随机卷 P-2026-0003 → 发布 → 撤回 → 删除全链路、关键字筛选指标联动（总数 1 / 已发布 0）、空题保存被拦「至少选择 1 道题」，测试数据已清理回 2 卷；⑤修复：抽屉拉已发布题由 `pageSize: 200` 改为按页 100 循环（后端上限 100，原写法会导致详情抽屉 400 报错）；⑥M3 进度 56%（5/9），下一条 M3-04 考试下发 |
| 2026-11-25 09:22 | M3-03 开工登记 | 按 task.md 规则登记开工（依赖 M3-01 题库、M3-02 审核发布已交付）：只有 `PUBLISHED` 题可入卷；试卷方式 MANUAL（手动选题、逐题可调分值）/ RANDOM（题型+难度+知识点+数量+每题分值规则，服务端抽题后固化到卷）；总分服务端按各题分值合计，及格线 `0 < passScore ≤ totalScore`，时长默认 60 分钟；状态 DRAFT→PUBLISHED，发布需 ≥1 题且及格线合法，已发布不可改卷/删、先撤回；权限沿用 `exam:paper:read`(410)/`manage`(411)/`publish`(412)。改造面：迁移 `exam_paper`/`exam_paper_question`/`exam_paper_rule` + shared 类型与错误码 + `modules/exam` 试卷 DTO·Repository·Service + `ExamPaperController` + 前端 `/exam/papers` + 三语词条 + `scripts/smoke-exam-paper-m3-03.ps1` |
| 2026-11-23 17:57 | M3-09 收工 | ①`styles/index.css` 新增 `.header-locale-btn`（`inline-flex`、`width: auto`、`min-width: 32–120px`、`padding: 0 8px`、`white-space: nowrap`、`text-overflow: ellipsis`），语言按钮不再沿用 32px 方形图标尺寸，「简体中文」恢复横排单行；②`AppNavbar.vue` 换类并去掉内联字号，`header-icon-btn` 其他用法未动；③playwright 实测：中文按钮 64.8×32、文字 span 高 12px（单行）、无溢出，越南语「Tiếng Việt」74.9×32 单行，折叠按钮仍 32×32、header 高 58px 未撑高；④`@em/web` `type-check` 与 `vite build` 均通过（7.09s），截屏 `_work/m3-09-navbar-locale-zh.png` |
| 2026-11-23 17:56 | M3-09 开工登记 | 按 task.md 规则登记开工（来源：领导截图反馈语言选择文字变形）。定位：`AppNavbar.vue` 语言按钮复用 `.header-icon-btn`（固定 32×32、`display: grid`），中文四字在 32px 内逐字折行成竖排并溢出 header；口径：独立 `.header-locale-btn` 宽度自适应 + `nowrap`，三语标签统一横排单行，下拉与切换逻辑不动 | ①迁移 `20261123055811_exam_question_m3_02` 已应用并 `prisma generate`：`exam_knowledge_point` + `exam_question_knowledge_point` + 两个枚举 + `exam_question` 难度/状态/审核轨迹/发布时刻列；②shared 增难度与状态类型、知识点契约、列表项 `version`，权限码 `exam:question:review`(404) / `exam:knowledge-point:read`(405) / `manage`(406) 入目录，错误码 4012 状态流转非法 / 4013 知识点不存在 / 4014 编号重复 / 4015 被引用不可停用删除 / 4016 驳回必填意见 / 4017 停用知识点不可关联；③后端知识点四接口（列表带引用题数、一次 `$transaction` 查完避免 N+1；编辑/删除带乐观锁与引用保护），题目 `buildWhere` 增难度/状态/知识点筛选、`summary` 增 `pending`/`published`/`byDifficulty`，`submit`/`review`/`withdraw` 全走 `BizException`，仅 DRAFT/REJECTED 可编辑删除（编辑回 DRAFT 并清审核轨迹）；④前端三筛选与列、待审核/已发布（占比）/难度分布指标卡、按状态显示 提交审核/审核/撤回/编辑/删除、审核弹窗、知识点管理弹窗、表单抽屉难度与知识点多选、三语词条；⑤演示知识点 6 个（KP-2026-001～006）、9 道题回填难度/标签/状态（已发布 5 / 待审核 2 / 已驳回 1 / 草稿 1）；⑥`scripts/smoke-exam-review-m3-02.ps1` **46 PASS / 0 FAIL**（知识点 CRUD 与 4013/4014/4015、难度默认与筛选、状态机全链路、驳回意见 4016、停用标签 4017、统计同口径、mgr01 403、末尾清理）；⑦构建全绿：shared / `nest build` / `vue-tsc` + `vite build`；⑧admin 浏览器点验：指标卡 9（待审核 2 / 已发布 5 = 56% / 简单 2·中等 4·困难 3）、三筛选、审核弹窗、知识点管理 6 标签带引用题数、新增抽屉难度+知识点、越南语词条无原始 key。踩坑：新权限码只改代码不 `pnpm db:seed` 会 403（1005，登录权限取自库内 `permission` 表），seed 后需重启 API 清权限缓存；`questionListSelect` 漏 `version` 导致 `nest build` TS2339 |
| 2026-11-23 12:53 | M3-02 开工登记 | 按 task.md 规则登记开工（依赖 M3-01 题库已交付、已验收）：读 M3-01 实现（`exam_question` / 选项 / 评分表三表、六路由、三语词条、36 PASS 冒烟）与 `shared/permissions.ts` 既有 `exam:question:review`（404，BUTTON）。口径：①知识点 `exam_knowledge_point` 全厂共享（编号唯一、中越必填英选填、启用停用、软删），题目 ↔ 知识点多对多（`exam_question_knowledge_point`）；②难度 `ExamQuestionDifficulty` 三档 EASY/MEDIUM/HARD，库表默认 MEDIUM；③审核状态 `ExamQuestionStatus` 四态 DRAFT→PENDING→PUBLISHED/REJECTED，PENDING/PUBLISHED 可撤回回 DRAFT；提交审核前须中越题干齐全（复用 4002），审核通过即发布并记录审核人/时间/意见；④仅 DRAFT/REJECTED 可编辑与软删（避免已发布内容被静默改动），其余状态需先撤回；⑤新增错误码 4012 状态流转非法、4013 知识点不存在、4014 知识点编号重复、4015 知识点被引用不可停用/删除；⑥知识点维护用 `exam:knowledge-point:read` / `exam:knowledge-point:manage`，题库仍不裁数据范围。改造面：迁移 + `packages/shared`（types / permissions / error-codes）+ `modules/exam`（知识点 DTO·Repository·Service + 题目仓库状态流转）+ `exam-question.controller` 增 `submit/review/withdraw` 与知识点接口 + 前端 `api/exam.ts`、列表筛选/列/审核弹窗、表单抽屉难度与知识点、三语词条 + 演示知识点 + `scripts/smoke-exam-question-m3-02.ps1` |
| 2026-11-23 11:20 | M3-08 开工登记 | 按 task.md 规则登记开工（来源：M3-01 点验记录的 P3 待改进项）：实操题指标卡副标题复用全库 `avgScore`，无筛选时与「评分表异常」卡同值重复。口径：①`/exam-questions/stats` 增 `avgPracticalScore`，与列表同一个 where，只统计 `type=PRACTICAL` 的默认分值均值、两位小数；②前端实操题卡副标题改「实操题平均分值 X」，范围内无实操题留空；③「评分表异常」卡无异常时不再回退显示全库均分。改造面：`shared/types.ts`、`exam-question.repository.ts`、`exam-question.service.ts`、`ExamQuestionList.vue`、`locales/exam.ts`，无新增迁移与接口路径 |
| 2026-11-23 11:26 | M3-08 收工 | 接口层复验：无筛选 `total=9 practical=2 mismatch=0 avgScore=10.56 avgPracticalScore=25`；`type=PRACTICAL` 时 25；`type=SINGLE_CHOICE` 时 `practical=0 avgPracticalScore=0`（修正前误返 25）。另修正 repository 里 `where` 被 `type` 覆盖导致 `rubricMismatch` 也受题型筛选影响的问题。构建：`@em/shared` / `@em/api` / `@em/web`（vue-tsc + build）全绿。注：`@em/api build` 会覆写 start:dev 的 `dist/main`，已停旧进程后重新拉起（t289，已启动于 3200）；界面目视复验待领导登录后进行 |
| 2026-11-23 12:52 | M3-08 验收通过 | 领导在会话中验收通过（原话：「M3-08 指标卡修复我验收通过」）。实操题卡副标题显示 `avgPracticalScore`、无实操题留空，「评分表异常」卡不再与其同值重复；无代码变更。台账标记验收通过并提交 |
| 2026-11-23 11:16 | M3-01 浏览器界面验收 | admin 登录后实测 `/exam/questions`：①列表 9 条，指标卡与列表同口径（总数 9 / 选择题 5（单选 2·多选 2·判断 1）/ 实操 2 / 评分表异常 0 / 平均分值 10.56）；②关键字「点检」筛选降为 1 条且指标卡同步（符合页面注释「指标卡与列表共用一个筛选条件」的刻意设计），重置恢复 9 条；③新增抽屉：默认单选 4 选项 A 为正确、分值 5、题干中越必填英语选填，编号框 `Q-2026-0001` 为写死示例占位（非默认值，不会误重号）；④Q-2026-0001 编辑抽屉回填完整（题干三语、4 选项中越、A 正确、解析中越）；⑤Q-2026-0009 实操编辑抽屉回填 4 个评分项 10+8+7+5=30 且提示「评分项合计 30 / 题目分值 30」，把末项改成 9 后提示实时变 34 且保存被前端硬拦；⑥删除弹二次确认（含编号与「删除后不再出现在列表中」），取消后数据仍 9 条、`updatedAt` 未变；⑦切越南语后菜单/标题/表头/按钮/卡片全部为越语词条，切回中文正常。**限制**：`el-select`（题型下拉、切换题型）在 AI 浏览器点不到弹层，改用接口补验——六种题型 `list.total` 与 `stats.total` 逐类一致（单选 2 / 多选 2 / 判断 1 / 填空 1 / 简答 1 / 实操 2，合计 9），实操类筛选下 `avgScore=25` 证明统计随筛选范围走。**待改进（P3，不影响验收）**：实操题指标卡副标题复用全库 `avgScore`，无筛选时与相邻「评分表异常」卡同值（均 10.56），信息重复；建议改为该题型平均分值或不显示。 |
| 2026-11-23 11:05 | M3-01 收工 | ①迁移 `20261123034920_exam_question_m3_01` 已应用并 `prisma generate`；②后端 `modules/exam/` + `adapters/http/exam-question.controller.ts` 注册进 `http.module.ts`，`@em/shared` 与 `@em/api` 构建通过；③新增错误码 4010（评分表不符）、4011（题目不存在），避开既有 4001 重复键；④前端 `api/exam.ts` + `locales/exam.ts`（三语齐全并挂 `locales/index.ts`）+ `views/exam/ExamQuestionList.vue`、`ExamQuestionFormDrawer.vue` + `view-registry.ts` 登记 `/exam/questions`，`vue-tsc` 与 `vite build` 通过；⑤演示题 9 道导入成功；⑥冒烟 `scripts/smoke-exam-question-m3-01.ps1` 36 PASS（分页/筛选、统计同口径、六题型详情结构、五个错误码、乐观锁 409、软删后 404、越权 403、未登录 401）。踩坑：`groupBy` 的 `_count` 联合类型需先判 `typeof === 'object'` 再取 `_all`；PowerShell 5.1 读无 BOM 脚本会吃掉中文引号，冒烟脚本一律写 UTF-8 BOM |
| 2026-11-23 10:52 | M3-01 开工登记 | 按 task.md 规则登记开工：读 `rule.md` 与 M2 考核口径、`shared/permissions.ts` 的 `exam:question:read/create/update/delete/review`（401–404，路由 `/exam/questions`）。口径：①题库全厂共享、不裁数据范围（exam 模块不注入 `DataScopeService`，范围裁剪留到组卷/下发 M3-03/M3-04）；②六题型单选/多选/判断/填空/简答/实操，答案分别落选项 `isCorrect`、填空答案按空顺序、简答中越参考答案、实操评分表；③实操评分项合计必须等于题目分值且 ≥1 项；④中越双语必填、英语选填；⑤知识点/难度/审核发布留给 M3-02。改造面：迁移三表 + shared 类型与错误码 + `modules/exam` + `exam-question.controller.ts` + 前端 `api/exam.ts` / `locales/exam.ts` / `views/exam/*` + 路由与词条注册 + 演示数据 + 冒烟脚本 |
| 2026-11-23 10:44 | M2-05 收工 | ①无新增迁移（只读联动，复用 `rec_appraisal_record`）；②后端：`AppraisalRecordRepository` 增 `latestByEmployees`（按 `periodStart`、`reviewedAt` 倒序取首条）+ 员工维度结果查询，`AppraisalRecordService.latestByEmployees` 做数据范围裁剪与去重，`GET /appraisals/latest` 注册在 `:id` 之前，`employeeIds` 用 `ParseArrayPipe` + `@ArrayMaxSize(50)` 校验；`Employee360Service` 注入 `AppraisalRecordService`，`appraisals` 块 `READY`/`FORBIDDEN`，只收 APPROVED/APPEALING、`total` 为全部结果数；③前端：员工列表新增「最近考核」列（工号并行取数，无 `appraisal:record:read` 不显示不发请求，一页>50 按 50 分批并发合并），考核详情新增「查看 360」（无 `employee:profile:read` 隐藏），三语词条 `employee.column.latestAppraisal` / `employee.appraisal.*` / `appraisal.record.detail.view360`；④`scripts/smoke-appraisal-link-m2-05.ps1` **30 PASS / 0 FAIL**：期间格式 `YYYY-MM` 与起止 `YYYY-MM-DD`、只返回 APPROVED/APPEALING、每人最多一条、360 `total` 与结果条数一致、草稿/待复核/驳回不入档、无结果员工空数组、缺参/非法 uuid/超 50 个 400、worker 查他人不泄露、leader 只回范围内、范围外 360 被拦 403、不存在员工 404；⑤浏览器实测：员工列表「最近考核」NV0001 92/100 优秀·申诉中、NV0002 80/100 良好·已通过、其余 —；360 考核块 4 条按期间倒序；考核详情「查看 360」正常打开；中越双语标题与值无原始 key。已知：演示库中 AR-2026-0006/0008/0011 为早前界面测试留下的三条重复考核（NV0001 2026-09），故 360 显示 4 条，属测试数据残渣，待领导确认后可清理 |
| 2026-11-23 10:36 | M2-05 开工登记 | 按 task.md 规则登记开工：读 M2-04 考核记录实现（`AppraisalRecordRepository` 已有 `scopeWhere` 部门+本人裁剪、状态与期间字段完整）、`Employee360Service`（考核块当前固定 `MODULE_PENDING`）、`shared` 的 `EmployeeAppraisalItem` 契约与前端员工列表/360 抽屉。口径：①档案只收「考核结果」= `APPROVED` 或 `APPEALING`，草稿/待复核/已驳回不入档；②「最近考核」按 `periodStart` 倒序、同期间按 `reviewedAt` 倒序；③数据范围沿用考核记录仓库的部门+本人裁剪，功能权限 `appraisal:record:read`，无权限区块 `FORBIDDEN`；④批量接口 ≤50 个员工 id，越权员工静默不返回。改造面：shared 类型扩展 + 考核记录仓库两个只读查询 + service `listByEmployee`/`latestByEmployees` + `GET /appraisals/latest` + 360 编排 + 前端列表列/360 考核块/详情跳转 + 三语词条 + 冒烟脚本，无新增迁移 |
| 2026-11-23 10:18 | M2-04 收工 | ①迁移 `20261123030856_appraisal_record_m2_04` 已应用（三表 + `AppraisalRecordStatus` / `AppraisalEventType` 枚举），Prisma Client 重生成；②`prisma db seed` 重跑，新增 `appraisal:record:*` 六个权限码并授 HR_ADMIN / WORKSHOP_MANAGER / SUPER_ADMIN，`prisma/seed-appraisal-record.ts` 演示 6 条（草稿/待复核/已通过/已驳回/申诉中/改判）；③`scripts/smoke-appraisal-record-m2-04.ps1` **42 PASS / 0 FAIL**：编号 `AR-YYYY-####`、总分与等级服务端计算（80%→80/B、90%→90/A）、指标快照与轨迹、缺指标/超满分 3107、期间倒置 3108、未启用模板 3109、旧版本编辑 409、重复提交/重复复核 3102、录入人复核自己 3112、申诉理由过短 400、重复申诉 3111、撤回/维持/改判（90→88，轨迹记录前后分）、员工 create/review 403、员工列表只含本人、跨车间 404、已通过不可删 3102、软删后 404、统计 +1、审计 `appraisal` 模块留痕；④构建全绿：`pnpm --filter @em/shared build` / `@em/api build` / `@em/web type-check` + `build` 全部退出码 0；⑤浏览器验收待领导登录 AI 浏览器执行（AI 不代填密码） |
| 2026-11-23 10:08 | M2-04 开工登记 | 按 task.md 规则登记开工：读 `rule.md` §3–§8、`packages/shared/src/permissions.ts`（`appraisal:record:read`(302) / `create`(303) / `review`(304) 已存在，缺 update / appeal / delete）、`modules/appraisal/`（M2-03 模板三表与校验可直接复用）。口径：状态机 `DRAFT → SUBMITTED → APPROVED/REJECTED`（驳回可改后重提），`APPROVED` 可申诉 → `APPEALING` → 维持/改判回 `APPROVED`；总分 = Σ(得分 × 权重 ÷ 100) 两位小数，等级按模板区间匹配；指标名称/权重/满分与等级名称随记录快照，模板改动不影响历史；数据范围按被考核人部门 + 本人；新增 `rec_appraisal_record` / `rec_appraisal_score` / `rec_appraisal_event` 三表 |
| 2026-11-23 10:06 | M2-03 浏览器界面验收 | admin 登录后实测 `/appraisal/templates`：①指标卡 2/1/1/0/4 与列表同口径；②关键字「月度」筛选降为 1 条且统计同步；③新建模板——空必填被拦（模板编号/名称中越）、权重 60% 实时提示「需等于 100%，当前 60%」、调回 100% 后保存成功并在列表首位显示（草稿、1 指标、100%、2 区间、满分 100）；④编辑回填全部字段（含指标三语与评分区间）并显示「结构校验通过，可直接启用」，改备注保存成功；⑤启用 → 启用中 2、启用模板指标数 5；⑥归档 → 已归档 1，行内按钮变为 编辑/启用/退回草稿/删除；⑦软删 → 提示「删除为软删除，历史数据保留」，列表回到 2 条；⑧中越英三语切换标题/指标卡/表头/按钮/状态均正确（模板名单按库内三语列切换）；⑨审计日志见 `appraisal-template` create/update/status×2/delete 成功记录。**发现缺陷 1 处**：`AppraisalTemplateFormDrawer.vue` 的「添加指标 / 添加评分区间」按钮引用了不存在的 `appraisal.template.form.addIndicator|addGrade`，页面显示原始 key，已改为 `appraisal.template.action.*`；`@em/web build` 退出码 0；附带临时脚本核对词条三语 81 key 无缺失 |
| 2026-11-23 10:05 | M2-03 收工 | ①构建全绿：`pnpm build:shared` + `pnpm --filter @em/api build` + `pnpm --filter @em/web build` 退出码 0；②迁移 `20261123025214_appraisal_template_m2_03` 已应用（三表 + `AppraisalTemplateStatus` 枚举），Prisma Client 重生成，`prisma db seed` 重跑并新增两套演示模板（`AP-2026-MONTHLY` ACTIVE 4 指标 40/30/20/10 + A/B/C/D 区间；`AP-2026-PROBATION` DRAFT 3 指标 + 合格/不合格）；③`scripts/smoke-appraisal-template-m2-03.ps1` **50 PASS / 0 FAIL**：新建/详情/编辑、权重合计 60+30 拒 400/3105、区间空隙/重叠/未覆盖满分/等级编码重复 400/3106、编号重复 409/3104（软删记录仍占号）、worker01 读写 403、HR 可读、乐观锁旧版本 409、启用后 `stats.activeIndicators` +2、ACTIVE 禁删 400、归档→退回草稿、软删后详情 404/3103 且列表与统计回落、非法编号与零指标 400、审计 create/update/status/delete 留痕；④脚本踩坑两条已记入经验：PowerShell 双引号里 `$var?query` 会被整体当成变量名（需 `${var}?`），以及 `Invoke-WebRequest` 错误响应体要从 `$_.ErrorDetails.Message` 取才能断言错误码；⑤浏览器界面验收待领导登录 AI 浏览器后执行（AI 不代填密码） |
| 2026-11-23 10:05 | M2-02 收工 | ①构建全绿：`pnpm build:shared` + `pnpm --filter @em/api build` + `pnpm --filter @em/web build` 退出码 0；②迁移 `20261123023413_talk_follow_up_m2_02` 已应用，Prisma Client 6.19.3 重生成，`prisma db seed` 重跑（新增 2 个权限码已授权，TEAM_LEADER 12 项权限）；③`scripts/smoke-talk-followup-m2-02.ps1` **58 PASS / 0 FAIL**（增改删完成撤销、待办列表与统计同口径、逾期/剩余天数后端计算、`talk:followup:*` 缺权限 403、跨车间 404 且列表不串数据、机密谈话待办遮蔽、乐观锁 409、软删不可见、审计留痕）；④admin 浏览器实测：详情抽屉新增跟进事项（截止 2026-11-20 → 逾期 3 天）→ 完成 → 撤销 → 编辑改期至 11-25（状态转「待办」）全通过；待办页统计 5/4/1/3/1 与明细一致，关键字「纪律」筛选后统计同步降为 2/2/1/1/0，「详情」联动打开谈话抽屉且责任人姓名正常，越南语页面词条齐全。已知限制：Element Plus 远程搜索下拉（责任人选择）在 AI 浏览器读取里无选项编号，改用人工可选、功能由冒烟脚本覆盖 |
| 2026-11-23 09:55 | M2-03 开工登记 | 按 task.md 规则登记开工：读 `rule.md` §3/§5、`docs/数据库设计.md`、`packages/shared/src/permissions.ts`（`appraisal:template:read`(300) / `appraisal:template:manage`(301) 已存在，seed 中 HR_ADMIN / WORKSHOP_MANAGER 已授 `appraisal:*`），确认模板域只有权限码没有表与接口。口径：模板为全厂配置不挂数据范围；权重按百分比存 DECIMAL(5,2) 由服务端校验合计 100；评分区间为等级带宽（下限/上限 + 三语名称），校验不重叠且覆盖 0～满分；状态 DRAFT/ACTIVE/ARCHIVED，ACTIVE 不允许删除 |
| 2026-11-23 09:40 | M2-02 开工 | 按 task.md 规则登记开工：新增 `talk:followup:read`（MENU，`/talk-follow-ups`）/ `talk:followup:update`（BUTTON）权限码，TEAM_LEADER 角色补 `talk:followup:*`；建 `rec_talk_follow_up` 表并追加跟进事项接口、待办页与详情抽屉页签；逾期天数后端计算 |
| 2026-11-23 09:34 | M2-06 收工 | 缺陷根因：`el-form` 渲染为原生 `<form>` 但未阻止 submit，回车触发 GET 提交导致抽屉销毁（`destroy-on-close`）且表单值作 query 拼到 URL。修复：全站缺保护的 6 处 `el-form` 补 `@submit.prevent`（其中 4 处属 M1/系统模块同类缺陷，一并修）。复测：新增抽屉回车后抽屉保持、值保留、URL 无新参数；`pnpm --filter @em/web build` 退出码 0 |
| 2026-11-23 09:25 | M2-01 收工 | ①构建全绿：`pnpm build:shared` + `pnpm --filter @em/api build` + `pnpm --filter @em/web build` 退出码 0；②迁移 `20261123020629_talk_record_m2_01` 已应用，Prisma Client 6.19.3 重生成；③`scripts/smoke-talk-m2-01.ps1` **34 PASS / 0 FAIL**（列表字段口径、统计同口径、worker01 读写 403、机密正文与附件对无敏感权限账号置空、附件上传 201/下载内容一致/删除清零、mgr01 跨车间写 404、leader01 班组范围、乐观锁 409、软删后 404、审计留痕）；④admin 浏览器实测：指标卡 4/4/2/4 与列表同口径、关键字「纪律」筛选后统计同步降为 1、编辑保存并回显、中越英三语切换（越南语全量正确）、机密详情正文可见、审计日志可见 `talk` update/create/delete 记录；⑤发现缺陷：字典 `talk_type` 的 `labelEn`/`nameEn` 为 null（`prisma/seed.ts` 的 `DICT_SEEDS` 只写 zh/vi，所有字典同病），英语界面类型列回退中文 → 已记入建议任务；⑥角色侧以接口 403/404 结果 + 菜单权限机制（菜单来自后端 `/meta/menus` 按权限返回、路由 `registerMenuRoutes` 动态注册、按钮 `hasPermission` 控制）确认，mgr01/leader01/worker01 的界面替身行为无硬编码旁路 | 
| 2026-11-23 09:06 | M2-01 开工登记 | 读 `task.md`/`rule.md`/`schema.prisma`/`docs/数据库设计.md`；确认谈话域已有权限码 4 条（`talk:record:*`）、错误码 `TALK_NOT_FOUND`(3001)、字典 `talk_type`、菜单路由 `/talks`，但 `rec_` 表与模块尚未建。口径确定：新表 `rec_talk` + `rec_talk_participant` + `rec_talk_attachment`（软删 + 版本号），数据范围由 `DataScopeService` 按员工部门拼装，保密级别三档（NORMAL/INTERNAL/CONFIDENTIAL），机密级正文与附件按 `employee:sensitive:read` 或创建人/谈话人放行 |
| 2026-11-21 14:20 | 环境探测 | Node 24.22.2 / pnpm 10.6.5 / Docker 29.9.2（引擎未启动）/ 本机 3306 有 AppServ MySQL 8.0.17 |
| 2026-11-21 14:22 | 确认开发库方案 | 采用 Docker 独立 MySQL（3307），不动现有 3306 实例 |
| 2026-11-21 14:30 | 建立 monorepo 根配置 | package.json / pnpm-workspace.yaml / .gitignore ✅ |
| 2026-11-21 14:35 | 建立 infra | docker-compose（mysql 3307 + redis 6380）✅，待启动验证 |
| 2026-11-21 14:40 | 建立规范文档 | rule.md（架构与规范）+ task.md（进度台账）✅ |
| 2026-11-21 14:45 | 修正配置编码 | `.env` 注释改纯 ASCII，规避 Windows 控制台 GBK 乱码导致解析失败 |
| 2026-11-21 15:05 | 开发库就绪 | Docker MySQL 8 跑在 3308（3307 被 restaurant-mysql 占用）+ Redis 6380；应用账号 em_app，密码随机生成存档于 infra/.db-credential |
| 2026-11-21 15:20 | shared 包完成 | 52 条权限码、错误码表、公共类型，tsc 编译通过 |
| 2026-11-21 15:30 | 数据模型落地 | Prisma schema 24 张表，首次迁移 20261121073444_init 已应用 |
| 2026-11-21 15:40 | 种子数据完成 | 8 角色 / 52 权限 / 11 组织 / 5 账号 / 8 员工 / 5 技能（含中越双语） |
| 2026-11-21 16:10 | M0-10~14 后端内核 | Nest 骨架 + 认证（双令牌/bcrypt/失败锁定）+ 权限守卫 + 数据范围 + 字段脱敏，`tsc` 零错误启动成功 |
| 2026-11-21 16:20 | M0-15~18 业务模块 | 组织/员工（Excel 导入导出）/字典/审计 + 用户与角色授权，接口全部接入 HTTP 适配层 |
| 2026-11-21 16:30 | 冒烟测试通过 | `scripts/smoke-m0.ps1` 24 项全 PASS：5 账号登录、401/403 拦截、数据隔离（7/3/1 人）、脱敏、增改删、导出、审计 |
| 2026-11-21 17:05 | M0-19 前端骨架 | Vue3+Vite6+Element Plus+Pinia+vue-i18n 落地；`vue-tsc` 零错误、`vite build` 通过（gzip 约 420KB） |
| 2026-11-21 17:10 | shared 双产物 | `@em/shared` 增 ESM 产物（`module` 字段 + `dist/esm/package.json`），API 继续用 CJS，浏览器端 Rollup 可取具名导出 |
| 2026-11-21 17:25 | 前端联调 | 实测：登录页三语切换、令牌注入后 `/auth/me` 建会话、18 条菜单按 8 个模块分组渲染、面包屑与标题随语言变化、刷新深链接回落 404 的 bug 修复、失效令牌自动跳回登录页带 redirect |
| 2026-11-21 18:05 | M0-20 员工档案页面 | `api/employee.ts`（列表/详情/增改删/导出/模板/导入）+ `EmployeeList.vue` + `EmployeeFormDialog.vue` + `EmployeeImportDialog.vue`，`view-registry` 登记 `/employees`；三语词条独立成 `locales/employee.ts` 合并 |
| 2026-11-21 18:15 | 列表筛选缺陷修复 | 员工实际挂在班组上，按车间 `deptId` 精确匹配查不到人 → service 改为组织子树 `deptIdIn`（导出同步），一车间由 0 人恢复为 7 人；导入失败行提示补上原因明细 |
| 2026-11-21 18:30 | M0-20 冒烟通过 | `scripts/smoke-employee.ps1` 16 项全 PASS：筛选（关键字/车间/状态）、详情、编辑乐观锁 409、导出、重复导入拦截、失败行行号+原因、mgr 无导入/导出权限、数据范围隔离（9 人）、跨范围详情 403、worker 仅 1 人 |
| 2026-11-21 18:40 | M0-15 组织模块补强 | 在职人数排除离职（`employmentStatus != RESIGNED`，软删除不计）；新增 `assertTypeRule` 逐级校验（工厂→车间→部门→班组，顶级只能工厂）；改上级级联重算子树的 `path/level`；拒绝挂到自身/后代的循环；`GET /depts/tree` 按数据范围裁剪 |
| 2026-11-21 18:55 | M0-20 组织架构页面 | `api/dept.ts`（树/平铺/新建/编辑/删除/移动）+ `views/dept/DeptTree.vue`（左树右详情、类型标签、直属与含下级在职人数、拖拽换上级）+ `views/dept/DeptFormDialog.vue`（上级选择排除自身子树、类型随上级联动、编码创建后只读）+ `locales/dept.ts` 三语；`view-registry` 登记 `/system/depts`，另加 `/departments` 别名重定向 |
| 2026-11-21 19:05 | 角色权限补授 | 车间经理、部门主管原先没有 `system:dept:read`，导致员工表单组织下拉为空 → seed 补授权，并加 `prisma/grant-dept-read.ts` 对已有库幂等补数据（已执行：WORKSHOP_MANAGER 17 项、DEPT_SUPERVISOR 12 项） |
| 2026-11-21 19:15 | M0-20 组织冒烟通过 | `scripts/smoke-dept.ps1` 27 项全 PASS：树结构与在职人数口径（4 个班组逐一核对）、新增/编码重复 409、顶级非工厂 9001、车间下建工厂 9001、部门下建班组、改上级级联 path、循环 2104、自己是上级 2104、下级类型非法 9001、有下级 2102、有员工 2103、软删后列表消失、mgr 只看授权车间子树、mgr 新增 403、worker 看树 403、未登录 401 |
| 2026-11-21 19:25 | 浏览器验收 | Playwright 实测：菜单进入 `/system/depts`、`/departments` 重定向到 `/system/depts`、新增部门端到端成功（树即时刷新）、删除带二次确认并回空态、中/越双语渲染；截图 `artifacts/dept-tree-zh.png`、`artifacts/dept-tree-vi.png`。拖拽换上级已由接口验证（含级联与循环拦截），浏览器内拖拽建议人工点一次确认手感 |
| 2026-11-21 16:40 | M0-20 浏览器验收 | 用户管理：编辑显示名、分配角色、重置口令弹窗、删除（6→5 账号）；角色管理：新增 `UI_PROBE_ROLE`、授权与数据范围弹窗、删除（9→8）；审计日志：372 条、模块筛选 `user` 生效（72 条）、详情抽屉、分页正常。实测修掉 3 个缺陷并回归：①关联员工列显示 UUID → 后端补 `employee` 摘要、前端显示「工号 姓名」；②时间列早 7 小时 → 新增 `utils/datetime.ts` 统一本地时区；③审计对象列 `users:`/`user:` 前缀混用 → 拦截器 `normalizeModule` 归一。新增 `scripts/_ui-probe.ps1` 用于接口建探测账号。新增用户因口令不可代填标注为「人工自验」 |
| 2026-11-21 16:55 | M0-21 三角色联调 | `scripts/smoke-rbac-m0-21.ps1` 37 项全 PASS：mgr 17 权限 / leader 10 / worker 4；越权 15 项全 403；数据范围 9/4/1 人与期望集合完全一致，跨范围详情 403；脱敏 4 项（含 F9001 临时明文身份证端到端验证后还原）；mgr 可编辑范围内员工并回滚；菜单 mgr 9 条无系统页、worker 3 条。修复班组长员工页 403 报错（`deptApi.tree` 支持 `__silent`，无 `system:dept:read` 时隐藏部门筛选），`vue-tsc` 通过。产出 `docs/权限矩阵.md`、`docs/M0-21三角色联调记录.md` |
| 2026-11-21 16:55 | 台账时间戳勘误 | 本文件 18:05–19:25 期间几行的时间戳有笔误（实际动作发生在 15:30–16:40 区间），自本行起按系统时钟记录 |
| 2026-11-21 16:25 | M0-20 用户/角色首轮冒烟 | `scripts/smoke-user-role.ps1` 首轮 3 项 FAIL，逐层探针定位为**脚本问题**：库中 8 个角色全是内置角色，`$customRole` 为空导致 `roleIds:[null]` 被服务端正确 400；首条创建失败后用户名仍空闲，故「重复创建」返回 201。服务端无缺陷 |
| 2026-11-21 16:28 | 内置角色编码保护 | 内置角色 `code` 之前可被 PATCH 提交（字段被白名单剥离后仍返回 200，行为不可预期）→ `UpdateRoleDto` 增可选 `code`，`role.service.update` 中与当前编码不同直接 409（前端编辑表单本就不提交 `code`，无影响） |
| 2026-11-21 16:30 | 冒烟脚本修正 | 角色选取加内置角色兜底、重复登录名断言改 409、请求体改 UTF-8 字节（中文不再落库成 `???`）、停用角色后补回启用步骤；最终 **35 PASS / 0 FAIL** |
| 2026-11-21 16:32 | 测试数据清理 | 硬删 `smoke_*` / `probe*` / `p2_*` 账号及 `SMOKE_ROLE_*` 角色（含角色绑定、权限、数据范围），库回到 5 账号 / 8 内置角色 |
| 2026-11-21 16:35 | 审计模块名归一 | 拦截器按 URL 段取模块名，`/users` 与 `@Audit(module:'user')` 并存，同一模块被拆成两个筛选项 → 加 `MODULE_ALIASES` 归一为单数；历史 344 条记录同步归一（实测 PATCH `/roles` 记为 `role`） |
| 2026-11-21 16:40 | M0-20 审计日志页面 | `api/audit.ts` + `views/system/AuditLog.vue`（操作人/模块/动作/结果/时间范围筛选、分页、详情抽屉看脱敏入参）+ `locales/audit.ts` 三语；`view-registry` 登记 `/system/audit`。`vue-tsc` 通过；接口实测 344 条记录、`modules=auth,dept,employee,role,user` |
| 2026-11-21 17:00 | 环境复起 | Docker Desktop 原未启动（开发库 3308 不可达）→ 启动后 `em-mysql` 恢复；`pnpm dev:api`（3200）、`pnpm dev:web`（5173）起服务 |
| 2026-11-21 17:05 | 冒烟脏数据清理 | 新增 `scripts/cleanup-smoke-employees.ps1`，走 `DELETE /employees/:id` 软删 F9001、F9002（带审计）；复核 admin 10→8、mgr 9→7（一车间 6 + 二车间 1）、leader 4→3、worker 1；`docs/权限矩阵.md` §4 与 `docs/M0-21三角色联调记录.md` §2.2/2.3/§4 同步改为清理后口径 |
| 2026-11-21 17:08 | M0-21 清理后复跑 | `scripts/smoke-rbac-m0-21.ps1` 再跑 **37 PASS / 0 FAIL**（探针样本自动改取 NV0007 / NV0003 / NV0002，不依赖已删数据） |
| 2026-11-21 17:10 | M0-20 新增用户弹窗自验 | 浏览器实测 5 项 PASS：弹窗打开、空口令拦「请输入初始口令」、建号 `ui_probe02` 上列表、编辑显示名实时刷新、删除 6→5 且带二次确认；口令不由 AI 代填（接口建号 + UI 验改删）。发现 2 项可访问性缺陷（角色多选项无无障碍节点）→ 记 M0-23；产出 `docs/M0-20新增用户弹窗自验.md` |
| 2026-11-21 17:26 | M0-23 可访问性修复 | 新增 `apps/web/src/components/RoleCheckboxGroup.vue`（原生 checkbox + `aria-label`「角色名 编码」+ `role=group` + `data-role-code`）；`UserFormDialog` 角色由 `el-select multiple` 改为勾选组、`UserRoleDialog` 同步复用；`vue-tsc` 通过，浏览器实测 **6 PASS / 0 FAIL**（新增弹窗 8 项可定位可勾选、分配角色弹窗 8 项可定位、mgr01 预勾选正确、可勾选/反选）；产出 `docs/M0-23角色多选可访问性.md` |
| 2026-11-21 17:31 | M0 收尾构建 | `pnpm build`（`@em/shared` + `@em/api` + `@em/web`）全绿，web 产物落 `apps/web/dist`（入口 1.42 MB / gzip 461 KB）；M0 可交付，仅剩 git 仓库初始化与首次提交待领导确认 |
| 2026-11-23 07:40 | git 初始化 + 首次提交 | `git init` 后 `git add -A` 共 182 个文件，确认未纳入 `node_modules/`、`dist/`、`.env`、`infra/.db-credential`、`apps/api/uploads/`、`.playwright-mcp/`；首次提交 `7adfb62`「chore: M0 基线提交（骨架+认证+RBAC+数据范围+组织+字典+审计+员工档案）」，提交后工作区干净 |
| 2026-11-23 07:50 | M0 回归复核 | 重启 `dev:api`（3200）/`dev:web`（5173），`/meta/health` 返回 `ok`；`smoke-rbac-m0-21.ps1` 复跑 **37 PASS / 0 FAIL**（admin 8 人 / mgr 7 / leader 3 / worker 1，越权 15 项全 403）；浏览器登录态有效，18 个菜单可达 |
| 2026-11-23 08:00 | M1-01 员工子表后端 | 新增 `employee-profile.dto.ts` / `employee-profile.repository.ts` / `employee-profile.service.ts` / `employee-profile.controller.ts`，8 个 CRUD 路由（教育经历/合同/厂内调动/紧急联系人）挂 `@RequirePermissions` + `@Audit`，数据范围校验复用 `DataScopeService`；调动写入同步主档部门并自增 version；`pnpm build:shared` 与 `@em/api build` 通过 |
| 2026-11-23 08:00 | M1-01 员工子表前端 | 新增 `api/employeeProfile.ts` + `views/employee/EmployeeProfileDrawer.vue`（四页签 + 新增/编辑弹窗 + 删除二次确认，`canWrite` 走 `employee:profile:update`），`EmployeeList.vue` 操作列加「子档案」入口，三语词条补齐；`pnpm --filter @em/web build` 通过 |
| 2026-11-23 08:00 | M1-01 冒烟与浏览器实测 | 新增 `scripts/smoke-employee-profile-m1-01.ps1`：四类子表 CRUD、数据范围 403、无写权限 403、部门不存在 404、审计留痕、调动同步主档部门、重复删除 404 —— **19 PASS / 0 FAIL**；浏览器实测抽屉内新增/回显/删除教育经历闭环通过 |
| 2026-11-23 08:40 | M1-05 数据模型与后端 | `schema.prisma` 新增 `PositionSkill`（`hr_position_skill`，`@@unique([positionId, skillId])`）与 `SkillLevel.descEn`；迁移 `20261123010723_skill_position_matrix` 已应用；新增 `modules/skill/`（dto/repository/service）与 `skill.controller.ts`（`/skills` 7 路由 + `/skill-matrix` 3 路由），全部挂 `@RequirePermissions`（`employee:skill:read` / `employee:skill:update`）与 `@Audit`；`pnpm --filter @em/api build` 通过 |
| 2026-11-23 08:45 | seed 幂等性修复 | 复跑 seed 时部门 upsert 用本次随机 id 当 `parentId` 触发 P2003 → 改为先 upsert 取真实 id 再算 `path`/`parentId`；同时补 5 个岗位（P001–P005）、10 条岗位技能要求与 25 条 1–5 级评定标准（中/越） |
| 2026-11-23 08:48 | M1-05 冒烟 | 新增 `scripts/smoke-skill-m1-05.ps1`：技能 CRUD、重复编码 409、等级不足 5 条 400、岗位矩阵保存/回读/清空/还原、未知技能 400、被引用删除 409、worker 写 403、mgr 可维护、审计留痕 —— **24 PASS / 0 FAIL** |
| 2026-11-23 08:52 | M1-05 前端 | 新增 `api/skill.ts`、`views/skill/SkillList.vue`（技能库/岗位要求矩阵双页签）、`SkillFormDialog.vue`、`SkillLevelDialog.vue`、`SkillMatrixPanel.vue` 与 `locales/skill.ts` 三语词条，`view-registry` 登记 `/skills`；`pnpm --filter @em/web build` 通过 |
| 2026-11-23 09:10 | M1-06 后端与权限 | 新增 `modules/employee-skill/`（dto/repository/service）与 `employee-skill.controller.ts`：技能清单/评定 upsert/删除、证书 CRUD、`/certificates/expiring`（`days` + `deptId`，汇总过期/30/60/90 天）；权限码 `employee:certificate:read|update` 入 shared 并与 `core/permissions.ts` 对齐；数据范围复用 `DataScopeService.canAccessEmployee`；`pnpm build:shared` + `@em/api` 编译通过 |
| 2026-11-23 09:15 | M1-06 seed | 车间主管角色补 `employee:certificate:*`（19 权限）；员工补 `positionCode` 便于按岗位算要求等级；新增 8 条技能评定与 5 张证书（过期/20 天/55 天/75 天/长期有效），按 `employeeNo`+`skill.code` 幂等 upsert |
| 2026-11-23 09:20 | M1-06 冒烟 | 新增 `scripts/smoke-employee-skill-m1-06.ps1`：岗位要求缺口、等级标准回显、upsert 不重复、等级越界 400、未知技能/记录 404、证书状态判定（EXPIRING/EXPIRED）、到期日早于发证日 400、到期提醒窗口与部门筛选、员工仅见本人、越权 403、审计留痕 —— **33 PASS / 0 FAIL** |
| 2026-11-23 09:25 | M1-06 前端 | 新增 `api/employeeSkill.ts`、`views/employee/EmployeeSkillDrawer.vue`（技能评定/证书双页签，录入/编辑/删除走权限码）、`views/certificate/CertificateExpiry.vue`（汇总卡片 + 窗口切换 + 状态标签）、`locales/employeeSkill.ts` 三语，`view-registry` 登记 `/certificates`，员工列表操作列加「技能证书」入口；`vue-tsc` 零错误、`vite build` 通过 |
| 2026-11-23 08:37 | M1-06 界面验收（第 1 部分） | admin 登录后实测 `/certificates`：汇总卡片 已过期 1 / 30 天内 1 / 60 天内 2 / 90 天内 3 与 seed 五张证书（过期、20/55/75 天、长期）完全吻合；表格 2 行（NV0002 叉车证 到期 2026-11-15 显示「已过期 8 天」、NV0001 电工证 到期 2026-12-13 显示「20 天后到期」），状态标签「已过期/即将到期」配色正确 —— **通过** |
| 2026-11-23 08:45 | M1-06 界面验收（第 2 部分） | 员工档案列表「技能证书」抽屉：NV0001 技能页签显示 SK001 平车操作 L3（岗位未要求、等级标准「中级」文案、评定人 裴氏兰）、SK004 面料识别 L1 对应岗位要求 L2 并标出「技能缺口」；证书页签显示 CERT-E-0001 剩余 20 天状态即将到期；NV0007 证书页签长期有效证书显示「长期有效」且到期日期留空；空态「尚未录入任何技能评定」正常 —— **通过** |
| 2026-11-23 08:40 | M1-04 开工登记 | 按领导指示**暂停 M1-07**，先做员工 360 视图。开工前核查数据源：技能评定/证书已就绪（M1-06），`schema.prisma` 中**无考核、谈话、考试相关表**（M2/M3 未开始）。故 M1-04 分两段：A 段（本次）档案概览 + 技能/证书真实聚合，考核/谈话/考试以占位卡片呈现、聚合接口固定 `available:false`+空数组先定契约；B 段登记为新增任务 M1-09（编号接 M1-08 之后，不复用） |
| 2026-11-23 08:50 | M1-06 界面验收（校验） | 证书录入表单：发证 2026-12-01 / 到期 2026-11-01 提交被后端拦截为「参数校验失败」，未落库；技能录入表单未选技能点保存，前端必填校验当场红字提示「技能」，未发请求 —— 校验链路 **通过**；发现体验缺口：证书日期先后关系仅由后端兜底，前端无本地预校验，登记为 M1-08。另：Element Plus 下拉弹层在 AI 浏览器无障碍树里不可点，提醒窗口 365 天切换未能在界面点到，该路径由冒烟脚本接口用例覆盖 |
| 2026-11-23 08:41 | M1-04 后端 | 新增 shared 契约 `Employee360View` / `Employee360Section<T>` / `EmployeeAppraisalItem` / `EmployeeTalkItem` / `EmployeeExamItem`；新增 `modules/employee-360`（纯编排，复用 `EmployeeService.detail` 与 `EmployeeSkillService`，不新增表）与 `adapters/http/employee-360.controller.ts`，`GET /employees/:id/360` 挂 `employee:profile:read`，技能/证书块按 `employee:skill:read` / `employee:certificate:read` 降级 `FORBIDDEN`；`nest build` 通过 |
| 2026-11-23 08:44 | M1-04 冒烟 | `scripts/smoke-employee-360-m1-04.ps1` **30 PASS / 0 FAIL**：NV0001/NV0004/NV0008 技能与证书条数同既有接口一致、缺口统计一致、到期汇总口径一致、三块 MODULE_PENDING + 空数组；404 / 400 / 本人读他人 403；班组长（无技能证书功能权限）技能与证书块降级 FORBIDDEN 而档案块仍 200；调用前后证书提醒汇总不变（只读） |
| 2026-11-23 08:46 | M1-04 前端 + 验收 | 新增 `api/employee360.ts`、`views/employee/Employee360Drawer.vue`（档案概览 + 6 指标 + 技能/证书双表 + 三块占位 + 刷新）、`locales/employee360.ts` 三语，员工列表操作列加「360 视图」并把列宽 250→320；`vue-tsc` 零错误；admin 浏览器实测 NV0001：部门显示「裁剪部 / 裁剪A班」、技能 2 条（SK001 L3、SK004 L1 标「缺口」）、证书 1 张（20 天后到期）、三块占位文案正确 —— **通过**。顺带发现数据问题：seed 的 `currentTask`（应为「面料裁剪」）在库里存成 `????`，与前端无关，待单独排查 |
| 2026-11-23 08:47 | M1-07 开工登记 | 恢复暂停的 M1-07：先把验收标准、接口口径与产出路径写进台账（台账规则 1「开发动作前先登记任务」），再开发 `GET /skill-board` 聚合接口与 `/skills` 第三页签热力图；设计定为**不新增表**（现有 `Employee.workshopId` + `hr_employee_skill` 直接聚合）；M1-08 证书日期预校验随本轮一并处理 |
| 2026-11-23 08:56 | M1-07 后端 | 新增 `modules/skill-board/`（dto/repository/service/module）与 `adapters/http/skill-board.controller.ts`，`GET /skill-board` 挂 `employee:skill:read`；聚合口径：分母 = 数据范围内在职（试用+在职、未删除）员工，按主档 `workshopId` 归车间，cells 为 1–5 级人数分布 + 持有人数 + 平均等级，缺口复用 `hr_position_skill.requiredLevel`；`packages/shared/src/types.ts` 增 `SkillBoardView` 等 6 个契约类型；`build:shared` + `nest build` 通过 |
| 2026-11-23 08:59 | M1-07 前端 | 新增 `api/skillBoard.ts`、`views/skill/SkillBoardPanel.vue`（筛选栏 + 5 张指标卡 + 双色阶热力矩阵 + 列合计/合计行 + 图例 + 统计日期 + 空态），`SkillList.vue` 加第三页签「能力热力图」，`locales/skill.ts` 三语词条（`board.*` 23 键）；`vue-tsc` 零错误 |
| 2026-11-23 09:00 | M1-07 冒烟 | 新增 `scripts/smoke-skill-board-m1-07.ps1`（纯只读、不写数据）：汇总=各行之和、覆盖率、单元格 5 级分布与均级一致性、列合计=各行相加、关键字/分类/车间筛选、无匹配空态、非 UUID 400、超长关键字 400、未登录 401、mgr01 范围收窄、worker01 仅本人 —— **28 PASS / 0 FAIL** |
| 2026-11-23 09:01 | M1-07 + M1-08 浏览器实测 | admin 实测 `/skills` →「能力热力图」：3 行车间（一车间 6 人 / 已评定 5 / 覆盖 83.3% / 缺口 2，另二车间、「未归属车间」各行）+ 5 列技能 + 合计行，与接口口径一致；切「平均等级」口径数值与色阶同步（如 SK001 一车间 3.0）；`/skills` 三页签保留原技能库与岗位矩阵。M1-08：证书录入表单发证 2026-12-01 / 到期 2026-01-01 提交即红字「到期日期不能早于发证日期」，未发请求、未落库（表格仍只有原 CERT-E-0001）—— **通过**

> 注：19:25 及之前的条目为上一轮会话写入，其后条目按本机当前时间记录（本机时钟在两次会话之间有回退，按发生先后排列）。

---

## 变更记录

| 版本 | 日期 | 变更 | 原因 |
|---|---|---|---|
| v1.0 | 2026-11-21 | 建立任务台账，拆解 M0–M6 | 按 rule.md v1.0 架构落地 |
| v1.1 | 2026-11-21 | M0-23 完成（角色多选改原生 checkbox + aria-label，新增 `RoleCheckboxGroup`）；M0 里程碑 100% | 补齐 M0-20 自验发现的可访问性缺陷，M0 全部任务收口 |
| v1.2 | 2026-11-23 | 建立 git 仓库并完成 M0 基线提交；M1-01 员工子表（教育经历/合同/厂内调动/紧急联系人）后端 CRUD + 前端抽屉落地，冒烟 19 PASS；M1 进度 0% → 43% | 进入 M1，先把 M0 基线入库，再补齐员工档案子表 |
| v1.3 | 2026-11-23 | M1-05 技能库与岗位要求矩阵落地（迁移 + 10 个路由 + `/skills` 页 + 三语词条），冒烟 24 PASS；seed 补岗位/矩阵/等级标准并修复幂等性；M1 进度 43% → 57% | 技能是 M1-06 录入与 M1-07 看板的前置，先把技能目录与岗位要求定下来 |
| v1.5 | 2026-11-23 | M1-06 完成 admin 浏览器界面验收（证书到期提醒页、技能证书抽屉、录入与校验链路全部通过），新增优化任务 M1-08（证书日期前端预校验） | 冒烟只覆盖接口，界面需真人视角确认数据与标签是否正确，验收结论须回到台账 |
| v1.4 | 2026-11-23 | M1-06 员工技能录入、证书及有效期提醒落地（技能评定与证书接口 + 到期提醒 + 前端抽屉与提醒页 + 三语词条），冒烟 33 PASS；M1 进度 57% → 71% | 技能库已就绪，需要把员工实际技能与证书管起来，并把到期风险提前暴露 |
| v1.6 | 2026-11-23 | M1-07 技能矩阵看板落地（`GET /skill-board` 聚合接口 + `/skills` 第三页签能力热力图 + 三语词条），冒烟 28 PASS；M1-08 证书表单日期预校验同步完成；M1 进度 71% → 90% | 技能评定数据已积累，需要按车间维度看清「哪项技能缺人、缺到什么程度」，同时补上证书日期的前端兜底校验 |

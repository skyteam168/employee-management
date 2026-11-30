import { z } from 'zod';
import { ERRORS } from '@em/shared';
import { BizException } from '../../common/exceptions/biz.exception';
import type { CandidateQueryDto, ElectionListQueryDto } from '../../modules/election/dto/election.dto';
import { ElectionService } from '../../modules/election/election.service';
import type { EmployeeSkillService } from '../../modules/employee-skill/employee-skill.service';
import type { ElectionVoteService } from '../../modules/election/election-vote.service';
import type { McpToolHandler } from '../mcp.types';
import type { McpRequestAuthService } from '../mcp-request-auth.service';
import type { McpScopeSummaryService } from '../mcp-scope-summary.service';
import {
  SCHEMA,
  compactResult,
  defineTool,
  emptyResultContext,
  zFields,
  zKeyword,
  zPage,
  zPageSize,
  zUuid,
  zView,
} from './tool.helper';

/** 资格筛选（与 election.dto.ts 的 ELECTION_ELIGIBLE_FILTERS 一致） */
const ELIGIBLE_FILTERS = ['all', 'true', 'false'] as const;

/** 批次状态（与 election.dto.ts 的 ELECTION_STATUSES 一致） */
const ELECTION_STATUS = ['DRAFT', 'SCREENING', 'OPEN', 'CLOSED', 'PUBLISHED'] as const;

/** 业务编号格式（EL-2026-0001），给 Agent 的错误提示用 */
const CODE_HINT = '业务编号形如 EL-2026-0001';

const asRows = (rows: unknown) => rows as unknown as Record<string, unknown>[];

/**
 * election 组只读工具（M5-02 / M6-20）：
 * - `election.list`：批次列表，解决「没有按业务编号 / 状态的发现入口」（P0-1）；
 * - `election.candidates`：资格筛查快照，支持 electionCode 入参，回带批次头与评分口径；
 * - `election.result`：已结算批次的最终分 / 排名 / 当选 / 五维得分 + 评分口径（P0-2、P0-3）。
 * 三个工具的行数据统一走 `compactResult` 裁剪（P0-4），超预算时回 `truncated / omittedRows / hint`。
 */
export function createElectionMcpTools(
  deps: {
    elections: ElectionService;
    votes: ElectionVoteService;
    employeeSkills: EmployeeSkillService;
    scopeSummary: McpScopeSummaryService;
  },
  requestAuth: McpRequestAuthService,
): McpToolHandler[] {
  const list = defineTool(
    {
      name: 'election.list',
      inputSchema: {
        type: 'object',
        properties: {
          keyword: SCHEMA.text(`批次编号（${CODE_HINT}）或名称关键字`, 60),
          status: {
            type: 'string',
            enum: [...ELECTION_STATUS],
            description:
              '批次状态：DRAFT 草稿 / SCREENING 资格审查中 / OPEN 投票中 / CLOSED 已结算 / PUBLISHED 已公示',
          },
          year: { type: 'integer', minimum: 2000, maximum: 2100, description: '评选年度' },
          page: SCHEMA.page,
          pageSize: { ...SCHEMA.pageSize, maximum: 100, description: '每页条数（默认 20，上限 100）' },
          fields: SCHEMA.fields,
          view: SCHEMA.view,
        },
        additionalProperties: false,
      },
      schema: z.object({
        keyword: zKeyword(60),
        status: z.enum(ELECTION_STATUS).optional(),
        year: z.coerce.number().int().min(2000).max(2100).optional(),
        page: zPage,
        pageSize: zPageSize(100),
        fields: zFields,
        view: zView,
      }),
      async call(args, ctx, auth) {
        const query: ElectionListQueryDto = {
          keyword: args.keyword,
          status: args.status,
          year: args.year,
          page: args.page,
          pageSize: args.pageSize,
        };
        const { rows, ...rest } = await deps.elections.list(query);
        let payload = compactResult(
          {
            ...rest,
            hint: '候选池用 election.candidates、最终分与维度分用 election.result；两者都支持传 electionCode（EL-YYYY-NNNN）或 electionId',
          },
          asRows(rows),
          {
            fields: args.fields,
            view: args.view,
            summaryFields: [
              'id',
              'code',
              'nameZh',
              'status',
              'periodStart',
              'periodEnd',
              'candidateCount',
              'eligibleCount',
            ],
          },
        );
        // M6-22（⑪）：0 命中时补数据范围
        if (Number(rest.total ?? 0) === 0) {
          payload = emptyResultContext(payload, await deps.scopeSummary.summarize(auth.scope), ctx.locale, {
            subject: '评选批次',
            codeExample: 'EL-2026-0001',
          });
        }
        return { payload, resultCount: rows.length };
      },
    },
    requestAuth,
  );

  const candidates = defineTool(
    {
      name: 'election.candidates',
      inputSchema: {
        type: 'object',
        properties: {
          electionId: SCHEMA.uuid('评选批次 id（与 electionCode 二选一；都不传取最新一届）'),
          electionCode: SCHEMA.text(`评选批次业务编号，${CODE_HINT}（与 electionId 二选一，优先生效）`, 32),
          keyword: SCHEMA.text('关键字：工号 / 姓名', 60),
          eligible: {
            type: 'string',
            enum: [...ELIGIBLE_FILTERS],
            default: 'all',
            description: '资格筛选：all 全部 / true 通过 / false 淘汰',
          },
          reason: SCHEMA.text('按淘汰原因筛选，如 SENIORITY_NOT_ENOUGH', 40),
          page: SCHEMA.page,
          pageSize: { ...SCHEMA.pageSize, maximum: 200, description: '每页条数（默认 20，上限 200）' },
          fields: SCHEMA.fields,
          view: SCHEMA.view,
        },
        additionalProperties: false,
      },
      schema: z.object({
        electionId: zUuid.optional(),
        electionCode: zKeyword(32),
        keyword: zKeyword(60),
        eligible: z.enum(ELIGIBLE_FILTERS).optional(),
        reason: zKeyword(40),
        page: zPage,
        pageSize: zPageSize(200),
        fields: zFields,
        view: zView,
      }),
      async call(args, _ctx, auth) {
        const electionId = await resolveElectionId(deps.elections, args.electionCode, args.electionId);
        const query: CandidateQueryDto = {
          keyword: args.keyword,
          eligible: args.eligible,
          reason: args.reason,
          page: args.page,
          pageSize: args.pageSize,
        };
        const [page, detail, overview] = await Promise.all([
          deps.elections.candidates(electionId, query, auth),
          deps.elections.detail(electionId).catch(() => null),
          deps.votes.overview(electionId).catch(() => null),
        ]);
        // 回带批次头与评分口径：Agent 下次可直接带 electionCode，也能解释「分数怎么算出来的」
        const election = detail
          ? {
              id: detail.id,
              code: detail.code,
              nameZh: detail.nameZh,
              nameVi: detail.nameVi,
              status: detail.status,
              candidateCount: detail.candidateCount,
              eligibleCount: detail.eligibleCount,
              screenedAt: detail.screenedAt,
            }
          : { id: electionId };
        // M6-21 P1-⑤⑦：技能多值化（skills[] 取代单一 skillLevel 歧义）+ 考核期数按实际计入期数注明
        const rows = await Promise.all(
          page.rows.map(async (row) => {
            const items = await deps.employeeSkills.listSkills(row.employeeId, auth).catch(() => []);
            const skills = items.map((item) => {
              const requiredLevel = item.requiredLevel ?? null;
              return {
                code: item.skillCode,
                nameZh: item.skillNameZh,
                level: item.level,
                requiredLevel,
                met: requiredLevel === null ? null : item.level >= requiredLevel,
              };
            });
            const withRequirement = skills.filter(
              (item): item is typeof item & { requiredLevel: number } => item.requiredLevel !== null,
            );
            const weakestSkill =
              withRequirement.length === 0
                ? null
                : withRequirement.reduce((weak, item) =>
                    item.level - item.requiredLevel < weak.level - weak.requiredLevel ? item : weak,
                  );
            return {
              ...row,
              skills,
              weakestSkill,
              appraisalPeriodCount: row.appraisalGrades.length,
              appraisalPeriodLabel: `按 ${row.appraisalGrades.length} 期（快照内实际计入的考核期数）`,
            };
          }),
        );
        const payload = compactResult(
          {
            electionId,
            election,
            scoringConfig: overview?.config ?? null,
            total: page.total,
            page: page.page,
            pageSize: page.pageSize,
            hint:
              '本工具返回资格筛查快照（四类指标与淘汰原因）；最终分 / 排名 / 当选 / 五维得分请用 election.result。技能为多值 skills[]，skillLevel 仅作向后兼容',
          },
          asRows(rows),
          {
            fields: args.fields,
            view: args.view,
            // summary：人 / 组织 / 资格结论 / 关键指标，构成「谁进了池、谁被淘汰、差在哪」
            summaryFields: [
              'employeeNo',
              'displayName',
              'deptNameZh',
              'teamNameZh',
              'eligible',
              'failReasons',
              'skills',
              'weakestSkill',
              'skillLevel',
              'requiredSkillLevel',
              'examScoreRate',
              'appraisalScoreRate',
              'appraisalPeriodLabel',
              'seniorityMonths',
            ],
          },
        );
        // M6-22（⑪）：0 命中时补数据范围，区分「真没人」与「超出范围」
        const withScope =
          page.total === 0
            ? emptyResultContext(payload, await deps.scopeSummary.summarize(auth.scope), _ctx.locale, {
                subject: '候选人',
                codeExample: 'NV0001',
              })
            : payload;
        return { payload: withScope, resultCount: page.rows.length };
      },
    },
    requestAuth,
  );

  const result = defineTool(
    {
      name: 'election.result',
      inputSchema: {
        type: 'object',
        properties: {
          electionId: SCHEMA.uuid('评选批次 id（与 electionCode 二选一；都不传取最新一届）'),
          electionCode: SCHEMA.text(`评选批次业务编号，${CODE_HINT}（与 electionId 二选一，优先生效）`, 32),
          fields: SCHEMA.fields,
          view: SCHEMA.view,
        },
        additionalProperties: false,
      },
      schema: z.object({
        electionId: zUuid.optional(),
        electionCode: zKeyword(32),
        fields: zFields,
        view: zView,
      }),
      async call(args, _ctx, auth) {
        const electionId = await resolveElectionId(deps.elections, args.electionCode, args.electionId);
        const { rows, objections, ...rest } = await deps.votes.result(electionId, auth);
        const payload = compactResult(
          {
            ...rest,
            // 异议明细多为长文本，只回条数，需要时由员工侧页面查看
            objectionCount: objections.length,
            hint:
              'dimensionScores 为五维 0–100 分（appraisal 考核 / exam 考试 / skill 技能 / seniority 工龄 / vote 评议），config.weights 为各维权重；未结算的批次 rows 为空',
          },
          asRows(rows),
          {
            fields: args.fields,
            view: args.view,
            // summary：结论优先（最终分 / 排名 / 当选 / 五维得分）；投票明细进 detail
            summaryFields: [
              'employeeNo',
              'name',
              'deptName',
              'teamName',
              'dimensionScores',
              'objectiveScore',
              'voteApproveRate',
              'finalScore',
              'rank',
              'elected',
              'termLimitSkipped',
            ],
          },
        );
        return { payload, resultCount: rows.length };
      },
    },
    requestAuth,
  );

  return [list, candidates, result];
}

/** 解析批次：electionCode 优先，其次 electionId，都不传取最新一届 */
async function resolveElectionId(
  elections: ElectionService,
  code?: string,
  id?: string,
): Promise<string> {
  if (code) return elections.resolveId(code);
  if (id) return elections.resolveId(id);
  const latest = await elections.list({ page: 1, pageSize: 1 });
  const first = latest.rows[0];
  if (!first) throw new BizException(ERRORS.SYS_NOT_FOUND, 'no election found');
  return first.id;
}
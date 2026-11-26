import { z } from 'zod';
import { ERRORS } from '@em/shared';
import { BizException } from '../../common/exceptions/biz.exception';
import type { CandidateQueryDto, ElectionListQueryDto } from '../../modules/election/dto/election.dto';
import { ElectionService } from '../../modules/election/election.service';
import type { McpToolHandler } from '../mcp.types';
import type { McpRequestAuthService } from '../mcp-request-auth.service';
import { SCHEMA, defineTool, zKeyword, zPage, zPageSize, zUuid } from './tool.helper';

/** 资格筛选（与 election.dto.ts 的 ELECTION_ELIGIBLE_FILTERS 一致） */
const ELIGIBLE_FILTERS = ['all', 'true', 'false'] as const;

/**
 * election 组只读工具（M5-02）：election.candidates。
 * 不传 electionId 时取「最新一届」（列表排序 year/baseDate/createdAt 倒序），
 * 便于 Agent 不提 id 也能看当前评选；候选池只含快照，不含投票明细。
 */
export function createElectionMcpTools(
  deps: { elections: ElectionService },
  requestAuth: McpRequestAuthService,
): McpToolHandler[] {
  const candidates = defineTool(
    {
      name: 'election.candidates',
      inputSchema: {
        type: 'object',
        properties: {
          electionId: SCHEMA.uuid('评选批次 id（不传取最新一届）'),
          keyword: SCHEMA.text('关键字：工号 / 姓名', 60),
          eligible: {
            type: 'string',
            enum: [...ELIGIBLE_FILTERS],
            default: 'all',
            description: '资格筛选：all 全部 / true 通过 / false 淘汰',
          },
          reason: SCHEMA.text('按淘汰原因筛选，如 SENIORITY_NOT_ENOUGH', 40),
          page: SCHEMA.page,
          pageSize: SCHEMA.pageSize,
        },
        additionalProperties: false,
      },
      schema: z.object({
        electionId: zUuid.optional(),
        keyword: zKeyword(60),
        eligible: z.enum(ELIGIBLE_FILTERS).optional(),
        reason: zKeyword(40),
        page: zPage,
        pageSize: zPageSize(200),
      }),
      async call(args, _ctx, auth) {
        let electionId = args.electionId;
        if (!electionId) {
          const latestQuery: ElectionListQueryDto = { page: 1, pageSize: 1 };
          const latest = await deps.elections.list(latestQuery);
          const first = latest.rows[0];
          if (!first) throw new BizException(ERRORS.SYS_NOT_FOUND, 'no election found');
          electionId = first.id;
        }
        const query: CandidateQueryDto = {
          keyword: args.keyword,
          eligible: args.eligible,
          reason: args.reason,
          page: args.page,
          pageSize: args.pageSize,
        };
        const result = await deps.elections.candidates(electionId, query, auth);
        // 回带实际使用的批次，Agent 才能在下一次调用里直接带上 electionId
        return { payload: { electionId, ...result }, resultCount: result.rows.length };
      },
    },
    requestAuth,
  );

  return [candidates];
}
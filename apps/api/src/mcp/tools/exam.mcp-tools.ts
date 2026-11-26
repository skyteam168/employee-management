import { z } from 'zod';
import type { ExamResultQueryDto } from '../../modules/exam-result/dto/exam-result.dto';
import { ExamResultService } from '../../modules/exam-result/exam-result.service';
import type { McpToolHandler } from '../mcp.types';
import type { McpRequestAuthService } from '../mcp-request-auth.service';
import { SCHEMA, defineTool, zDate, zUuid } from './tool.helper';

/** 趋势粒度（与 exam-result.dto.ts 的 RESULT_GRANULARITIES 一致） */
const GRANULARITY = ['day', 'week'] as const;

/**
 * exam 组只读工具（M5-02）：exam.result_summary。
 * 口径完全复用 ExamResultService：按 exam_attempt.publishedAt 截取区间，默认近 90 天，
 * 数据范围由 Service 内的 DeptService 子树 + DataScope 强制。
 */
export function createExamMcpTools(
  deps: { results: ExamResultService },
  requestAuth: McpRequestAuthService,
): McpToolHandler[] {
  const resultSummary = defineTool(
    {
      name: 'exam.result_summary',
      inputSchema: {
        type: 'object',
        properties: {
          from: SCHEMA.date('成绩发布时间起（不传默认近 90 天）'),
          to: SCHEMA.date('成绩发布时间止（含当日）'),
          taskId: SCHEMA.uuid('限定某场考试任务'),
          deptId: SCHEMA.uuid('部门 / 车间 id（子树语义，受数据范围约束）'),
          positionId: SCHEMA.uuid('岗位 id'),
          granularity: {
            type: 'string',
            enum: [...GRANULARITY],
            description: '趋势粒度：day / week（不传按区间长度自动判定）',
          },
        },
        additionalProperties: false,
      },
      schema: z
        .object({
          from: zDate.optional(),
          to: zDate.optional(),
          taskId: zUuid.optional(),
          deptId: zUuid.optional(),
          positionId: zUuid.optional(),
          granularity: z.enum(GRANULARITY).optional(),
        })
        .refine((value) => !value.from || !value.to || value.from <= value.to, {
          message: 'from 不能晚于 to',
        }),
      async call(args, _ctx, auth) {
        const query: ExamResultQueryDto = {
          from: args.from,
          to: args.to,
          taskId: args.taskId,
          deptId: args.deptId,
          positionId: args.positionId,
          granularity: args.granularity,
        };
        const summary = await deps.results.summary(query, auth);
        return { payload: summary, resultCount: summary.byTask.length };
      },
    },
    requestAuth,
  );

  return [resultSummary];
}
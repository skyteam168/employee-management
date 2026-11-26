import { z } from 'zod';
import type { AppraisalRecordQueryDto } from '../../modules/appraisal/dto/appraisal-record.dto';
import { AppraisalRecordService } from '../../modules/appraisal/appraisal-record.service';
import type { McpToolHandler } from '../mcp.types';
import type { McpRequestAuthService } from '../mcp-request-auth.service';
import { SCHEMA, defineTool, zDate, zKeyword, zPage, zPageSize, zUuid } from './tool.helper';

/** 考核记录状态（与 appraisal-record.dto.ts 的 RECORD_STATUS 一致） */
const RECORD_STATUS = ['DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'APPEALING'] as const;

/**
 * appraisal 组只读工具（M5-02）：appraisal.list。
 * 只返回列表项（不含逐指标明细），与员工侧 GET /appraisal-records 完全同源。
 */
export function createAppraisalMcpTools(
  deps: { records: AppraisalRecordService },
  requestAuth: McpRequestAuthService,
): McpToolHandler[] {
  const list = defineTool(
    {
      name: 'appraisal.list',
      inputSchema: {
        type: 'object',
        properties: {
          keyword: SCHEMA.text('记录编号 / 员工工号姓名 / 模板名称 模糊检索', 120),
          status: {
            type: 'string',
            enum: [...RECORD_STATUS],
            description: '记录状态：DRAFT 草稿 / SUBMITTED 待复核 / APPROVED 已通过 / REJECTED 已驳回 / APPEALING 申诉中',
          },
          employeeId: SCHEMA.uuid('被考核员工 id'),
          deptId: SCHEMA.uuid('部门 id（只能作为数据范围内的进一步筛选）'),
          templateId: SCHEMA.uuid('考核模板 id'),
          from: SCHEMA.date('考核期间起（含）'),
          to: SCHEMA.date('考核期间止（含）'),
          page: SCHEMA.page,
          pageSize: { ...SCHEMA.pageSize, maximum: 100, description: '每页条数（默认 20，上限 100）' },
        },
        additionalProperties: false,
      },
      schema: z
        .object({
          keyword: zKeyword(120),
          status: z.enum(RECORD_STATUS).optional(),
          employeeId: zUuid.optional(),
          deptId: zUuid.optional(),
          templateId: zUuid.optional(),
          from: zDate.optional(),
          to: zDate.optional(),
          page: zPage,
          pageSize: zPageSize(100),
        })
        .refine((value) => !value.from || !value.to || value.from <= value.to, {
          message: 'from 不能晚于 to',
        }),
      async call(args, _ctx, auth) {
        const query: AppraisalRecordQueryDto = {
          keyword: args.keyword,
          status: args.status,
          employeeId: args.employeeId,
          deptId: args.deptId,
          templateId: args.templateId,
          from: args.from,
          to: args.to,
          page: args.page,
          pageSize: args.pageSize,
        };
        const result = await deps.records.list(auth, query);
        return { payload: result, resultCount: result.items.length };
      },
    },
    requestAuth,
  );

  return [list];
}
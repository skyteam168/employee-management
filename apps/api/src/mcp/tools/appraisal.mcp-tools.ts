import { z } from 'zod';
import type { CreateAppraisalRecordDto, AppraisalRecordQueryDto } from '../../modules/appraisal/dto/appraisal-record.dto';
import { APPRAISAL_GROUP_BY } from '../../modules/appraisal/appraisal-distribution.util';
import { AppraisalRecordService } from '../../modules/appraisal/appraisal-record.service';
import type { AppraisalTemplateService } from '../../modules/appraisal/appraisal-template.service';
import type { EmployeeService } from '../../modules/employee/employee.service';
import type { McpToolHandler } from '../mcp.types';
import type { McpRequestAuthService } from '../mcp-request-auth.service';
import { SCHEMA, compactResult, defineTool, emptyResultContext, zDate, zFields, zKeyword, zPage, zPageSize, zUuid, zView } from './tool.helper';
import type { McpScopeSummaryService } from '../mcp-scope-summary.service';

/** 考核记录状态（与 appraisal-record.dto.ts 的 RECORD_STATUS 一致） */
const RECORD_STATUS = ['DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'APPEALING'] as const;

/**
 * appraisal 组只读工具（M5-02）：appraisal.list。
 * 只返回列表项（不含逐指标明细），与员工侧 GET /appraisal-records 完全同源。
 */
export function createAppraisalMcpTools(
  deps: {
    records: AppraisalRecordService;
    employees: EmployeeService;
    templates: AppraisalTemplateService;
    scopeSummary: McpScopeSummaryService;
  },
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
          fields: SCHEMA.fields,
          view: SCHEMA.view,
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
          fields: zFields,
          view: zView,
        })
        .refine((value) => !value.from || !value.to || value.from <= value.to, {
          message: 'from 不能晚于 to',
        }),
      async call(args, ctx, auth) {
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
        // M6-20 P0-4：15 条 = 14.2KB 会被平台截断，统一按字节预算裁剪
        const { items, ...rest } = result;
        let payload = compactResult(rest as unknown as Record<string, unknown>, items as unknown as Record<string, unknown>[], {
          rowsKey: 'items',
          fields: args.fields,
          view: args.view,
          // summary：记录号 / 人 / 期间 / 得分 / 等级 / 状态，足够回答「谁几分几级」
          summaryFields: [
            'code',
            'employeeNo',
            'employeeName',
            'deptNameZh',
            'templateNameZh',
            'periodStart',
            'periodEnd',
            'totalScore',
            'maxScore',
            'gradeLevel',
            'status',
          ],
        });
        // M6-22（⑪）：0 命中时补数据范围
        if (result.total === 0) {
          payload = emptyResultContext(payload, await deps.scopeSummary.summarize(auth.scope), ctx.locale, {
            subject: '考核记录',
            codeExample: 'AR202611-0001',
          });
        }
        return { payload, resultCount: items.length };
      },
    },
    requestAuth,
  );

  const createDraft = defineTool(
    {
      name: 'appraisal.create_draft',
      requiredPermissions: ['appraisal:record:create'],
      inputSchema: {
        type: 'object',
        properties: {
          employeeId: SCHEMA.uuid('被考核人员工 id'),
          templateId: SCHEMA.uuid('考核模板 id（必须为启用状态）'),
          periodStart: SCHEMA.date('考核期间起（含）'),
          periodEnd: SCHEMA.date('考核期间止（含）'),
          scores: {
            type: 'array',
            minItems: 1,
            maxItems: 50,
            description: '各指标得分，必须覆盖模板全部指标',
            items: {
              type: 'object',
              properties: {
                indicatorId: SCHEMA.uuid('模板指标 id'),
                score: { type: 'number', minimum: 0, maximum: 1000, description: '指标得分' },
                remark: SCHEMA.text('指标备注（可选）', 255),
              },
              required: ['indicatorId', 'score'],
              additionalProperties: false,
            },
          },
          remark: SCHEMA.text('备注（可选）', 1000),
          confirm_token: {
            type: 'string',
            maxLength: 100,
            description: '两步确认令牌：首调不填，收到 9103 后带确认令牌 + 同样的入参再次调用',
          },
        },
        required: ['employeeId', 'templateId', 'periodStart', 'periodEnd', 'scores'],
        additionalProperties: false,
      },
      schema: z
        .object({
          employeeId: zUuid,
          templateId: zUuid,
          periodStart: zDate,
          periodEnd: zDate,
          scores: z
            .array(
              z.object({
                indicatorId: zUuid,
                score: z.coerce.number().min(0).max(1000),
                remark: z.string().trim().max(255).optional(),
              }),
            )
            .min(1)
            .max(50),
          remark: z.string().trim().max(1000).optional(),
          confirm_token: z.string().trim().max(100).optional(),
        })
        .refine((value) => value.periodStart <= value.periodEnd, {
          message: 'periodStart 不能晚于 periodEnd',
          path: ['periodEnd'],
        }),
      async describe(args, auth) {
        const [employee, template] = await Promise.all([
          deps.employees.detail(args.employeeId, auth),
          deps.templates.detail(args.templateId),
        ]);
        const total = args.scores.reduce((sum, item) => sum + Number(item.score), 0);
        const maxScore = template.maxScore;
        return {
          title: `新建考核记录草稿 · ${employee.displayName}（${employee.employeeNo}）`,
          items: [
            {
              label: '被考核人',
              value: `${employee.displayName}（${employee.employeeNo}${employee.deptName ? ' / ' + employee.deptName : ''}）`,
            },
            { label: '考核模板', value: `${template.nameZh}（${template.code}）` },
            { label: '考核期间', value: `${args.periodStart} ~ ${args.periodEnd}` },
            {
              label: '得分',
              value: `${args.scores.length} 项指标，合计 ${Math.round(total * 100) / 100} 分${maxScore ? `（模板满分 ${maxScore}）` : ''}`,
            },
            {
              label: '备注',
              value: args.remark ? `共 ${args.remark.length} 字（摘要不展示内容）` : '无',
            },
            { label: '保存状态', value: '草稿（不提交复核）' },
          ],
          warning: '确认后立即写入一条草稿；Agent 不会、也不能代你提交复核，提交仍需在管理端人工完成。',
        };
      },
      async call(args, _ctx, auth) {
        const dto: CreateAppraisalRecordDto = {
          employeeId: args.employeeId,
          templateId: args.templateId,
          periodStart: args.periodStart,
          periodEnd: args.periodEnd,
          scores: args.scores,
          remark: args.remark,
          // 口径④：Agent 只能建草稿，提交动作留给管理端人工
          submit: false,
        };
        const detail = await deps.records.create(auth, dto);
        return { payload: detail, resultCount: 1 };
      },
    },
    requestAuth,
  );

  const distribution = defineTool(
    {
      name: 'appraisal.distribution',
      requiredPermissions: ['appraisal:record:read'],
      inputSchema: {
        type: 'object',
        properties: {
          groupBy: {
            type: 'string',
            enum: ['dept', 'team', 'grade', 'month'],
            description:
              '分组维度：dept 部门（三级部门优先，未设取任职部门）/ team 班组 / grade 考核等级 / month 考核期起始月',
          },
          includeDistribution: {
            type: 'boolean',
            description: '是否返回 A/B/C/D 人数分布与分组明细（默认 true；只要总数时传 false 更省体量）',
          },
          deptId: SCHEMA.uuid('部门 / 车间 / 班组 id（子树语义，含下级组织）'),
          employeeId: SCHEMA.uuid('只看某个员工'),
          templateId: SCHEMA.uuid('限定考核模板'),
          from: SCHEMA.date('考核期间起（periodStart，含）'),
          to: SCHEMA.date('考核期间止（periodStart，含）'),
        },
        additionalProperties: false,
      },
      schema: z
        .object({
          groupBy: z.enum(APPRAISAL_GROUP_BY).optional(),
          includeDistribution: z.boolean().optional(),
          deptId: zUuid.optional(),
          employeeId: zUuid.optional(),
          templateId: zUuid.optional(),
          from: zDate.optional(),
          to: zDate.optional(),
        })
        .refine((value) => !value.from || !value.to || value.from <= value.to, {
          message: 'from 不能晚于 to',
        }),
      async call(args, _ctx, auth) {
        const query: AppraisalRecordQueryDto = {
          employeeId: args.employeeId,
          deptId: args.deptId,
          templateId: args.templateId,
          from: args.from,
          to: args.to,
          page: 1,
          pageSize: 20,
        };
        const result = await deps.records.distribution(auth, query, {
          groupBy: args.groupBy ?? 'dept',
        });
        const payload: Record<string, unknown> = { ...result };
        if (args.includeDistribution === false) {
          delete payload.groups;
          payload.hint = 'includeDistribution=false：未返回分组明细，需要时重传 true';
        }
        return { payload, resultCount: payload.groups ? result.groups.length : 0 };
      },
    },
    requestAuth,
  );

  return [list, createDraft, distribution];
}
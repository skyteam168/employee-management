import { EmployeeType, EmploymentStatus } from '@prisma/client';
import { z } from 'zod';
import { ERRORS } from '@em/shared';
import { BizException } from '../../common/exceptions/biz.exception';
import type { EmployeeQueryDto } from '../../modules/employee/dto/employee.dto';
import { EmployeeService } from '../../modules/employee/employee.service';
import { EmployeeSkillService } from '../../modules/employee-skill/employee-skill.service';
import { SkillBoardService } from '../../modules/skill-board/skill-board.service';
import type { SkillBoardQueryDto } from '../../modules/skill-board/dto/skill-board.dto';
import type { McpToolHandler } from '../mcp.types';
import { AGENT_SENSITIVE_FIELDS } from '../mcp-field-policy.service';
import type { McpRequestAuthService } from '../mcp-request-auth.service';
import { SCHEMA, compactResult, defineTool, emptyResultContext, zFields, zKeyword, zPage, zPageSize, zUuid, zView } from './tool.helper';
import type { McpScopeSummaryService } from '../mcp-scope-summary.service';

/**
 * employee 组只读工具（M5-02）：
 * employee.search / employee.get_profile / employee.skill_matrix。
 * 三者都直接调员工侧 Service，数据范围与脱敏由 Service 内部强制。
 */
export function createEmployeeMcpTools(
  deps: {
    employees: EmployeeService;
    skillBoard: SkillBoardService;
    skills: EmployeeSkillService;
    /** M6-22：0 命中时补数据范围 */
    scopeSummary: McpScopeSummaryService;
  },
  requestAuth: McpRequestAuthService,
): McpToolHandler[] {
  const search = defineTool(
    {
      name: 'employee.search',
      inputSchema: {
        type: 'object',
        properties: {
          keyword: SCHEMA.text('工号 / 中文名 / 越南名（含去声调匹配）', 120),
          deptId: SCHEMA.uuid('组织 id（只能作为数据范围内的进一步筛选，含子树）'),
          workshopId: SCHEMA.uuid('车间 id（只能作为数据范围内的进一步筛选）'),
          employmentStatus: {
            type: 'string',
            enum: Object.values(EmploymentStatus),
            description: '在职状态：PROBATION 试用 / ACTIVE 在职 / SUSPENDED 停职长假 / RESIGNED 离职',
          },
          employeeType: {
            type: 'string',
            enum: Object.values(EmployeeType),
            description: '员工类型：STAFF 员工 / CADRE 干部',
          },
          page: SCHEMA.page,
          pageSize: SCHEMA.pageSize,
          fields: SCHEMA.fields,
          view: SCHEMA.view,
        },
        additionalProperties: false,
      },
      schema: z.object({
        keyword: zKeyword(120),
        deptId: zUuid.optional(),
        workshopId: zUuid.optional(),
        employmentStatus: z.nativeEnum(EmploymentStatus).optional(),
        employeeType: z.nativeEnum(EmployeeType).optional(),
        page: zPage,
        pageSize: zPageSize(200),
        fields: zFields,
        view: zView,
      }),
      async call(args, ctx, auth) {
        const query: EmployeeQueryDto = {
          keyword: args.keyword,
          deptId: args.deptId,
          workshopId: args.workshopId,
          employmentStatus: args.employmentStatus,
          employeeType: args.employeeType,
          page: args.page,
          pageSize: args.pageSize,
        };
        const result = await deps.employees.list(query, auth);
        // M6-20 P0-4：按字节预算裁剪，避免 14 人的返回体就被平台截断
        const { items, ...rest } = result;
        let payload = compactResult(rest as unknown as Record<string, unknown>, items as unknown as Record<string, unknown>[], {
          rowsKey: 'items',
          fields: args.fields,
          view: args.view,
          // summary：工号 / 姓名 / 组织 / 岗位 / 在职状态，够 Agent 定位入，不够再用 detail
          summaryFields: [
            'id',
            'employeeNo',
            'displayName',
            'deptName',
            'workshopName',
            'positionName',
            'employeeType',
            'employmentStatus',
            'hireDate',
          ],
        });
        // M6-22（⑪）：total 为 0 时补数据范围，区分「无此人」与「超出范围」
        if (result.total === 0) {
          payload = emptyResultContext(payload, await deps.scopeSummary.summarize(auth.scope), ctx.locale, {
            subject: '员工',
            codeExample: 'NV0001',
          });
        }
        return { payload, resultCount: items.length };
      },
    },
    requestAuth,
  );

  const getProfile = defineTool(
    {
      name: 'employee.get_profile',
      inputSchema: {
        type: 'object',
        properties: {
          employeeId: SCHEMA.uuid('员工 id（与 employeeNo 二选一，优先使用）'),
          employeeNo: SCHEMA.text('工号，如 F2026001（与 employeeId 二选一）', 40),
        },
        additionalProperties: false,
      },
      schema: z
        .object({
          employeeId: zUuid.optional(),
          employeeNo: zKeyword(40),
        })
        .refine((value) => Boolean(value.employeeId || value.employeeNo), {
          message: 'employeeId 与 employeeNo 至少传一个',
        }),
      async call(args, ctx, auth) {
        let employeeId = args.employeeId;
        if (!employeeId) {
          // 工号不是主键：先用检索定位（检索本身受数据范围约束），命中唯一才继续
          const found = await deps.employees.list({ keyword: args.employeeNo, page: 1, pageSize: 20 }, auth);
          const wanted = (args.employeeNo ?? '').toLowerCase();
          const hit = found.items.find((item) => item.employeeNo.toLowerCase() === wanted);
          if (!hit) throw new BizException(ERRORS.SYS_NOT_FOUND, `employeeNo=${args.employeeNo}`);
          employeeId = hit.id;
        }
        const detail = await deps.employees.detail(employeeId, auth);
        if (ctx.sensitiveDegraded) {
          // M6-21（⑥ 权限降级）：无敏感授权时不整条拒绝，只出基础档案，
          // 敏感键（含 idCardNoMask 掩码列）一律剔除并在 maskedFields 里登记
          const raw = detail as unknown as Record<string, unknown>;
          const basic: Record<string, unknown> = { ...raw };
          delete basic.idCardNoMask;
          const maskedFields = AGENT_SENSITIVE_FIELDS.filter((field) =>
            Object.prototype.hasOwnProperty.call(raw, field),
          );
          for (const field of AGENT_SENSITIVE_FIELDS) delete basic[field];
          return {
            payload: {
              ...basic,
              degraded: true,
              degradeReason: 'SENSITIVE_NOT_GRANTED',
              maskedFields: maskedFields.length ? maskedFields : [...AGENT_SENSITIVE_FIELDS],
              degradeHint:
                '本次未获得敏感字段授权，只返回基础档案；如需敏感字段掩码值请在 Agent 授权页开启该工具并勾选敏感授权',
            },
            resultCount: 1,
            maskedFields: maskedFields.length ? maskedFields : [...AGENT_SENSITIVE_FIELDS],
          };
        }
        return { payload: detail, resultCount: 1 };
      },
    },
    requestAuth,
  );

  const skillMatrix = defineTool(
    {
      name: 'employee.skill_matrix',
      inputSchema: {
        type: 'object',
        properties: {
          workshopId: SCHEMA.uuid('只看某个车间（不在数据范围内的车间查不到数据）'),
          keyword: SCHEMA.text('技能关键字：编码 / 中 / 越 / 英文名', 60),
          category: SCHEMA.text('技能分类，如「裁剪」「质量」', 60),
        },
        additionalProperties: false,
      },
      schema: z.object({
        workshopId: zUuid.optional(),
        keyword: zKeyword(60),
        category: zKeyword(60),
      }),
      async call(args, _ctx, auth) {
        const query: SkillBoardQueryDto = {
          workshopId: args.workshopId,
          keyword: args.keyword,
          category: args.category,
        };
        const view = await deps.skillBoard.overview(query, auth);
        return { payload: view, resultCount: view.workshops.length };
      },
    },
    requestAuth,
  );

  const skillDetail = defineTool(
    {
      name: 'employee.skill_detail',
      inputSchema: {
        type: 'object',
        properties: {
          employeeId: SCHEMA.uuid('员工 id（与 employeeNo 二选一，优先使用）'),
          employeeNo: SCHEMA.text('工号，如 F2026001（与 employeeId 二选一）', 40),
        },
        additionalProperties: false,
      },
      schema: z
        .object({ employeeId: zUuid.optional(), employeeNo: zKeyword(40) })
        .refine((value) => Boolean(value.employeeId || value.employeeNo), {
          message: 'employeeId 与 employeeNo 至少传一个',
        }),
      async call(args, _ctx, auth) {
        let employeeId = args.employeeId;
        if (!employeeId) {
          const found = await deps.employees.list({ keyword: args.employeeNo, page: 1, pageSize: 20 }, auth);
          const wanted = (args.employeeNo ?? '').toLowerCase();
          const hit = found.items.find((item) => item.employeeNo.toLowerCase() === wanted);
          if (!hit) throw new BizException(ERRORS.SYS_NOT_FOUND, `employeeNo=${args.employeeNo}`);
          employeeId = hit.id;
        }
        const rows = await deps.skills.listSkills(employeeId, auth);
        // M6-21（⑤ 技能多值化）：用分技能数组替代单一等级，每项带岗位应达等级与是否达标
        const skills = rows.map((row) => ({
          skillId: row.skillId,
          code: row.skillCode,
          nameZh: row.skillNameZh,
          nameVi: row.skillNameVi,
          level: row.level,
          requiredLevel: row.requiredLevel ?? null,
          met: row.requiredLevel == null ? null : row.level >= row.requiredLevel,
          gap: row.requiredLevel == null ? false : row.level < row.requiredLevel,
        }));
        const required = skills.filter((item) => item.requiredLevel !== null);
        // 余量最小项：level - requiredLevel 最小，与评选「技能维度按最弱技能取分」的口径一致
        const weakest = required.length
          ? required.reduce((min, item) =>
              item.level - (item.requiredLevel as number) < min.level - (min.requiredLevel as number) ? item : min,
            )
          : null;
        return {
          payload: {
            employeeId,
            skills,
            weakestSkill: weakest
              ? {
                  code: weakest.code,
                  nameZh: weakest.nameZh,
                  level: weakest.level,
                  requiredLevel: weakest.requiredLevel,
                  margin: weakest.level - (weakest.requiredLevel as number),
                }
              : null,
            summary: {
              assessedCount: skills.length,
              requiredCount: required.length,
              metCount: skills.filter((item) => item.met === true).length,
              unmetCount: skills.filter((item) => item.met === false).length,
            },
            note: '技能维度按岗位要求逐项比较 level 与 requiredLevel：达标项数 / 要求项数 × 维度满分；weakestSkill 给余量最小项',
          },
          resultCount: skills.length,
        };
      },
    },
    requestAuth,
  );

  return [search, getProfile, skillMatrix, skillDetail];
}
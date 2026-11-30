import { z } from 'zod';
import { MCP_ENUM_DOMAIN_CODES, MCP_ENUM_DOMAINS, findMcpEnumDomain, type McpEnumItem } from '@em/shared';
import type { PrismaService } from '../../common/prisma/prisma.service';
import type { McpRequestAuthService } from '../mcp-request-auth.service';
import type { McpScopeSummaryService } from '../mcp-scope-summary.service';
import type { McpToolHandler } from '../mcp.types';
import { defineTool, pickMessage } from './tool.helper';

/**
 * M6-22（⑫ 枚举清单）：`meta.enum`
 *
 * 解决：Agent 传 `gradeLevel` / `status` / `reason` 时只能靠猜（传错得到空结果或 9102），
 * 反复试错浪费轮次。此工具一次给出全部枚举 + 当前数据范围。
 *
 * 两类数据源：
 * - 静态枚举：`@em/shared` 的 `MCP_ENUM_DOMAINS`（与 Prisma enum / types.ts 同源，三语标签）；
 * - `gradeLevel`：**运行时读库**（考核模板等级表），模板自定义档位不写死在代码里。
 */
export interface MetaMcpToolDeps {
  prisma: PrismaService;
  scopeSummary: McpScopeSummaryService;
}

const zType = z.enum([...MCP_ENUM_DOMAIN_CODES, 'all'] as const);

export function createMetaMcpTools(deps: MetaMcpToolDeps, requestAuth: McpRequestAuthService): McpToolHandler[] {
  return [
    defineTool(
      {
        name: 'meta.enum',
        inputSchema: {
          type: 'object',
          properties: {
            type: {
              type: 'string',
              enum: [...MCP_ENUM_DOMAIN_CODES, 'all'],
              description:
                '要查询的枚举域；all 表示一次返回全部。gradeLevel 为考核模板自定义档位，运行时读库',
            },
            templateId: { type: 'string', description: '仅 gradeLevel 生效：限定某个考核模板的档位' },
          },
          additionalProperties: false,
        },
        schema: z
          .object({
            type: zType.optional().default('all'),
            templateId: z.string().uuid().optional(),
          })
          .strict(),
        async call(args, ctx, auth) {
          const scope = await deps.scopeSummary.summarize(auth.scope);
          const requestedType: string = args.type ?? 'all';
          const wanted: string[] =
            requestedType === 'all' ? [...MCP_ENUM_DOMAIN_CODES] : [requestedType];

          const enums: Record<string, unknown> = {};
          for (const code of wanted) {
            if (code === 'gradeLevel') {
              enums.gradeLevel = await loadGradeLevels(deps.prisma, args.templateId);
              continue;
            }
            const domain = findMcpEnumDomain(code);
            if (!domain) continue;
            enums[domain.code] = {
              nameZh: domain.nameZh,
              nameVi: domain.nameVi,
              nameEn: domain.nameEn,
              source: domain.source,
              items: domain.items,
            };
          }

          const payload = {
            enums,
            availableTypes: [...MCP_ENUM_DOMAIN_CODES],
            dataScope: scope,
            hint: pickMessage(
              ctx.locale,
              '传参请使用各枚举的 code（不是中文名）；gradeLevel 为考核模板自定义档位，来自 appraisal_template_grade',
              'Khi truyền tham số hãy dùng code của enum (không dùng tên tiếng Trung); gradeLevel là mức tự định nghĩa theo mẫu đánh giá',
              'Pass the enum code, not the localized label; gradeLevel tiers come from each appraisal template',
            ),
          };

          const itemCount = wanted.length;
          return { payload, resultCount: itemCount };
        },
      },
      requestAuth,
    ),
  ];
}

/**
 * 考核等级档位：`appraisal_template_grade` 表（模板自定义 A–E 及档位名）。
 * 库中无数据时返回内置兜底 + `source: builtin-fallback`，避免 Agent 拿到空数组后继续猜。
 */
async function loadGradeLevels(
  prisma: PrismaService,
  templateId?: string,
): Promise<{ source: string; items: McpEnumItem[] }> {
  const rows = await prisma.appraisalTemplateGrade.findMany({
    where: templateId ? { templateId } : {},
    select: { level: true, nameZh: true, nameVi: true, nameEn: true, minScore: true, maxScore: true },
    orderBy: [{ sortOrder: 'asc' }, { level: 'asc' }],
    take: 100,
  });

  if (rows.length === 0) {
    return {
      source: 'builtin-fallback',
      items: [
        { code: 'A', zh: 'A 级', vi: 'Mức A', en: 'Grade A' },
        { code: 'B', zh: 'B 级', vi: 'Mức B', en: 'Grade B' },
        { code: 'C', zh: 'C 级', vi: 'Mức C', en: 'Grade C' },
        { code: 'D', zh: 'D 级', vi: 'Mức D', en: 'Grade D' },
        { code: 'E', zh: 'E 级', vi: 'Mức E', en: 'Grade E' },
      ],
    };
  }

  // 同名档位跨模板重复时按 level 去重，保留首个（模板档位顺序已按 sortOrder）
  const seen = new Set<string>();
  const items: McpEnumItem[] = [];
  for (const row of rows) {
    if (seen.has(row.level)) continue;
    seen.add(row.level);
    items.push({
      code: row.level,
      zh: row.nameZh,
      vi: row.nameVi,
      en: row.nameEn ?? row.nameZh,
    });
  }
  return { source: templateId ? 'appraisal_template_grade(templateId)' : 'appraisal_template_grade', items };
}
import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type {
  AppraisalTemplateDetail,
  AppraisalTemplateListItem,
  AppraisalTemplateSummary,
  PageResult,
} from '@em/shared';
import { Audit } from '../../core/decorators/audit.decorator';
import { CurrentUser } from '../../core/decorators/current-user.decorator';
import { RequirePermissions } from '../../core/decorators/require-permissions.decorator';
import type { RequestAuth } from '../../core/context/auth-context';
import { PERM } from '../../core/permissions';
import {
  AppraisalTemplateDeleteQueryDto,
  AppraisalTemplateQueryDto,
  CreateAppraisalTemplateDto,
  UpdateAppraisalTemplateDto,
  UpdateAppraisalTemplateStatusDto,
} from '../../modules/appraisal/dto/appraisal-template.dto';
import { AppraisalTemplateService } from '../../modules/appraisal/appraisal-template.service';

/**
 * 考核模板接口（M2-03）。
 * 权限：appraisal:template:read / manage；模板为全厂配置，不做数据范围裁剪。
 * 路由顺序：静态段 `stats` 声明在 `:id` 之前。
 */
@ApiTags('考核模板')
@ApiBearerAuth()
@Controller('appraisal-templates')
export class AppraisalTemplateController {
  constructor(private readonly service: AppraisalTemplateService) {}

  @Get()
  @RequirePermissions(PERM.APPRAISAL_TEMPLATE_READ)
  @ApiOperation({ summary: '考核模板分页列表（关键字 / 状态）' })
  list(@Query() query: AppraisalTemplateQueryDto): Promise<PageResult<AppraisalTemplateListItem>> {
    return this.service.list(query);
  }

  @Get('stats')
  @RequirePermissions(PERM.APPRAISAL_TEMPLATE_READ)
  @ApiOperation({ summary: '考核模板统计（草稿 / 启用 / 归档 / 启用模板指标数）' })
  stats(@Query() query: AppraisalTemplateQueryDto): Promise<AppraisalTemplateSummary> {
    return this.service.summary(query);
  }

  @Get(':id')
  @RequirePermissions(PERM.APPRAISAL_TEMPLATE_READ)
  @ApiOperation({ summary: '考核模板详情（含指标、评分区间与结构校验结果）' })
  detail(@Param('id', new ParseUUIDPipe()) id: string): Promise<AppraisalTemplateDetail> {
    return this.service.detail(id);
  }

  @Post()
  @RequirePermissions(PERM.APPRAISAL_TEMPLATE_MANAGE)
  @Audit('appraisal-template', 'create')
  @ApiOperation({ summary: '新建考核模板（权重合计 100、评分区间连续覆盖 0～满分）' })
  create(
    @Body() dto: CreateAppraisalTemplateDto,
    @CurrentUser() auth: RequestAuth,
  ): Promise<AppraisalTemplateDetail> {
    return this.service.create(auth, dto);
  }

  @Patch(':id')
  @RequirePermissions(PERM.APPRAISAL_TEMPLATE_MANAGE)
  @Audit('appraisal-template', 'update')
  @ApiOperation({ summary: '编辑考核模板（整体覆盖，乐观锁：传 version）' })
  update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateAppraisalTemplateDto,
    @CurrentUser() auth: RequestAuth,
  ): Promise<AppraisalTemplateDetail> {
    return this.service.update(auth, id, dto);
  }

  @Patch(':id/status')
  @RequirePermissions(PERM.APPRAISAL_TEMPLATE_MANAGE)
  @Audit('appraisal-template', 'status')
  @ApiOperation({ summary: '启用 / 归档 / 退回草稿（启用前校验结构完整性）' })
  changeStatus(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateAppraisalTemplateStatusDto,
    @CurrentUser() auth: RequestAuth,
  ): Promise<AppraisalTemplateDetail> {
    return this.service.changeStatus(auth, id, dto);
  }

  @Delete(':id')
  @RequirePermissions(PERM.APPRAISAL_TEMPLATE_MANAGE)
  @Audit('appraisal-template', 'delete')
  @ApiOperation({ summary: '删除考核模板（软删除；启用中的模板须先归档）' })
  remove(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query() query: AppraisalTemplateDeleteQueryDto,
    @CurrentUser() auth: RequestAuth,
  ): Promise<{ ok: true }> {
    return this.service.remove(auth, id, query.version);
  }
}
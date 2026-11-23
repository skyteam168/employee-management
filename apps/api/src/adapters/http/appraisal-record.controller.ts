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
  AppraisalLatestItem,
  AppraisalRecordDetail,
  AppraisalRecordListItem,
  AppraisalRecordSummary,
  PageResult,
} from '@em/shared';
import { CurrentUser } from '../../core/decorators/current-user.decorator';
import type { RequestAuth } from '../../core/context/auth-context';
import { Audit } from '../../core/decorators/audit.decorator';
import { RequirePermissions } from '../../core/decorators/require-permissions.decorator';
import { PERM } from '../../core/permissions';
import { AppraisalRecordService } from '../../modules/appraisal/appraisal-record.service';
import {
  AppraisalLatestQueryDto,
  AppraisalRecordQueryDto,
  AppraisalRecordVersionDto,
  AppealAppraisalRecordDto,
  CreateAppraisalRecordDto,
  ResolveAppealDto,
  ReviewAppraisalRecordDto,
  UpdateAppraisalRecordDto,
} from '../../modules/appraisal/dto/appraisal-record.dto';

/**
 * 考核记录（M2-04）：录入 → 复核 → 申诉全流程。
 * 数据范围由 service 按被考核员工部门 + 本人裁剪，越权与不存在统一 404。
 */
@ApiTags('考核记录')
@ApiBearerAuth()
@Controller('appraisals')
export class AppraisalRecordController {
  constructor(private readonly service: AppraisalRecordService) {}

  @Get()
  @RequirePermissions(PERM.APPRAISAL_RECORD_READ)
  @ApiOperation({ summary: '考核记录分页列表' })
  list(
    @Query() query: AppraisalRecordQueryDto,
    @CurrentUser() auth: RequestAuth,
  ): Promise<PageResult<AppraisalRecordListItem>> {
    return this.service.list(auth, query);
  }

  @Get('stats')
  @RequirePermissions(PERM.APPRAISAL_RECORD_READ)
  @ApiOperation({ summary: '考核记录统计（与列表同口径：各状态条数 + 已通过平均分）' })
  summary(
    @Query() query: AppraisalRecordQueryDto,
    @CurrentUser() auth: RequestAuth,
  ): Promise<AppraisalRecordSummary> {
    return this.service.summary(auth, query);
  }

  @Get('latest')
  @RequirePermissions(PERM.APPRAISAL_RECORD_READ)
  @ApiOperation({
    summary: '员工最近一次考核结果（批量，员工列表「最近考核」；只含已通过/申诉中）',
  })
  latest(
    @Query() query: AppraisalLatestQueryDto,
    @CurrentUser() auth: RequestAuth,
  ): Promise<AppraisalLatestItem[]> {
    return this.service.latestByEmployees(auth, query.employeeIds);
  }

  @Get(':id')
  @RequirePermissions(PERM.APPRAISAL_RECORD_READ)
  @ApiOperation({ summary: '考核记录详情（指标得分 + 流程时间线）' })
  detail(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() auth: RequestAuth,
  ): Promise<AppraisalRecordDetail> {
    return this.service.detail(auth, id);
  }

  @Post()
  @RequirePermissions(PERM.APPRAISAL_RECORD_CREATE)
  @Audit('appraisal', 'create')
  @ApiOperation({ summary: '新建考核记录（总分与等级服务端计算，submit=true 直接提交复核）' })
  create(
    @Body() dto: CreateAppraisalRecordDto,
    @CurrentUser() auth: RequestAuth,
  ): Promise<AppraisalRecordDetail> {
    return this.service.create(auth, dto);
  }

  @Patch(':id')
  @RequirePermissions(PERM.APPRAISAL_RECORD_UPDATE)
  @Audit('appraisal', 'update')
  @ApiOperation({ summary: '编辑考核记录（仅草稿/已驳回，乐观锁：传 version）' })
  update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateAppraisalRecordDto,
    @CurrentUser() auth: RequestAuth,
  ): Promise<AppraisalRecordDetail> {
    return this.service.update(auth, id, dto);
  }

  @Post(':id/submit')
  @RequirePermissions(PERM.APPRAISAL_RECORD_UPDATE)
  @Audit('appraisal', 'submit')
  @ApiOperation({ summary: '提交复核（草稿/已驳回 → 待复核）' })
  submit(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: AppraisalRecordVersionDto,
    @CurrentUser() auth: RequestAuth,
  ): Promise<AppraisalRecordDetail> {
    return this.service.submit(auth, id, dto.version);
  }

  @Post(':id/review')
  @RequirePermissions(PERM.APPRAISAL_RECORD_REVIEW)
  @Audit('appraisal', 'review')
  @ApiOperation({ summary: '复核（待复核 → 已通过 / 已驳回）' })
  review(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: ReviewAppraisalRecordDto,
    @CurrentUser() auth: RequestAuth,
  ): Promise<AppraisalRecordDetail> {
    return this.service.review(auth, id, dto);
  }

  @Post(':id/appeal')
  @RequirePermissions(PERM.APPRAISAL_RECORD_APPEAL)
  @Audit('appraisal', 'appeal')
  @ApiOperation({ summary: '发起申诉（仅已通过记录）' })
  appeal(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: AppealAppraisalRecordDto,
    @CurrentUser() auth: RequestAuth,
  ): Promise<AppraisalRecordDetail> {
    return this.service.appeal(auth, id, dto);
  }

  @Post(':id/appeal/withdraw')
  @RequirePermissions(PERM.APPRAISAL_RECORD_APPEAL)
  @Audit('appraisal', 'appeal-withdraw')
  @ApiOperation({ summary: '撤回申诉（申诉中 → 已通过）' })
  withdrawAppeal(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: AppraisalRecordVersionDto,
    @CurrentUser() auth: RequestAuth,
  ): Promise<AppraisalRecordDetail> {
    return this.service.withdrawAppeal(auth, id, dto.version);
  }

  @Post(':id/appeal/resolve')
  @RequirePermissions(PERM.APPRAISAL_RECORD_REVIEW)
  @Audit('appraisal', 'appeal-resolve')
  @ApiOperation({ summary: '申诉处理（维持原结果 / 改判并重算等级）' })
  resolveAppeal(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: ResolveAppealDto,
    @CurrentUser() auth: RequestAuth,
  ): Promise<AppraisalRecordDetail> {
    return this.service.resolveAppeal(auth, id, dto);
  }

  @Delete(':id')
  @RequirePermissions(PERM.APPRAISAL_RECORD_DELETE)
  @Audit('appraisal', 'delete')
  @ApiOperation({ summary: '删除考核记录（仅草稿/已驳回，软删除，传 version）' })
  remove(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query() query: AppraisalRecordVersionDto,
    @CurrentUser() auth: RequestAuth,
  ): Promise<{ ok: true }> {
    return this.service.remove(auth, id, query.version);
  }
}
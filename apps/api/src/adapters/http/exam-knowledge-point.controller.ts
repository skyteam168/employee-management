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
import type { ExamKnowledgePointItem } from '@em/shared';
import { Audit } from '../../core/decorators/audit.decorator';
import { CurrentUser } from '../../core/decorators/current-user.decorator';
import { RequirePermissions } from '../../core/decorators/require-permissions.decorator';
import type { RequestAuth } from '../../core/context/auth-context';
import { PERM } from '../../core/permissions';
import {
  CreateKnowledgePointDto,
  DeleteKnowledgePointQueryDto,
  KnowledgePointQueryDto,
  UpdateKnowledgePointDto,
} from '../../modules/exam/dto/exam-knowledge-point.dto';
import { ExamKnowledgePointService } from '../../modules/exam/exam-knowledge-point.service';

/**
 * 知识点标签接口（M3-02）。
 * 权限：exam:knowledge-point:read（题目录入下拉也用它）/ manage（维护）。
 * 题库为全厂配置，同样不做数据范围裁剪。
 */
@ApiTags('exam-knowledge-point')
@ApiBearerAuth()
@Controller('exam-knowledge-points')
export class ExamKnowledgePointController {
  constructor(private readonly service: ExamKnowledgePointService) {}

  @Get()
  @RequirePermissions(PERM.EXAM_KNOWLEDGE_POINT_READ)
  @ApiOperation({ summary: '知识点列表（支持编号/名称关键字与启用状态筛选，带引用题数）' })
  list(@Query() query: KnowledgePointQueryDto): Promise<ExamKnowledgePointItem[]> {
    return this.service.list(query);
  }

  @Post()
  @RequirePermissions(PERM.EXAM_KNOWLEDGE_POINT_MANAGE)
  @Audit('exam', 'knowledge-point:create')
  @ApiOperation({ summary: '新增知识点（编号全厂唯一，中越名称必填）' })
  create(
    @CurrentUser() auth: RequestAuth,
    @Body() dto: CreateKnowledgePointDto,
  ): Promise<ExamKnowledgePointItem> {
    return this.service.create(auth, dto);
  }

  @Patch(':id')
  @RequirePermissions(PERM.EXAM_KNOWLEDGE_POINT_MANAGE)
  @Audit('exam', 'knowledge-point:update')
  @ApiOperation({ summary: '编辑知识点（带 version 乐观锁；被引用时不允许停用）' })
  update(
    @CurrentUser() auth: RequestAuth,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateKnowledgePointDto,
  ): Promise<ExamKnowledgePointItem> {
    return this.service.update(auth, id, dto);
  }

  @Delete(':id')
  @RequirePermissions(PERM.EXAM_KNOWLEDGE_POINT_MANAGE)
  @Audit('exam', 'knowledge-point:delete')
  @ApiOperation({ summary: '删除知识点（软删，带 version 乐观锁；被题目引用时拒绝）' })
  remove(
    @CurrentUser() auth: RequestAuth,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query() query: DeleteKnowledgePointQueryDto,
  ): Promise<{ id: string }> {
    return this.service.remove(auth, id, query.version);
  }
}
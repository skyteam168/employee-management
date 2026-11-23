import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { SkillBoardView } from '@em/shared';
import { CurrentUser } from '../../core/decorators/current-user.decorator';
import { RequirePermissions } from '../../core/decorators/require-permissions.decorator';
import type { RequestAuth } from '../../core/context/auth-context';
import { PERM } from '../../core/permissions';
import { SkillBoardService } from '../../modules/skill-board/skill-board.service';
import { SkillBoardQueryDto } from '../../modules/skill-board/dto/skill-board.dto';

/**
 * 技能矩阵看板（M1-07）。
 * 只读聚合接口：权限 employee:skill:read，数据范围在用例层由 DataScopeService 强制拼装；
 * 只读不写审计（与员工 360 视图一致）。
 */
@ApiTags('技能矩阵看板')
@ApiBearerAuth()
@Controller('skill-board')
export class SkillBoardController {
  constructor(private readonly service: SkillBoardService) {}

  @Get()
  @RequirePermissions(PERM.SKILL_READ)
  @ApiOperation({ summary: '技能矩阵看板（车间 × 技能 × 人数热力图，含 1–5 级分布与覆盖率）' })
  overview(
    @Query() query: SkillBoardQueryDto,
    @CurrentUser() auth: RequestAuth,
  ): Promise<SkillBoardView> {
    return this.service.overview(query, auth);
  }
}
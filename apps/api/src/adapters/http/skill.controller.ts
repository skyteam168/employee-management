import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { PositionOption, PositionSkillMatrix, SkillDetail, SkillItem, SkillLevelItem } from '@em/shared';
import { RequirePermissions } from '../../core/decorators/require-permissions.decorator';
import { Audit } from '../../core/decorators/audit.decorator';
import { PERM } from '../../core/permissions';
import { SkillService } from '../../modules/skill/skill.service';
import {
  CreateSkillDto,
  SavePositionSkillsDto,
  SaveSkillLevelsDto,
  SkillQueryDto,
  UpdateSkillDto,
} from '../../modules/skill/dto/skill.dto';

/**
 * 技能库接口（M1-05）。
 * 读：employee:skill:read；写：employee:skill:update。
 * 静态路径（categories / positions）必须声明在 :id 之前，否则会被 UUID 管道拦成 400。
 */
@ApiTags('技能库')
@ApiBearerAuth()
@Controller('skills')
export class SkillController {
  constructor(private readonly service: SkillService) {}

  @Get()
  @RequirePermissions(PERM.SKILL_READ)
  @ApiOperation({ summary: '技能清单（含评定人数与岗位引用数）' })
  list(@Query() query: SkillQueryDto): Promise<SkillItem[]> {
    return this.service.list(query);
  }

  @Get('categories')
  @RequirePermissions(PERM.SKILL_READ)
  @ApiOperation({ summary: '技能分类清单' })
  categories(): Promise<string[]> {
    return this.service.categories();
  }

  @Get(':id')
  @RequirePermissions(PERM.SKILL_READ)
  @ApiOperation({ summary: '技能详情（含 1–5 级定义）' })
  detail(@Param('id', new ParseUUIDPipe()) id: string): Promise<SkillDetail> {
    return this.service.detail(id);
  }

  @Post()
  @RequirePermissions(PERM.SKILL_UPDATE)
  @Audit('skill', 'create')
  @ApiOperation({ summary: '新建技能（自动生成 1–5 级占位定义）' })
  create(@Body() dto: CreateSkillDto): Promise<SkillDetail> {
    return this.service.create(dto);
  }

  @Patch(':id')
  @RequirePermissions(PERM.SKILL_UPDATE)
  @Audit('skill', 'update')
  @ApiOperation({ summary: '修改技能' })
  update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateSkillDto,
  ): Promise<SkillItem> {
    return this.service.update(id, dto);
  }

  @Delete(':id')
  @RequirePermissions(PERM.SKILL_UPDATE)
  @Audit('skill', 'delete')
  @ApiOperation({ summary: '删除技能（被员工评定或岗位要求引用时 409）' })
  remove(@Param('id', new ParseUUIDPipe()) id: string): Promise<{ id: string }> {
    return this.service.remove(id);
  }

  @Put(':id/levels')
  @RequirePermissions(PERM.SKILL_UPDATE)
  @Audit('skill', 'save-levels')
  @ApiOperation({ summary: '整体保存 1–5 级定义' })
  saveLevels(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: SaveSkillLevelsDto,
  ): Promise<SkillLevelItem[]> {
    return this.service.saveLevels(id, dto);
  }
}

/** 岗位技能要求矩阵（岗位 × 技能 → 应达等级） */
@ApiTags('技能库-岗位矩阵')
@ApiBearerAuth()
@Controller('skill-matrix')
export class SkillMatrixController {
  constructor(private readonly service: SkillService) {}

  @Get('positions')
  @RequirePermissions(PERM.SKILL_READ)
  @ApiOperation({ summary: '岗位下拉清单' })
  positions(): Promise<PositionOption[]> {
    return this.service.listPositions();
  }

  @Get(':positionId')
  @RequirePermissions(PERM.SKILL_READ)
  @ApiOperation({ summary: '指定岗位的技能要求' })
  getMatrix(@Param('positionId', new ParseUUIDPipe()) positionId: string): Promise<PositionSkillMatrix> {
    return this.service.getMatrix(positionId);
  }

  @Put(':positionId')
  @RequirePermissions(PERM.SKILL_UPDATE)
  @Audit('skill', 'save-matrix')
  @ApiOperation({ summary: '整体保存指定岗位的技能要求' })
  saveMatrix(
    @Param('positionId', new ParseUUIDPipe()) positionId: string,
    @Body() dto: SavePositionSkillsDto,
  ): Promise<PositionSkillMatrix> {
    return this.service.saveMatrix(positionId, dto);
  }
}
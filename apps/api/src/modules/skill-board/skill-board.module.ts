import { Module } from '@nestjs/common';
import { DataScopeService } from '../../core/data-scope/data-scope.service';
import { SkillBoardRepository } from './skill-board.repository';
import { SkillBoardService } from './skill-board.service';

/**
 * 技能矩阵看板模块（M1-07）。
 * 不新增数据表，直接聚合员工主档 + 技能评定 + 岗位要求；数据范围由 DataScopeService 强制拼装。
 */
@Module({
  providers: [DataScopeService, SkillBoardRepository, SkillBoardService],
  exports: [SkillBoardService],
})
export class SkillBoardModule {}
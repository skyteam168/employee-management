import { Module } from '@nestjs/common';
import { ElectionRepository } from './election.repository';
import { ElectionService } from './election.service';

/**
 * 班组长评选：资格门槛（M4-04）。
 * 新表 `sel_election` / `sel_election_rule` / `sel_election_candidate`；
 * 读 `employee` / `appraisal_record` / `exam_attempt` / `employee_skill` / `hr_position_skill` 作判定数据源。
 */
@Module({
  providers: [ElectionRepository, ElectionService],
  exports: [ElectionService],
})
export class ElectionModule {}
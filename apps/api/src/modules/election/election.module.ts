import { Module } from '@nestjs/common';
import { ElectionRepository } from './election.repository';
import { ElectionService } from './election.service';
import { ElectionVoteRepository } from './election-vote.repository';
import { ElectionVoteService } from './election-vote.service';

/**
 * 班组长评选：资格门槛（M4-04）+ 多维加权评分 / 评议投票 / 公示 / 任期（M4-05）。
 * 新表 `sel_election` / `sel_election_rule` / `sel_election_candidate` /
 * `sel_election_vote` / `sel_election_score` / `sel_election_term` / `sel_election_objection`；
 * 读 `employee` / `appraisal_record` / `exam_attempt` / `employee_skill` / `hr_position_skill` 作判定数据源。
 */
@Module({
  providers: [ElectionRepository, ElectionService, ElectionVoteRepository, ElectionVoteService],
  exports: [ElectionService, ElectionVoteService],
})
export class ElectionModule {}
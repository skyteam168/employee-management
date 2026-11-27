import { Module } from '@nestjs/common';
import { LocalStorageService } from '../../common/storage/local-storage.service';
import { DataScopeService } from '../../core/data-scope/data-scope.service';
import { ExamAttemptRepository } from './exam-attempt.repository';
import { ExamAttemptService } from './exam-attempt.service';
import { ExamGradingRepository } from './exam-grading.repository';
import { ExamGradingService } from './exam-grading.service';
import { ExamGradingWorker } from './exam-grading.worker';
import { ExamKnowledgePointRepository } from './exam-knowledge-point.repository';
import { ExamKnowledgePointService } from './exam-knowledge-point.service';
import { ExamMediaService } from './exam-media.service';
import { ExamPaperRepository } from './exam-paper.repository';
import { ExamPaperService } from './exam-paper.service';
import { ExamQuestionRepository } from './exam-question.repository';
import { ExamQuestionService } from './exam-question.service';
import { ExamTaskRepository } from './exam-task.repository';
import { ExamTaskService } from './exam-task.service';

/**
 * 考试域（M3-01 题库 / M3-02 知识点与审核发布 / M3-03 组卷 / M3-04 考试下发）。
 * 题库与试卷均为全厂共享配置，不注入 DataScopeService：题目不按部门切分，下发时按任务绑定的目标部门/参与人裁剪（M3-04）。
 */
@Module({
  providers: [
    DataScopeService,
    LocalStorageService,
    ExamMediaService,
    ExamQuestionRepository,
    ExamQuestionService,
    ExamKnowledgePointRepository,
    ExamKnowledgePointService,
    ExamPaperRepository,
    ExamPaperService,
    ExamTaskRepository,
    ExamTaskService,
    ExamAttemptRepository,
    ExamAttemptService,
    ExamGradingRepository,
    ExamGradingService,
    ExamGradingWorker,
  ],
  exports: [
    ExamMediaService,
    ExamQuestionService,
    ExamQuestionRepository,
    ExamKnowledgePointService,
    ExamPaperService,
    ExamPaperRepository,
    ExamTaskService,
    ExamTaskRepository,
    ExamAttemptService,
    ExamAttemptRepository,
    ExamGradingService,
    ExamGradingRepository,
    ExamGradingWorker,
  ],
})
export class ExamModule {}
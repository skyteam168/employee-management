import { Module } from '@nestjs/common';
import { DataScopeService } from '../../core/data-scope/data-scope.service';
import { AppraisalRecordRepository } from './appraisal-record.repository';
import { AppraisalRecordService } from './appraisal-record.service';
import { AppraisalTemplateRepository } from './appraisal-template.repository';
import { AppraisalTemplateService } from './appraisal-template.service';

/**
 * 车间考核域（M2-03 模板 / M2-04 录入）。
 * 模板是全厂配置，不依赖数据范围；考核记录按被考核员工部门 + 本人裁剪（DataScopeService）。
 */
@Module({
  providers: [
    DataScopeService,
    AppraisalTemplateRepository,
    AppraisalTemplateService,
    AppraisalRecordRepository,
    AppraisalRecordService,
  ],
  exports: [AppraisalTemplateService, AppraisalRecordService],
})
export class AppraisalModule {}
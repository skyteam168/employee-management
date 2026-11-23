import { Module } from '@nestjs/common';
import { AppraisalTemplateRepository } from './appraisal-template.repository';
import { AppraisalTemplateService } from './appraisal-template.service';

/**
 * 车间考核域（M2-03 起）：目前只有考核模板，M2-04 考核录入会复用本模块。
 * 模板是全厂配置，不依赖 DataScopeService。
 */
@Module({
  providers: [AppraisalTemplateRepository, AppraisalTemplateService],
  exports: [AppraisalTemplateService],
})
export class AppraisalModule {}
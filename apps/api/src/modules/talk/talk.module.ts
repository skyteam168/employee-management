import { Module } from '@nestjs/common';
import { LocalStorageService } from '../../common/storage/local-storage.service';
import { DataScopeService } from '../../core/data-scope/data-scope.service';
import { DictModule } from '../dict/dict.module';
import { TalkRepository } from './talk.repository';
import { TalkFollowUpRepository } from './talk-follow-up.repository';
import { TalkService } from './talk.service';

/**
 * 谈话记录模块（M2-01）。
 * 数据范围由 DataScopeService 强制拼装；谈话类型标签复用字典域（DictModule 导出的只读方法，不跨模块碰 Repository）。
 */
@Module({
  imports: [DictModule],
  providers: [DataScopeService, LocalStorageService, TalkRepository, TalkFollowUpRepository, TalkService],
  exports: [TalkService],
})
export class TalkModule {}
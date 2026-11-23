import { Module } from '@nestjs/common';
import { DictRepository } from './dict.repository';
import { DictService } from './dict.service';

@Module({
  providers: [DictRepository, DictService],
  exports: [DictService],
})
export class DictModule {}
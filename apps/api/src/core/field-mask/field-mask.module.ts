import { Global, Module } from '@nestjs/common';
import { FieldMaskService } from './field-mask.service';

@Global()
@Module({
  providers: [FieldMaskService],
  exports: [FieldMaskService],
})
export class FieldMaskModule {}
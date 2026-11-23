import { SetMetadata } from '@nestjs/common';
import { AUDIT_KEY } from '../constants';

export interface AuditMeta {
  /** 业务模块，如 employee / dept / auth */
  module: string;
  /** 动作，如 create / update / export / login */
  action: string;
}

/** 标记需要写审计日志的接口（rule.md §9） */
export const Audit = (module: string, action: string): MethodDecorator =>
  SetMetadata(AUDIT_KEY, { module, action } satisfies AuditMeta);
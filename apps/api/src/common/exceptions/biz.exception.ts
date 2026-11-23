import { HttpException } from '@nestjs/common';
import type { ErrorDef } from '@em/shared';

/**
 * 业务异常（rule.md §3.1-6）：业务代码禁止 throw new Error，统一用本异常携带共享错误码。
 * detail 仅用于排查，不返回给前端展示。
 */
export class BizException extends HttpException {
  constructor(
    public readonly def: ErrorDef,
    public readonly detail?: string,
  ) {
    super({ code: def.code, message: def.messageZh }, def.httpStatus);
  }
}
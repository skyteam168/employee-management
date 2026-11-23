import { randomUUID } from 'crypto';
import { Injectable, NestMiddleware } from '@nestjs/common';
import type { NextFunction, Response } from 'express';
import { TRACE_ID_HEADER } from '../constants';

/** 为每个请求生成/透传 traceId，贯穿日志、审计与前端排查 */
@Injectable()
export class TraceIdMiddleware implements NestMiddleware {
  use(
    req: { headers: Record<string, unknown>; traceId?: string },
    res: Response,
    next: NextFunction,
  ): void {
    const incoming = req.headers[TRACE_ID_HEADER];
    const traceId =
      (Array.isArray(incoming) ? incoming[0] : incoming) ??
      (typeof incoming === 'string' ? incoming : undefined) ??
      randomUUID();
    req.traceId = String(traceId);
    res.setHeader(TRACE_ID_HEADER, String(traceId));
    next();
  }
}
import type { ErrorDef } from '@em/shared';
import { ERRORS } from '@em/shared';
import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Response } from 'express';
import { BizException } from '../../common/exceptions/biz.exception';

interface ErrorBody {
  code: number;
  message: string;
  details?: string[];
  traceId: string;
}

/**
 * 全局异常出口（rule.md §3.1-6 / §6）：所有错误统一为 { code, message, traceId }。
 * - BizException：使用共享错误码
 * - 参数校验：SYS_VALIDATION_FAILED，附字段级明细
 * - Prisma 已知错误：唯一键冲突 → SYS_CONFLICT；记录不存在 → SYS_NOT_FOUND
 * - 其他：SYS_INTERNAL，不把堆栈返回前端
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<{ traceId?: string; method?: string; url?: string }>();
    const traceId = request.traceId ?? '';

    const body = this.toBody(exception, traceId);
    const status = this.resolveStatus(exception);

    if (status >= HttpStatus.INTERNAL_SERVER_ERROR) {
      this.logger.error(
        `[${traceId}] ${request.method ?? ''} ${request.url ?? ''} -> ${body.code} ${body.message}`,
        exception instanceof Error ? exception.stack : String(exception),
      );
    } else {
      this.logger.warn(
        `[${traceId}] ${request.method ?? ''} ${request.url ?? ''} -> ${body.code} ${body.message}`,
      );
    }

    response.status(status).json(body);
  }

  private toBody(exception: unknown, traceId: string): ErrorBody {
    if (exception instanceof BizException) {
      return { code: exception.def.code, message: exception.def.messageZh, traceId };
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const payload = exception.getResponse();
      const messages: string[] = [];
      if (typeof payload === 'object' && payload !== null && 'message' in payload) {
        const raw = (payload as { message: unknown }).message;
        if (Array.isArray(raw)) messages.push(...raw.map(String));
        else if (typeof raw === 'string') messages.push(raw);
      } else if (typeof payload === 'string') {
        messages.push(payload);
      }

      const def: ErrorDef =
        status === HttpStatus.BAD_REQUEST
          ? ERRORS.SYS_VALIDATION_FAILED
          : status === HttpStatus.NOT_FOUND
            ? ERRORS.SYS_NOT_FOUND
            : status === HttpStatus.FORBIDDEN
              ? ERRORS.AUTH_FORBIDDEN
              : status === HttpStatus.UNAUTHORIZED
                ? ERRORS.AUTH_TOKEN_INVALID
                : status === HttpStatus.CONFLICT
                  ? ERRORS.SYS_CONFLICT
                  : ERRORS.SYS_INTERNAL;

      return {
        code: def.code,
        message: messages[0] ?? def.messageZh,
        details: messages.length > 1 ? messages : undefined,
        traceId,
      };
    }

    if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      if (exception.code === 'P2002') {
        return { code: ERRORS.SYS_CONFLICT.code, message: ERRORS.SYS_CONFLICT.messageZh, traceId };
      }
      if (exception.code === 'P2025') {
        return { code: ERRORS.SYS_NOT_FOUND.code, message: ERRORS.SYS_NOT_FOUND.messageZh, traceId };
      }
    }

    return { code: ERRORS.SYS_INTERNAL.code, message: ERRORS.SYS_INTERNAL.messageZh, traceId };
  }

  private resolveStatus(exception: unknown): number {
    if (exception instanceof BizException) return exception.def.httpStatus;
    if (exception instanceof HttpException) return exception.getStatus();
    if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      if (exception.code === 'P2002') return HttpStatus.CONFLICT;
      if (exception.code === 'P2025') return HttpStatus.NOT_FOUND;
    }
    return HttpStatus.INTERNAL_SERVER_ERROR;
  }
}
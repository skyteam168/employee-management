import { Injectable, Logger } from '@nestjs/common';
import { ERRORS } from '@em/shared';
import { BizException } from '../../common/exceptions/biz.exception';
import type { RequestAuth } from '../context/auth-context';
import { AuditRepository, type AuditListFilter, type AuditWriteInput } from './audit.repository';

export interface AuditQuery {
  page: number;
  pageSize: number;
  username?: string;
  module?: string;
  action?: string;
  success?: boolean;
  dateFrom?: string;
  dateTo?: string;
}

/**
 * 审计日志写入与查询（rule.md §9）。
 * 写入采用「尽力而为」：审计失败不允许影响业务主流程，但必须打 error 日志。
 */
@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(private readonly repo: AuditRepository) {}

  async write(input: AuditWriteInput): Promise<void> {
    try {
      await this.repo.create(input);
    } catch (error) {
      this.logger.error(
        `审计日志写入失败 module=${input.module} action=${input.action}`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  async list(query: AuditQuery, auth: RequestAuth) {
    const filter: AuditListFilter = {
      username: query.username,
      module: query.module,
      action: query.action,
      success: query.success,
      // 数据范围收口：非 ALL 只能看自己的操作记录
      onlyUserId: auth.scope.all ? undefined : auth.userId,
      dateFrom: query.dateFrom ? new Date(query.dateFrom) : undefined,
      dateTo: query.dateTo ? new Date(query.dateTo) : undefined,
    };
    const { items, total } = await this.repo.findPage(filter, query.page, query.pageSize);
    return { items, total, page: query.page, pageSize: query.pageSize };
  }

  async detail(id: string) {
    const log = await this.repo.findById(id);
    if (!log) throw new BizException(ERRORS.SYS_NOT_FOUND);
    return log;
  }

  modules() {
    return this.repo.findDistinctModules();
  }
}
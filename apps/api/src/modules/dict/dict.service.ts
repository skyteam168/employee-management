import { Injectable } from '@nestjs/common';
import { Dict, DictItem } from '@prisma/client';
import { ERRORS } from '@em/shared';
import { BizException } from '../../common/exceptions/biz.exception';
import type { RequestAuth } from '../../core/context/auth-context';
import { AuditService } from '../../core/audit/audit.service';
import { DictRepository } from './dict.repository';
import type { CreateDictDto, CreateDictItemDto, UpdateDictDto, UpdateDictItemDto } from './dto/dict.dto';

/**
 * 字典用例（M0-16）：多语言枚举统一由字典下发，前端不硬编码选项。
 */
@Injectable()
export class DictService {
  constructor(
    private readonly repo: DictRepository,
    private readonly auditService: AuditService,
  ) {}

  list(): Promise<Array<Dict & { _count: { items: number } }>> {
    return this.repo.findAll();
  }

  async itemsByCode(code: string): Promise<{ dict: Dict; items: DictItem[] }> {
    const dict = await this.repo.findByCode(code);
    if (!dict) throw new BizException(ERRORS.SYS_NOT_FOUND, `dict ${code} not found`);
    return { dict, items: dict.items.filter((item) => item.status === 1) };
  }

  /** 管理查看明细：含停用项，供字典维护页使用（表单下拉请用 itemsByCode） */
  async itemsByDictId(dictId: string): Promise<{ dict: Dict; items: DictItem[] }> {
    const dict = await this.dictOrThrow(dictId);
    const items = await this.repo.findItemsByDictId(dictId);
    return { dict, items };
  }

  async create(dto: CreateDictDto, auth: RequestAuth): Promise<Dict> {
    const exists = await this.repo.findByCode(dto.code);
    if (exists) throw new BizException(ERRORS.SYS_CONFLICT, `dict ${dto.code} exists`);
    const created = await this.repo.create({
      code: dto.code,
      nameZh: dto.nameZh,
      nameVi: dto.nameVi,
      nameEn: dto.nameEn,
      remark: dto.remark,
    });
    await this.audit(auth, 'create', created.id, { code: created.code });
    return created;
  }

  async update(id: string, dto: UpdateDictDto, auth: RequestAuth): Promise<Dict> {
    await this.dictOrThrow(id);
    const updated = await this.repo.update(id, { ...dto });
    await this.audit(auth, 'update', id, dto as unknown as Record<string, unknown>);
    return updated;
  }

  async remove(id: string, auth: RequestAuth): Promise<{ deleted: true }> {
    const dict = await this.dictOrThrow(id);
    if ((await this.repo.countItems(id)) > 0) {
      throw new BizException(ERRORS.SYS_CONFLICT, '字典下仍有明细，先删除明细');
    }
    await this.repo.remove(id);
    await this.audit(auth, 'delete', id, { code: dict.code });
    return { deleted: true };
  }

  async createItem(dto: CreateDictItemDto, auth: RequestAuth): Promise<DictItem> {
    await this.dictOrThrow(dto.dictId);
    const created = await this.repo.createItem({
      dictId: dto.dictId,
      itemKey: dto.itemKey,
      labelZh: dto.labelZh,
      labelVi: dto.labelVi,
      labelEn: dto.labelEn,
      value: dto.value,
      sortOrder: dto.sortOrder ?? 0,
    });
    await this.audit(auth, 'create-item', created.id, { key: created.itemKey });
    return created;
  }

  async updateItem(id: string, dto: UpdateDictItemDto, auth: RequestAuth): Promise<DictItem> {
    const item = await this.repo.findItemById(id);
    if (!item) throw new BizException(ERRORS.SYS_NOT_FOUND, 'dict item not found');
    const updated = await this.repo.updateItem(id, { ...dto });
    await this.audit(auth, 'update-item', id, dto as unknown as Record<string, unknown>);
    return updated;
  }

  async removeItem(id: string, auth: RequestAuth): Promise<{ deleted: true }> {
    const item = await this.repo.findItemById(id);
    if (!item) throw new BizException(ERRORS.SYS_NOT_FOUND, 'dict item not found');
    await this.repo.removeItem(id);
    await this.audit(auth, 'delete-item', id, { key: item.itemKey });
    return { deleted: true };
  }

  private async dictOrThrow(id: string): Promise<Dict> {
    const dict = await this.repo.findById(id);
    if (!dict) throw new BizException(ERRORS.SYS_NOT_FOUND, 'dict not found');
    return dict;
  }

  private audit(
    auth: RequestAuth,
    action: string,
    targetId: string,
    payload: Record<string, unknown>,
  ): Promise<void> {
    return this.auditService.write({
      module: 'dict',
      action,
      targetType: 'dict',
      targetId,
      userId: auth.userId,
      username: auth.username,
      traceId: auth.traceId,
      ip: auth.ip,
      userAgent: auth.userAgent,
      success: true,
      payload,
    });
  }
}
import { Injectable } from '@nestjs/common';
import { ERRORS } from '@em/shared';
import type {
  PageResult,
  TalkAttachmentItem,
  TalkDetail,
  TalkFollowUpItem,
  TalkFollowUpStatus,
  TalkFollowUpSummary,
  TalkListItem,
  TalkSecrecy,
  TalkSummary,
  TalkTypeLabel,
} from '@em/shared';
import { BizException } from '../../common/exceptions/biz.exception';
import { LocalStorageService } from '../../common/storage/local-storage.service';
import type { RequestAuth } from '../../core/context/auth-context';
import { DataScopeService } from '../../core/data-scope/data-scope.service';
import { DictService } from '../dict/dict.service';
import type { CreateTalkDto, TalkQueryDto, UpdateTalkDto } from './dto/talk.dto';
import type {
  CreateFollowUpDto,
  FollowUpQueryDto,
  UpdateFollowUpDto,
} from './dto/talk-follow-up.dto';
import {
  TalkFollowUpRepository,
  type FollowUpFilter,
  type FollowUpRow,
} from './talk-follow-up.repository';
import {
  TalkRepository,
  type TalkDetailRow,
  type TalkListFilter,
  type TalkRow,
  type TalkWriteData,
} from './talk.repository';

/** 附件大小上限（字节）与类型白名单：只收办公文档与图片，挡住可执行文件 */
export const TALK_ATTACHMENT_MAX_SIZE = 10 * 1024 * 1024;
export const TALK_ATTACHMENT_MIME = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/plain',
];

/** 谈话类型字典编码（seed 已建） */
const TALK_TYPE_DICT = 'talk_type';

type EmployeeRef = { dept: { nameZh: string; nameVi: string; nameEn: string | null } | null };

/**
 * 谈话记录用例（M2-01）。
 * 三层校验：功能权限（Controller 的 @RequirePermissions）∩ 数据范围（Repository 强制拼装）∩ 字段规则（下方 masking）。
 * 保密级别规则：
 * - NORMAL / INTERNAL：范围内可见正文与附件；
 * - CONFIDENTIAL：正文与附件只对「有 employee:sensitive:read」或「记录创建人 / 谈话人」开放，
 *   其余账号只能拿到摘要，contentRestricted=true（列表与详情口径一致）。
 */
@Injectable()
export class TalkService {
  constructor(
    private readonly repo: TalkRepository,
    private readonly dictService: DictService,
    private readonly dataScope: DataScopeService,
    private readonly storage: LocalStorageService,
    private readonly followUps: TalkFollowUpRepository,
  ) {}

  async list(auth: RequestAuth, query: TalkQueryDto): Promise<PageResult<TalkListItem>> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const filter = this.toFilter(auth, query);
    const [{ items, total }, typeMap] = await Promise.all([
      this.repo.page(filter, page, pageSize),
      this.talkTypeMap(),
    ]);
    const canSensitive = this.canSensitive(auth);
    return {
      items: items.map((row) => this.toListItem(row, typeMap, canSensitive, auth)),
      total,
      page,
      pageSize,
    };
  }

  async summary(auth: RequestAuth, query: TalkQueryDto): Promise<TalkSummary> {
    const filter = this.toFilter(auth, query);
    const [base, typeMap] = await Promise.all([this.repo.summary(filter), this.talkTypeMap()]);
    return {
      total: base.total,
      monthTotal: base.monthTotal,
      confidential: base.confidential,
      employeeCount: base.employeeCount,
      typeBreakdown: base.byType.map((row) => ({
        ...this.labelOf(row.type, typeMap),
        count: row.count,
      })),
    };
  }

  async detail(auth: RequestAuth, id: string): Promise<TalkDetail> {
    const row = await this.repo.findDetail(id, auth.scope);
    if (!row) throw new BizException(ERRORS.TALK_NOT_FOUND, `talk ${id}`);
    const typeMap = await this.talkTypeMap();
    return this.toDetail(row, typeMap, auth);
  }

  async create(auth: RequestAuth, dto: CreateTalkDto): Promise<TalkDetail> {
    const employee = await this.assertEmployeeInScope(auth, dto.employeeId);
    await this.assertTalkType(dto.type);
    await this.assertParticipants(dto.participants ?? []);

    const data: TalkWriteData = {
      employeeId: employee.id,
      talkAt: this.parseDate(dto.talkAt),
      type: dto.type,
      secrecy: (dto.secrecy ?? 'NORMAL') as TalkSecrecy,
      topic: dto.topic.trim(),
      content: dto.content ?? null,
      talkerId: dto.talkerId ?? auth.userId,
      talkerName: dto.talkerName ?? auth.displayName,
      deptId: employee.deptId,
      participants: this.normalizeParticipants(dto),
    };
    const row = await this.repo.create(data, { userId: auth.userId });
    const typeMap = await this.talkTypeMap();
    return this.toDetail(row, typeMap, auth);
  }

  async update(auth: RequestAuth, id: string, dto: UpdateTalkDto): Promise<TalkDetail> {
    const existing = await this.repo.findDetail(id, auth.scope);
    if (!existing) throw new BizException(ERRORS.TALK_NOT_FOUND, `talk ${id}`);
    this.assertContentAccess(auth, existing);

    const employee = await this.assertEmployeeInScope(auth, dto.employeeId);
    await this.assertTalkType(dto.type);
    await this.assertParticipants(dto.participants ?? []);

    const data: TalkWriteData = {
      employeeId: employee.id,
      talkAt: this.parseDate(dto.talkAt),
      type: dto.type,
      secrecy: (dto.secrecy ?? existing.secrecy) as TalkSecrecy,
      topic: dto.topic.trim(),
      content: dto.content ?? null,
      talkerId: dto.talkerId ?? existing.talkerId,
      talkerName: dto.talkerName ?? existing.talkerName,
      deptId: employee.deptId,
      participants: this.normalizeParticipants(dto),
    };
    const count = await this.repo.update(id, dto.version, data, auth.scope, { userId: auth.userId });
    if (count === 0) {
      // 版本号不一致或已被他人删除：统一提示记录不存在，避免暴露版本号细节
      throw new BizException(
        ERRORS.SYS_CONFLICT,
        `talk ${id} update conflict (version ${dto.version ?? '-'})`,
      );
    }
    const row = await this.repo.findDetail(id, auth.scope);
    if (!row) throw new BizException(ERRORS.TALK_NOT_FOUND, `talk ${id}`);
    const typeMap = await this.talkTypeMap();
    return this.toDetail(row, typeMap, auth);
  }

  async remove(auth: RequestAuth, id: string): Promise<{ ok: true }> {
    const existing = await this.repo.findDetail(id, auth.scope);
    if (!existing) throw new BizException(ERRORS.TALK_NOT_FOUND, `talk ${id}`);
    this.assertContentAccess(auth, existing);
    const count = await this.repo.softDelete(id, auth.scope, { userId: auth.userId });
    if (count === 0) throw new BizException(ERRORS.TALK_NOT_FOUND, `talk ${id}`);
    return { ok: true };
  }

  // ---------- 附件 ----------

  async uploadAttachment(
    auth: RequestAuth,
    talkId: string,
    file: { buffer: Buffer; originalname: string; mimetype: string; size: number } | undefined,
  ): Promise<TalkAttachmentItem> {
    if (!file) throw new BizException(ERRORS.SYS_VALIDATION_FAILED, 'file missing');
    if (file.size > TALK_ATTACHMENT_MAX_SIZE) {
      throw new BizException(ERRORS.SYS_VALIDATION_FAILED, `file too large: ${file.size}`);
    }
    if (!TALK_ATTACHMENT_MIME.includes(file.mimetype)) {
      throw new BizException(ERRORS.SYS_VALIDATION_FAILED, `mime not allowed: ${file.mimetype}`);
    }
    const talk = await this.repo.findDetail(talkId, auth.scope);
    if (!talk) throw new BizException(ERRORS.TALK_NOT_FOUND, `talk ${talkId}`);
    this.assertContentAccess(auth, talk);

    const stored = await this.storage.put(file.buffer, file.originalname, file.mimetype, 'talk');
    const fileObject = await this.repo.createFileObject({ ...stored, uploadedBy: auth.userId });
    const attachment = await this.repo.createAttachment({
      talkId,
      fileId: fileObject.id,
      objectKey: stored.objectKey,
      fileName: stored.originalName,
      mimeType: stored.mimeType,
      size: stored.size,
      uploadedBy: auth.userId,
    });
    return this.toAttachment(attachment);
  }

  /** 下载：先校验记录在范围内、再校验保密级别，最后读磁盘 */
  async downloadAttachment(
    auth: RequestAuth,
    talkId: string,
    attachmentId: string,
  ): Promise<{ fileName: string; mimeType: string; buffer: Buffer }> {
    const talk = await this.repo.findDetail(talkId, auth.scope);
    if (!talk) throw new BizException(ERRORS.TALK_NOT_FOUND, `talk ${talkId}`);
    this.assertContentAccess(auth, talk);
    const attachment = await this.repo.findAttachment(talkId, attachmentId);
    if (!attachment) throw new BizException(ERRORS.TALK_ATTACHMENT_NOT_FOUND, `attachment ${attachmentId}`);
    const buffer = await this.storage.read(attachment.objectKey);
    return {
      fileName: attachment.fileName,
      mimeType: attachment.mimeType ?? 'application/octet-stream',
      buffer,
    };
  }

  async removeAttachment(
    auth: RequestAuth,
    talkId: string,
    attachmentId: string,
  ): Promise<{ ok: true }> {
    const talk = await this.repo.findDetail(talkId, auth.scope);
    if (!talk) throw new BizException(ERRORS.TALK_NOT_FOUND, `talk ${talkId}`);
    this.assertContentAccess(auth, talk);
    const attachment = await this.repo.findAttachment(talkId, attachmentId);
    if (!attachment) throw new BizException(ERRORS.TALK_ATTACHMENT_NOT_FOUND, `attachment ${attachmentId}`);
    await this.repo.deleteAttachment(attachment.id);
    await this.storage.remove(attachment.objectKey);
    return { ok: true };
  }

  // ---------- 跟进事项（M2-02） ----------

  /** 某条谈话记录下的跟进事项（详情抽屉） */
  async listFollowUpsByTalk(auth: RequestAuth, talkId: string): Promise<TalkFollowUpItem[]> {
    const talk = await this.repo.findDetail(talkId, auth.scope);
    if (!talk) throw new BizException(ERRORS.TALK_NOT_FOUND, `talk ${talkId}`);
    // 机密谈话的跟进事项与正文同口径：无内容权限者不可见
    this.assertContentAccess(auth, talk);
    const filter = this.followUpFilter(auth, { talkId });
    const rows = await this.followUps.findManyByTalk(talkId, filter);
    return rows.map((row) => this.toFollowUpItem(row, filter.today));
  }

  /** 跟进待办分页列表（跨谈话记录，可筛状态 / 逾期 / 责任人） */
  async listFollowUps(
    auth: RequestAuth,
    query: FollowUpQueryDto,
  ): Promise<PageResult<TalkFollowUpItem>> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const filter = this.followUpFilter(auth, query);
    const { items, total } = await this.followUps.list(filter, page, pageSize);
    return {
      items: items.map((row) => this.toFollowUpItem(row, filter.today)),
      total,
      page,
      pageSize,
    };
  }

  /** 跟进待办统计：与列表同 where，随筛选条件联动 */
  async followUpSummary(auth: RequestAuth, query: FollowUpQueryDto): Promise<TalkFollowUpSummary> {
    const filter = this.followUpFilter(auth, query);
    return this.followUps.summary(filter);
  }

  async createFollowUp(
    auth: RequestAuth,
    talkId: string,
    dto: CreateFollowUpDto,
  ): Promise<TalkFollowUpItem> {
    const talk = await this.repo.findDetail(talkId, auth.scope);
    if (!talk) throw new BizException(ERRORS.TALK_NOT_FOUND, `talk ${talkId}`);
    this.assertContentAccess(auth, talk);

    const owner = dto.ownerId ? await this.assertFollowUpOwner(auth, dto.ownerId) : null;
    const status: TalkFollowUpStatus = dto.status ?? 'PENDING';
    const row = await this.followUps.create(
      talkId,
      {
        title: dto.title.trim(),
        ownerId: owner?.id ?? null,
        ownerName: owner?.displayName ?? null,
        dueDate: this.parseDate(dto.dueDate),
        status,
        doneAt: status === 'DONE' ? new Date() : null,
        remark: dto.remark?.trim() || null,
      },
      { userId: auth.userId },
    );
    return this.toFollowUpItem(row, this.todayUtc());
  }

  async updateFollowUp(
    auth: RequestAuth,
    talkId: string,
    id: string,
    dto: UpdateFollowUpDto,
  ): Promise<TalkFollowUpItem> {
    const filter = this.followUpFilter(auth, { talkId });
    const existing = await this.followUps.findOne(talkId, id, filter);
    if (!existing) throw new BizException(ERRORS.TALK_FOLLOW_UP_NOT_FOUND, `follow-up ${id}`);
    // 机密谈话遮蔽已在 findOne 的 where 里生效，这里再兜一层内容权限
    this.assertContentAccess(auth, existing.talk);

    const owner =
      dto.ownerId === undefined
        ? existing.ownerId
          ? {
              id: existing.ownerId,
              displayName: existing.owner?.displayName ?? existing.ownerName ?? '',
            }
          : null
        : dto.ownerId
          ? await this.assertFollowUpOwner(auth, dto.ownerId)
          : null;

    const status: TalkFollowUpStatus = dto.status ?? (existing.status as TalkFollowUpStatus);
    const doneAt = status === 'DONE' ? existing.doneAt ?? new Date() : null;

    const count = await this.followUps.update(
      talkId,
      id,
      dto.version,
      {
        title: dto.title?.trim() ?? existing.title,
        ownerId: owner?.id ?? null,
        ownerName: owner?.displayName || null,
        dueDate: dto.dueDate ? this.parseDate(dto.dueDate) : existing.dueDate,
        status,
        doneAt,
        remark: dto.remark === undefined ? existing.remark : dto.remark.trim() || null,
      },
      filter,
      { userId: auth.userId },
    );
    if (count === 0) {
      throw new BizException(
        ERRORS.SYS_CONFLICT,
        `follow-up ${id} update conflict (version ${dto.version})`,
      );
    }
    const row = await this.followUps.findOne(talkId, id, filter);
    if (!row) throw new BizException(ERRORS.TALK_FOLLOW_UP_NOT_FOUND, `follow-up ${id}`);
    return this.toFollowUpItem(row, this.todayUtc());
  }

  async deleteFollowUp(auth: RequestAuth, talkId: string, id: string): Promise<{ ok: true }> {
    const filter = this.followUpFilter(auth, { talkId });
    const existing = await this.followUps.findOne(talkId, id, filter);
    if (!existing) throw new BizException(ERRORS.TALK_FOLLOW_UP_NOT_FOUND, `follow-up ${id}`);
    this.assertContentAccess(auth, existing.talk);
    const count = await this.followUps.softDelete(talkId, id, filter, { userId: auth.userId });
    if (count === 0) throw new BizException(ERRORS.TALK_FOLLOW_UP_NOT_FOUND, `follow-up ${id}`);
    return { ok: true };
  }

  // ---------- 内部 ----------

  private toFilter(auth: RequestAuth, query: TalkQueryDto): TalkListFilter {
    return {
      employeeId: query.employeeId,
      deptId: query.deptId,
      type: query.type,
      secrecy: query.secrecy,
      from: query.from ? this.parseDate(query.from) : undefined,
      // 截止日含当天：用当日 23:59:59.999
      to: query.to ? new Date(this.parseDate(query.to).getTime() + 86_399_999) : undefined,
      keyword: query.keyword?.trim() || undefined,
      scope: auth.scope,
    };
  }

  private async talkTypeMap(): Promise<Map<string, TalkTypeLabel>> {
    const { items } = await this.dictService.itemsByCode(TALK_TYPE_DICT);
    return new Map(
      items.map((item) => [
        item.itemKey,
        {
          type: item.itemKey,
          typeLabelZh: item.labelZh,
          typeLabelVi: item.labelVi,
          typeLabelEn: item.labelEn ?? null,
        },
      ]),
    );
  }

  private labelOf(type: string, map: Map<string, TalkTypeLabel>): TalkTypeLabel {
    return (
      map.get(type) ?? {
        type,
        typeLabelZh: type,
        typeLabelVi: type,
        typeLabelEn: type,
      }
    );
  }

  /** 机密记录：有敏感字段权限，或是创建人 / 谈话人 */
  private canSensitive(auth: RequestAuth): boolean {
    return auth.permissions.includes('employee:sensitive:read');
  }

  private canSeeContent(
    auth: RequestAuth,
    canSensitive: boolean,
    row: { secrecy: string; createdBy: string | null; talkerId: string | null },
  ): boolean {
    if (row.secrecy !== 'CONFIDENTIAL') return true;
    if (canSensitive) return true;
    return row.createdBy === auth.userId || row.talkerId === auth.userId;
  }

  private assertContentAccess(
    auth: RequestAuth,
    row: { id: string; secrecy: string; createdBy: string | null; talkerId: string | null },
  ): void {
    if (!this.canSeeContent(auth, this.canSensitive(auth), row)) {
      throw new BizException(ERRORS.TALK_CONTENT_RESTRICTED, `talk ${row.id} confidential`);
    }
  }

  private toListItem(
    row: TalkRow,
    typeMap: Map<string, TalkTypeLabel>,
    canSensitive: boolean,
    auth: RequestAuth,
  ): TalkListItem {
    const employee = row.employee as TalkRow['employee'] & EmployeeRef;
    return {
      ...this.labelOf(row.type, typeMap),
      id: row.id,
      employeeId: row.employeeId,
      employeeNo: employee?.employeeNo ?? '',
      employeeName: employee?.displayName ?? '',
      deptId: row.deptId ?? employee?.deptId ?? null,
      deptNameZh: employee?.dept?.nameZh ?? null,
      deptNameVi: employee?.dept?.nameVi ?? null,
      talkAt: this.formatDate(row.talkAt),
      secrecy: row.secrecy as TalkSecrecy,
      topic: row.topic,
      talkerName: row.talkerName,
      participantCount: row._count?.participants ?? 0,
      attachmentCount: row._count?.attachments ?? 0,
      contentRestricted: !this.canSeeContent(auth, canSensitive, row),
      version: row.version,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private toDetail(
    row: TalkDetailRow,
    typeMap: Map<string, TalkTypeLabel>,
    auth: RequestAuth,
  ): TalkDetail {
    const canSensitive = this.canSensitive(auth);
    const allowed = this.canSeeContent(auth, canSensitive, row);
    const listItem = this.toListItem(
      {
        ...row,
        _count: {
          participants: row.participants.length,
          attachments: row.attachments.length,
        },
      } as TalkRow,
      typeMap,
      canSensitive,
      auth,
    );
    return {
      ...listItem,
      content: allowed ? row.content : null,
      talkerId: row.talkerId,
      participants: row.participants.map((p) => ({
        id: p.id,
        role: p.role as TalkDetail['participants'][number]['role'],
        name: p.name,
        employeeId: p.employeeId,
        userId: p.userId,
        sortOrder: p.sortOrder,
      })),
      attachments: allowed ? row.attachments.map((a) => this.toAttachment(a)) : [],
    };
  }

  private toAttachment(row: {
    id: string;
    fileName: string;
    mimeType: string | null;
    size: number;
    createdAt: Date;
  }): TalkAttachmentItem {
    return {
      id: row.id,
      fileName: row.fileName,
      mimeType: row.mimeType,
      size: row.size,
      uploadedAt: row.createdAt.toISOString(),
    };
  }

  private normalizeParticipants(dto: CreateTalkDto): TalkWriteData['participants'] {
    return (dto.participants ?? []).map((p, index) => ({
      role: p.role,
      name: p.name.trim(),
      employeeId: p.employeeId ?? null,
      userId: p.userId ?? null,
      sortOrder: p.sortOrder ?? index,
    }));
  }

  private async assertEmployeeInScope(auth: RequestAuth, employeeId: string) {
    const employee = await this.repo.findEmployee(employeeId);
    if (!employee || !this.dataScope.canAccessEmployee(auth.scope, employee.id, employee.deptId)) {
      throw new BizException(ERRORS.EMP_NOT_FOUND, `employee ${employeeId}`);
    }
    return employee;
  }

  private async assertTalkType(type: string): Promise<void> {
    const map = await this.talkTypeMap();
    if (!map.has(type)) {
      throw new BizException(ERRORS.SYS_VALIDATION_FAILED, `unknown talk type: ${type}`);
    }
  }

  /** 参与人姓名必填且不重复（同名多行没有业务意义） */
  private async assertParticipants(
    participants: Array<{ name: string; employeeId?: string }>,
  ): Promise<void> {
    const names = participants.map((p) => p.name.trim()).filter(Boolean);
    if (names.length !== participants.length) {
      throw new BizException(ERRORS.SYS_VALIDATION_FAILED, 'participant name required');
    }
    if (new Set(names).size !== names.length) {
      throw new BizException(ERRORS.SYS_VALIDATION_FAILED, 'duplicated participant name');
    }
  }

  /** YYYY-MM-DD → UTC 零点（业务日期只到日精度，避免时区偏移一天） */
  private parseDate(value: string): Date {
    return new Date(`${value}T00:00:00.000Z`);
  }

  private formatDate(value: Date | null): string {
    return value ? value.toISOString().slice(0, 10) : '';
  }

  /** 跟进事项：把查询参数与账号上下文收成一个仓储 filter（逾期以 UTC 当天零点为界） */
  private followUpFilter(
    auth: RequestAuth,
    query: Partial<FollowUpQueryDto> & { talkId?: string },
  ): FollowUpFilter {
    return {
      talkId: query.talkId,
      employeeId: query.employeeId,
      ownerId: query.ownerId,
      status: query.status,
      overdue: query.overdue,
      dueFrom: query.dueFrom ? this.parseDate(query.dueFrom) : undefined,
      dueTo: query.dueTo ? new Date(this.parseDate(query.dueTo).getTime() + 86_399_999) : undefined,
      keyword: query.keyword?.trim() || undefined,
      today: this.todayUtc(),
      scope: auth.scope,
      viewer: { userId: auth.userId, canSensitive: this.canSensitive(auth) },
    };
  }

  /** 服务器当天零点（UTC 日精度），逾期与剩余天数全部以它为基准 */
  private todayUtc(): Date {
    const now = new Date();
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  }

  private toFollowUpItem(row: FollowUpRow, today: Date): TalkFollowUpItem {
    const employee = row.talk.employee;
    const diffDays = Math.round((row.dueDate.getTime() - today.getTime()) / 86_400_000);
    return {
      id: row.id,
      talkId: row.talkId,
      talkTopic: row.talk.topic,
      talkAt: this.formatDate(row.talk.talkAt),
      employeeId: row.talk.employeeId,
      employeeNo: employee?.employeeNo ?? '',
      employeeName: employee?.displayName ?? '',
      deptId: row.talk.deptId ?? employee?.deptId ?? null,
      deptNameZh: employee?.dept?.nameZh ?? null,
      deptNameVi: employee?.dept?.nameVi ?? null,
      title: row.title,
      ownerId: row.ownerId,
      ownerNo: row.owner?.employeeNo ?? null,
      ownerName: row.owner?.displayName ?? row.ownerName,
      dueDate: this.formatDate(row.dueDate),
      status: row.status as TalkFollowUpStatus,
      doneAt: row.doneAt ? row.doneAt.toISOString() : null,
      remark: row.remark,
      overdueDays: row.status === 'PENDING' && diffDays < 0 ? -diffDays : 0,
      daysLeft: diffDays,
      version: row.version,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  /** 责任人必须是数据范围内员工；前端只能传 employeeId，范围由后端拼装 */
  private async assertFollowUpOwner(
    auth: RequestAuth,
    employeeId: string,
  ): Promise<{ id: string; displayName: string }> {
    const employee = await this.repo.findEmployee(employeeId);
    if (!employee || !this.dataScope.canAccessEmployee(auth.scope, employee.id, employee.deptId)) {
      throw new BizException(ERRORS.EMP_NOT_FOUND, `owner ${employeeId}`);
    }
    return { id: employee.id, displayName: employee.displayName };
  }
}
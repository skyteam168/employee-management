import { Injectable } from '@nestjs/common';
import type { Employee, Prisma } from '@prisma/client';
import ExcelJS from 'exceljs';
import {
  ERRORS,
  hasPermission,
  normalizeDictCode,
  type EmployeeDetail,
  type EmployeeImportResult,
  type EmployeeImportRowError,
  type EmployeeType,
  type EmploymentStatus,
  type Gender,
  type PageResult,
} from '@em/shared';
import { BizException } from '../../common/exceptions/biz.exception';
import { encryptField, decryptField } from '../../common/utils/crypto.util';
import { maskIdCard, normalizeVietnamese } from '../../common/utils/text.util';
import { AuditService } from '../../core/audit/audit.service';
import { AccessService } from '../../core/access/access.service';
import { DataScopeService } from '../../core/data-scope/data-scope.service';
import { FieldMaskService } from '../../core/field-mask/field-mask.service';
import { PERM } from '../../core/permissions';
import type { RequestAuth } from '../../core/context/auth-context';
import { DeptService } from '../dept/dept.service';
import { EmployeePhotoService } from './employee-photo.service';
import { EmployeeRepository, type EmployeeListFilter } from './employee.repository';
import type { CreateEmployeeDto, EmployeeQueryDto, UpdateEmployeeDto } from './dto/employee.dto';
import {
  buildEmployeeImportTemplate,
  parseEmployeeSheet,
  type ParsedImportRow,
} from './employee-import';

/** 单次导入行数上限（防超大文件拖垮进程） */
const IMPORT_MAX_ROWS = 1000;

/**
 * M6-28：国籍 / 婚姻状况 / 班次落库前统一成字典 code（「已婚」「Married」「Đã kết hôn」→ MARRIED）。
 * - 未传（undefined / null）保持 undefined，留给调用方决定是否写 null；
 * - 空串保留空串，维持原有「传空串即清空」语义；
 * - 认不出的历史写法原样返回，不丢数据。
 */
function dictText(code: string, raw?: string | null): string | undefined {
  if (raw === undefined || raw === null) return undefined;
  return normalizeDictCode(code, raw) ?? '';
}

/** 导入时的性别/类型/状态文本 -> 枚举（中/越/英都认，留空取默认值） */
const GENDER_INPUT: Record<string, Gender> = {
  '男': 'MALE',
  male: 'MALE',
  nam: 'MALE',
  '女': 'FEMALE',
  female: 'FEMALE',
  'nữ': 'FEMALE',
  nu: 'FEMALE',
  '未知': 'UNKNOWN',
  unknown: 'UNKNOWN',
};
const TYPE_INPUT: Record<string, EmployeeType> = {
  '员工': 'STAFF',
  staff: 'STAFF',
  'nhân viên': 'STAFF',
  nhanvien: 'STAFF',
  '干部': 'CADRE',
  cadre: 'CADRE',
  'cán bộ': 'CADRE',
  canbo: 'CADRE',
};
const STATUS_INPUT: Record<string, EmploymentStatus> = {
  '试用': 'PROBATION',
  probation: 'PROBATION',
  'thử việc': 'PROBATION',
  '在职': 'ACTIVE',
  active: 'ACTIVE',
  'đang làm': 'ACTIVE',
  '停职': 'SUSPENDED',
  suspended: 'SUSPENDED',
  '离职': 'RESIGNED',
  resigned: 'RESIGNED',
  'đã nghỉ': 'RESIGNED',
};

function pickEnum<T>(map: Record<string, T>, text: string | undefined, fallback: T): T {
  const key = (text ?? '').trim().toLowerCase();
  if (!key) return fallback;
  return map[key] ?? fallback;
}

/** 导入日期校验：只接受 YYYY-MM-DD，且必须是真实存在的日期 */
function assertDate(value: string, label: string): void {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(new Date(value).getTime())) {
    throw new BizException(ERRORS.SYS_VALIDATION_FAILED, `${label}格式错误：${value}`);
  }
}

function optionalDate(value: string | undefined, label: string): string | undefined {
  const text = (value ?? '').trim();
  if (!text) return undefined;
  assertDate(text, label);
  return text;
}

const GENDER_LABEL: Record<string, string> = { MALE: '男', FEMALE: '女', UNKNOWN: '未知' };
const TYPE_LABEL: Record<string, string> = { STAFF: '员工', CADRE: '干部' };
const STATUS_LABEL: Record<string, string> = {
  PROBATION: '试用',
  ACTIVE: '在职',
  SUSPENDED: '停职',
  RESIGNED: '离职',
};

type EmployeeWithDept = Employee & {
  dept: { id: string; nameZh: string; nameVi: string; nameEn: string | null; type: string } | null;
};

/** 导入行里的组织 -> Dept（按 车间/部门/班组 三级精确匹配，下级必须挂在上级下） */
@Injectable()
export class EmployeeService {
  constructor(
    private readonly repo: EmployeeRepository,
    private readonly deptService: DeptService,
    private readonly dataScope: DataScopeService,
    private readonly fieldMask: FieldMaskService,
    private readonly auditService: AuditService,
    private readonly photoService: EmployeePhotoService,
    private readonly accessService: AccessService,
  ) {}

  async list(query: EmployeeQueryDto, auth: RequestAuth): Promise<PageResult<EmployeeDetail>> {
    // 选中车间/部门时取其整棵子树（员工实际挂在班组上，精确匹配会查不到人）
    const deptIdIn = query.deptId ? await this.collectDeptSubtree(query.deptId, auth) : undefined;
    const filter: EmployeeListFilter = {
      keyword: query.keyword,
      deptIdIn,
      workshopId: query.workshopId,
      employmentStatus: query.employmentStatus,
      employeeType: query.employeeType,
      scope: auth.scope,
    };
    const page = query.page ?? 1;
    const pageSize = Math.min(query.pageSize ?? 20, 200);
    const { items, total } = await this.repo.findPage(filter, page, pageSize);

    const names = await this.repo.findDeptNames(
      [...new Set(items.flatMap((i) => [i.workshopId, i.departmentId, i.teamId]).filter(Boolean))] as string[],
    );
    const nameMap = new Map(names.map((n) => [n.id, n]));
    const canSensitive = this.fieldMask.canViewSensitive(auth);

    return {
      items: items.map((item) => this.toDetail(item, nameMap, canSensitive)),
      total,
      page,
      pageSize,
    };
  }

  /** 组织子树 id 集合（只在本账号可见组织内展开，越权自然为空） */
  private async collectDeptSubtree(rootId: string, auth: RequestAuth): Promise<string[]> {
    const depts = await this.deptService.flat(auth);
    if (!depts.some((d) => d.id === rootId)) return [];
    const children = new Map<string, string[]>();
    for (const dept of depts) {
      if (!dept.parentId) continue;
      const list = children.get(dept.parentId) ?? [];
      list.push(dept.id);
      children.set(dept.parentId, list);
    }
    const result: string[] = [];
    const queue = [rootId];
    while (queue.length > 0) {
      const current = queue.shift() as string;
      result.push(current);
      queue.push(...(children.get(current) ?? []));
    }
    return result;
  }

  async detail(id: string, auth: RequestAuth): Promise<EmployeeDetail> {
    const employee = await this.repo.findById(id);
    if (!employee) throw new BizException(ERRORS.EMP_NOT_FOUND);
    if (!this.dataScope.canAccessEmployee(auth.scope, employee.id, employee.deptId)) {
      throw new BizException(ERRORS.AUTH_FORBIDDEN, 'employee out of data scope');
    }

    const names = await this.repo.findDeptNames(
      [employee.workshopId, employee.departmentId, employee.teamId].filter(Boolean) as string[],
    );
    const canSensitive = this.fieldMask.canViewSensitive(auth);
    const detail = this.toDetail(employee, new Map(names.map((n) => [n.id, n])), canSensitive);

    if (canSensitive && employee.idCardNo) {
      await this.auditService.write({
        module: 'employee',
        action: 'read-sensitive',
        targetType: 'employee',
        targetId: id,
        userId: auth.userId,
        username: auth.username,
        traceId: auth.traceId,
        ip: auth.ip,
        userAgent: auth.userAgent,
        success: true,
        payload: { fields: ['idCardNo'] },
      });
      detail.idCardNo = decryptField(employee.idCardNo);
    }
    return detail;
  }

  async create(dto: CreateEmployeeDto, auth: RequestAuth): Promise<EmployeeDetail> {
    if (!this.dataScope.canAccessDept(auth.scope, dto.deptId)) {
      throw new BizException(ERRORS.AUTH_FORBIDDEN, 'dept out of data scope');
    }
    if (await this.repo.findByEmployeeNo(dto.employeeNo)) {
      throw new BizException(ERRORS.EMP_NO_DUPLICATED);
    }

    const lineage = await this.deptService.resolveLineage(dto.deptId);
    const data = this.buildCreateData(dto, lineage, auth);

    const created = await this.repo.create(data);
    await this.writeAudit(auth, 'create', created.id, {
      employeeNo: created.employeeNo,
      deptId: created.deptId,
    });
    return this.detail(created.id, auth);
  }

  /** 新增/导入共用的落库字段拼装（身份证加密、越南名去声调、组织冗余列） */
  private buildCreateData(
    dto: CreateEmployeeDto,
    lineage: { workshopId: string | null; departmentId: string | null; teamId: string | null },
    auth: RequestAuth,
  ): Prisma.EmployeeUncheckedCreateInput {
    return {
      employeeNo: dto.employeeNo,
      nameZh: dto.nameZh ?? null,
      nameVi: dto.nameVi,
      nameEn: dto.nameEn ?? null,
      nameViNormalized: normalizeVietnamese(dto.nameVi),
      displayName: dto.nameZh || dto.nameVi,
      gender: dto.gender,
      birthDate: dto.birthDate ? new Date(dto.birthDate) : null,
      nationality: dictText('nationality', dto.nationality) ?? null,
      idCardNo: dto.idCardNo ? encryptField(dto.idCardNo) : null,
      idCardNoMask: dto.idCardNo ? maskIdCard(dto.idCardNo) : null,
      idIssueDate: dto.idIssueDate ? new Date(dto.idIssueDate) : null,
      idIssuePlace: dto.idIssuePlace ?? null,
      maritalStatus: dictText('marital_status', dto.maritalStatus) ?? null,
      deptId: dto.deptId,
      workshopId: lineage.workshopId,
      departmentId: lineage.departmentId,
      teamId: lineage.teamId,
      positionId: dto.positionId ?? null,
      positionName: dto.positionName ?? null,
      employeeType: dto.employeeType,
      employmentStatus: dto.employmentStatus,
      hireDate: new Date(dto.hireDate),
      leaveDate: dto.leaveDate ? new Date(dto.leaveDate) : null,
      resignReason: dto.resignReason ?? null,
      currentTask: dto.currentTask ?? null,
      currentStation: dto.currentStation ?? null,
      currentShift: dictText('shift', dto.currentShift) ?? null,
      phone: dto.phone ?? null,
      mobile: dto.mobile ?? null,
      email: dto.email ?? null,
      homeAddress: dto.homeAddress ?? null,
      permanentAddress: dto.permanentAddress ?? null,
      hobbies: dto.hobbies ?? null,
      habits: dto.habits ?? null,
      note: dto.note ?? null,
      photoFileId: dto.photoFileId ?? null,
      createdBy: auth.userId,
      updatedBy: auth.userId,
    };
  }

  async update(id: string, dto: UpdateEmployeeDto, auth: RequestAuth): Promise<EmployeeDetail> {
    const current = await this.repo.findById(id);
    if (!current) throw new BizException(ERRORS.EMP_NOT_FOUND);
    if (!this.dataScope.canAccessEmployee(auth.scope, current.id, current.deptId)) {
      throw new BizException(ERRORS.AUTH_FORBIDDEN, 'employee out of data scope');
    }

    const data: Prisma.EmployeeUncheckedUpdateInput = { updatedBy: auth.userId };
    const assignText = <K extends keyof Prisma.EmployeeUncheckedUpdateInput>(
      key: K,
      value: string | undefined,
    ): void => {
      if (value !== undefined) data[key] = value as Prisma.EmployeeUncheckedUpdateInput[K];
    };

    assignText('nameZh', dto.nameZh);
    assignText('nameEn', dto.nameEn);
    assignText('nationality', dictText('nationality', dto.nationality));
    assignText('idIssuePlace', dto.idIssuePlace);
    assignText('maritalStatus', dictText('marital_status', dto.maritalStatus));
    assignText('positionName', dto.positionName);
    assignText('resignReason', dto.resignReason);
    assignText('currentTask', dto.currentTask);
    assignText('currentStation', dto.currentStation);
    assignText('currentShift', dictText('shift', dto.currentShift));
    assignText('phone', dto.phone);
    assignText('mobile', dto.mobile);
    assignText('email', dto.email);
    assignText('homeAddress', dto.homeAddress);
    assignText('permanentAddress', dto.permanentAddress);
    assignText('hobbies', dto.hobbies);
    assignText('habits', dto.habits);
    assignText('note', dto.note);

    if (dto.nameVi !== undefined) {
      data.nameVi = dto.nameVi;
      data.nameViNormalized = normalizeVietnamese(dto.nameVi);
      data.displayName = (dto.nameZh ?? current.nameZh) || dto.nameVi;
    } else if (dto.nameZh !== undefined) {
      data.displayName = dto.nameZh || current.nameVi;
    }

    if (dto.gender !== undefined) data.gender = dto.gender;
    if (dto.employeeType !== undefined) data.employeeType = dto.employeeType;
    if (dto.employmentStatus !== undefined) data.employmentStatus = dto.employmentStatus;
    if (dto.positionId !== undefined) data.positionId = dto.positionId;
    if (dto.photoFileId !== undefined) data.photoFileId = dto.photoFileId;
    // 照片换了或清空时，旧文件在更新成功后再清理（失败只记日志，不影响保存）
    const replacedPhotoId =
      dto.photoFileId !== undefined && current.photoFileId !== dto.photoFileId
        ? current.photoFileId
        : null;
    if (dto.birthDate !== undefined) data.birthDate = new Date(dto.birthDate);
    if (dto.hireDate !== undefined) data.hireDate = new Date(dto.hireDate);
    if (dto.leaveDate !== undefined) data.leaveDate = new Date(dto.leaveDate);
    if (dto.idIssueDate !== undefined) data.idIssueDate = new Date(dto.idIssueDate);

    if (dto.idCardNo !== undefined) {
      data.idCardNo = dto.idCardNo ? encryptField(dto.idCardNo) : null;
      data.idCardNoMask = dto.idCardNo ? maskIdCard(dto.idCardNo) : null;
    }

    if (dto.deptId !== undefined && dto.deptId !== current.deptId) {
      if (!this.dataScope.canAccessDept(auth.scope, dto.deptId)) {
        throw new BizException(ERRORS.AUTH_FORBIDDEN, 'target dept out of data scope');
      }
      const lineage = await this.deptService.resolveLineage(dto.deptId);
      data.deptId = dto.deptId;
      data.workshopId = lineage.workshopId;
      data.departmentId = lineage.departmentId;
      data.teamId = lineage.teamId;
    }

    if (dto.version !== undefined && dto.version !== current.version) {
      throw new BizException(ERRORS.SYS_CONFLICT, `employee version mismatch: ${current.version}`);
    }

    if (dto.version !== undefined) {
      const affected = await this.repo.updateWithVersion(id, dto.version, data);
      if (affected === 0) throw new BizException(ERRORS.SYS_CONFLICT, 'employee changed by others');
    } else {
      await this.repo.update(id, { ...data, version: { increment: 1 } });
    }

    // M6-30-5：员工转为离职时，repository 已在同一事务里把关联账号置 status=0 并递增令牌版本；
    // 这里清掉该账号 60s 的权限缓存，让下一条请求立即解析不到身份（返回 401）。
    if (data.employmentStatus === 'RESIGNED') {
      for (const userId of await this.repo.findUserIdsByEmployeeId(id)) {
        this.accessService.invalidate(userId);
      }
    }

    if (replacedPhotoId) await this.photoService.removeFile(replacedPhotoId);

    await this.writeAudit(auth, 'update', id, { fields: Object.keys(data) });
    return this.detail(id, auth);
  }

  async remove(id: string, auth: RequestAuth): Promise<{ deleted: true }> {
    const current = await this.repo.findById(id);
    if (!current) throw new BizException(ERRORS.EMP_NOT_FOUND);
    if (!this.dataScope.canAccessEmployee(auth.scope, current.id, current.deptId)) {
      throw new BizException(ERRORS.AUTH_FORBIDDEN, 'employee out of data scope');
    }
    await this.repo.softDelete(id);
    await this.writeAudit(auth, 'delete', id, { employeeNo: current.employeeNo });
    return { deleted: true };
  }

  /** 导出 Excel（M0-17）：非敏感权限者导出的手机号/住址为掩码值 */
  async export(
    query: EmployeeQueryDto,
    auth: RequestAuth,
  ): Promise<{ buffer: ExcelJS.Buffer; filename: string }> {
    if (!hasPermission(auth.permissions, PERM.EMPLOYEE_EXPORT)) {
      throw new BizException(ERRORS.AUTH_FORBIDDEN);
    }
    const canSensitive = this.fieldMask.canViewSensitive(auth);
    const deptIdIn = query.deptId ? await this.collectDeptSubtree(query.deptId, auth) : undefined;
    const rows = await this.repo.findForExport({
      keyword: query.keyword,
      deptIdIn,
      workshopId: query.workshopId,
      employmentStatus: query.employmentStatus,
      employeeType: query.employeeType,
      scope: auth.scope,
    });

    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'FlyknitBuddy';
    const sheet = workbook.addWorksheet('员工花名册');
    sheet.columns = [
      { header: '工号', key: 'employeeNo', width: 14 },
      { header: '中文姓名', key: 'nameZh', width: 16 },
      { header: '越南姓名', key: 'nameVi', width: 22 },
      { header: '性别', key: 'gender', width: 8 },
      { header: '出生日期', key: 'birthDate', width: 13 },
      { header: '车间', key: 'workshop', width: 18 },
      { header: '部门', key: 'department', width: 18 },
      { header: '班组', key: 'team', width: 18 },
      { header: '职位', key: 'positionName', width: 16 },
      { header: '员工/干部', key: 'employeeType', width: 10 },
      { header: '在职状态', key: 'employmentStatus', width: 10 },
      { header: '入厂日期', key: 'hireDate', width: 13 },
      { header: '离职日期', key: 'leaveDate', width: 13 },
      { header: '目前做什么', key: 'currentTask', width: 24 },
      { header: '手机号', key: 'mobile', width: 16 },
      { header: '电话', key: 'phone', width: 16 },
      { header: '邮箱', key: 'email', width: 24 },
      { header: '家庭住址', key: 'homeAddress', width: 30 },
      { header: '身份证号', key: 'idCardNoMask', width: 20 },
      { header: '兴趣爱好', key: 'hobbies', width: 24 },
      { header: '习惯', key: 'habits', width: 24 },
    ];
    sheet.getRow(1).font = { bold: true };

    const nameIds = [
      ...new Set(rows.flatMap((r) => [r.workshopId, r.departmentId, r.teamId]).filter(Boolean)),
    ] as string[];
    const nameMap = new Map((await this.repo.findDeptNames(nameIds)).map((n) => [n.id, n]));
    const canSeePhones = canSensitive;

    for (const row of rows) {
      const masked = this.fieldMask.maskEmployee(
        { phone: row.phone, mobile: row.mobile, homeAddress: row.homeAddress },
        canSeePhones,
      );
      sheet.addRow({
        employeeNo: row.employeeNo,
        nameZh: row.nameZh ?? '',
        nameVi: row.nameVi,
        gender: GENDER_LABEL[row.gender] ?? row.gender,
        birthDate: this.formatDate(row.birthDate),
        workshop: row.workshopId ? (nameMap.get(row.workshopId)?.nameZh ?? '') : '',
        department: row.departmentId ? (nameMap.get(row.departmentId)?.nameZh ?? '') : '',
        team: row.teamId ? (nameMap.get(row.teamId)?.nameZh ?? '') : '',
        positionName: row.positionName ?? '',
        employeeType: TYPE_LABEL[row.employeeType] ?? row.employeeType,
        employmentStatus: STATUS_LABEL[row.employmentStatus] ?? row.employmentStatus,
        hireDate: this.formatDate(row.hireDate),
        leaveDate: this.formatDate(row.leaveDate),
        currentTask: row.currentTask ?? '',
        mobile: masked.mobile ?? '',
        phone: masked.phone ?? '',
        email: row.email ?? '',
        homeAddress: masked.homeAddress ?? '',
        idCardNoMask: row.idCardNoMask ?? '',
        hobbies: row.hobbies ?? '',
        habits: row.habits ?? '',
      });
    }

    await this.auditService.write({
      module: 'employee',
      action: 'export',
      targetType: 'employee',
      userId: auth.userId,
      username: auth.username,
      traceId: auth.traceId,
      ip: auth.ip,
      userAgent: auth.userAgent,
      success: true,
      payload: { rows: rows.length, sensitive: canSensitive },
    });

    const buffer = await workbook.xlsx.writeBuffer();
    const stamp = new Date().toISOString().slice(0, 10);
    return { buffer, filename: `员工花名册-${stamp}.xlsx` };
  }

  /** 导入模板下载：表头 + 填写说明两页 */
  async importTemplate(auth: RequestAuth): Promise<{ buffer: ArrayBuffer; filename: string }> {
    if (!hasPermission(auth.permissions, PERM.EMPLOYEE_IMPORT)) {
      throw new BizException(ERRORS.AUTH_FORBIDDEN);
    }
    const buffer = await buildEmployeeImportTemplate();
    return { buffer, filename: '员工导入模板.xlsx' };
  }

  /**
   * Excel 导入（M0-20）：逐行校验、逐行返回错误，成功行独立落库（不做整表事务回滚，
   * 避免一行写错导致 999 行白填；失败行的错误在返回体里给出 Excel 行号）。
   * 数据范围：只能导入到本人可管辖的组织，解析不到的组织按"不在数据范围"处理。
   */
  async importExcel(
    file: { buffer: Buffer; originalname?: string; size: number } | undefined,
    auth: RequestAuth,
  ): Promise<EmployeeImportResult> {
    if (!hasPermission(auth.permissions, PERM.EMPLOYEE_IMPORT)) {
      throw new BizException(ERRORS.AUTH_FORBIDDEN);
    }
    if (!file?.buffer?.length) {
      throw new BizException(ERRORS.SYS_VALIDATION_FAILED, 'file is empty');
    }

    const workbook = new ExcelJS.Workbook();
    try {
      // ExcelJS 的 Buffer 类型与 Node 24 的 Buffer<ArrayBufferLike> 不完全兼容，这里显式收窄
      await workbook.xlsx.load(file.buffer as unknown as ExcelJS.Buffer);
    } catch {
      throw new BizException(ERRORS.SYS_VALIDATION_FAILED, 'invalid xlsx');
    }
    const sheet = workbook.worksheets[0];
    if (!sheet) throw new BizException(ERRORS.SYS_VALIDATION_FAILED, 'no worksheet');

    const { rows, missingHeaders } = parseEmployeeSheet(sheet);
    if (missingHeaders.length > 0) {
      throw new BizException(
        ERRORS.SYS_VALIDATION_FAILED,
        `missing headers: ${missingHeaders.join(',')}`,
      );
    }
    if (rows.length === 0) throw new BizException(ERRORS.SYS_VALIDATION_FAILED, 'no data rows');
    if (rows.length > IMPORT_MAX_ROWS) {
      throw new BizException(ERRORS.SYS_VALIDATION_FAILED, `rows ${rows.length} > ${IMPORT_MAX_ROWS}`);
    }

    const depts = await this.deptService.flat(auth);
    const existing = new Set(await this.repo.findExistingEmployeeNos(rows.map((r) => r.values.employeeNo).filter(Boolean)));
    const seen = new Set<string>();
    const lineageCache = new Map<string, { workshopId: string | null; departmentId: string | null; teamId: string | null }>();
    const errors: EmployeeImportRowError[] = [];
    let created = 0;

    for (const row of rows) {
      const employeeNo = (row.values.employeeNo ?? '').trim().toUpperCase();
      try {
        if (!employeeNo) throw new BizException(ERRORS.SYS_VALIDATION_FAILED, '工号为空');
        if (seen.has(employeeNo) || existing.has(employeeNo)) {
          throw new BizException(ERRORS.EMP_NO_DUPLICATED, `工号重复：${employeeNo}`);
        }

        const nameVi = (row.values.nameVi ?? '').trim();
        if (!nameVi) throw new BizException(ERRORS.SYS_VALIDATION_FAILED, '越南姓名为空');

        const dept = this.resolveImportDept(row, depts);
        const hireDate = (row.values.hireDate ?? '').trim();
        if (!hireDate) throw new BizException(ERRORS.SYS_VALIDATION_FAILED, '入厂日期为空');
        assertDate(hireDate, '入厂日期');
        const birthDate = optionalDate(row.values.birthDate, '出生日期');
        const leaveDate = optionalDate(row.values.leaveDate, '离职日期');

        const dto: CreateEmployeeDto = {
          employeeNo,
          nameVi,
          nameZh: row.values.nameZh || undefined,
          nameEn: row.values.nameEn || undefined,
          gender: pickEnum(GENDER_INPUT, row.values.gender, 'UNKNOWN'),
          birthDate,
          nationality: row.values.nationality || undefined,
          // 导出文件里的身份证号是掩码值（含 *），回填会污染数据，这里直接忽略
          idCardNo: row.values.idCardNo && !row.values.idCardNo.includes('*')
            ? row.values.idCardNo
            : undefined,
          deptId: dept.id,
          positionName: row.values.positionName || undefined,
          employeeType: pickEnum(TYPE_INPUT, row.values.employeeType, 'STAFF'),
          employmentStatus: pickEnum(STATUS_INPUT, row.values.employmentStatus, 'ACTIVE'),
          hireDate,
          leaveDate,
          currentTask: row.values.currentTask || undefined,
          currentStation: row.values.currentStation || undefined,
          currentShift: row.values.currentShift || undefined,
          maritalStatus: row.values.maritalStatus || undefined,
          mobile: row.values.mobile || undefined,
          phone: row.values.phone || undefined,
          email: row.values.email || undefined,
          homeAddress: row.values.homeAddress || undefined,
          permanentAddress: row.values.permanentAddress || undefined,
          hobbies: row.values.hobbies || undefined,
          habits: row.values.habits || undefined,
          note: row.values.note || undefined,
        };
        if (dto.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(dto.email)) {
          throw new BizException(ERRORS.SYS_VALIDATION_FAILED, `邮箱格式不正确：${dto.email}`);
        }

        let lineage = lineageCache.get(dept.id);
        if (!lineage) {
          const resolved = await this.deptService.resolveLineage(dept.id);
          lineage = {
            workshopId: resolved.workshopId,
            departmentId: resolved.departmentId,
            teamId: resolved.teamId,
          };
          lineageCache.set(dept.id, lineage);
        }

        const record = await this.repo.create(this.buildCreateData(dto, lineage, auth));
        created += 1;
        seen.add(employeeNo);
        await this.writeAudit(auth, 'import-row', record.id, {
          employeeNo: record.employeeNo,
          row: row.rowNumber,
          file: file.originalname ?? '',
        });
      } catch (error) {
        errors.push({
          row: row.rowNumber,
          employeeNo: employeeNo || undefined,
          message:
            error instanceof BizException
              ? (error.detail ? `${error.def.messageZh}：${error.detail}` : error.def.messageZh)
              : '导入失败',
        });
      }
    }

    await this.writeAudit(auth, 'import', null, {
      file: file.originalname ?? '',
      total: rows.length,
      created,
      failed: errors.length,
    });

    return { total: rows.length, created, failed: errors.length, errors };
  }

  /** 导入行组织解析：车间/部门/班组三级精确匹配，下级必须挂在上级下 */
  private resolveImportDept(
    row: ParsedImportRow,
    depts: Array<{ id: string; parentId: string | null; code: string; nameZh: string; nameVi: string; type: string }>,
  ): { id: string } {
    const nameMatch = (name: string, type: string, parentId?: string | null) =>
      depts.find(
        (d) =>
          d.type === type &&
          (parentId === undefined || (parentId ?? null) === d.parentId) &&
          (d.nameZh === name || d.nameVi === name || d.code === name),
      );

    const workshopName = (row.values.workshop ?? '').trim();
    const departmentName = (row.values.department ?? '').trim();
    const teamName = (row.values.team ?? '').trim();
    if (!workshopName && !departmentName && !teamName) {
      throw new BizException(ERRORS.SYS_VALIDATION_FAILED, '车间/部门/班组至少填一个');
    }

    let workshopId: string | null = null;
    if (workshopName) {
      const found = nameMatch(workshopName, 'WORKSHOP');
      if (!found) throw new BizException(ERRORS.ORG_NOT_FOUND, `车间不存在或不在数据范围：${workshopName}`);
      workshopId = found.id;
    }
    let departmentId: string | null = null;
    if (departmentName) {
      const found = nameMatch(departmentName, 'DEPARTMENT', workshopName ? workshopId : undefined);
      if (!found) throw new BizException(ERRORS.ORG_NOT_FOUND, `部门不存在或不在数据范围：${departmentName}`);
      departmentId = found.id;
    }
    let teamId: string | null = null;
    if (teamName) {
      const found = nameMatch(teamName, 'TEAM', departmentName ? departmentId : undefined);
      if (!found) throw new BizException(ERRORS.ORG_NOT_FOUND, `班组不存在或不在数据范围：${teamName}`);
      teamId = found.id;
    }
    return { id: teamId ?? departmentId ?? workshopId! };
  }

  private toDetail(
    employee: EmployeeWithDept,
    deptNameMap: Map<string, { id: string; nameZh: string; nameVi: string }>,
    canSensitive: boolean,
  ): EmployeeDetail {
    const masked = this.fieldMask.maskEmployee(
      {
        idCardNo: null,
        idCardNoMask: employee.idCardNoMask,
        phone: employee.phone,
        mobile: employee.mobile,
        homeAddress: employee.homeAddress,
        permanentAddress: employee.permanentAddress,
      },
      canSensitive,
    );

    const detail: EmployeeDetail = {
      id: employee.id,
      employeeNo: employee.employeeNo,
      nameZh: employee.nameZh,
      nameVi: employee.nameVi,
      nameEn: employee.nameEn,
      displayName: employee.displayName,
      gender: employee.gender,
      birthDate: this.formatDate(employee.birthDate),
      nationality: employee.nationality,
      idCardNo: null,
      idCardNoMask: employee.idCardNoMask,
      maskedFields: canSensitive ? [] : ['phone', 'mobile', 'homeAddress', 'permanentAddress', 'idCardNo'],
      idIssueDate: this.formatDate(employee.idIssueDate),
      idIssuePlace: employee.idIssuePlace,
      maritalStatus: employee.maritalStatus,
      deptId: employee.deptId,
      deptName: employee.dept?.nameZh ?? null,
      deptNameVi: employee.dept?.nameVi ?? null,
      workshopId: employee.workshopId,
      workshopName: employee.workshopId ? (deptNameMap.get(employee.workshopId)?.nameZh ?? null) : null,
      departmentId: employee.departmentId,
      departmentName: employee.departmentId
        ? (deptNameMap.get(employee.departmentId)?.nameZh ?? null)
        : null,
      teamId: employee.teamId,
      teamName: employee.teamId ? (deptNameMap.get(employee.teamId)?.nameZh ?? null) : null,
      positionId: employee.positionId,
      positionName: employee.positionName,
      employeeType: employee.employeeType,
      employmentStatus: employee.employmentStatus,
      hireDate: this.formatDate(employee.hireDate) ?? '',
      leaveDate: this.formatDate(employee.leaveDate),
      resignReason: employee.resignReason,
      currentTask: employee.currentTask,
      currentStation: employee.currentStation,
      currentShift: employee.currentShift,
      phone: masked.phone ?? null,
      mobile: masked.mobile ?? null,
      email: employee.email,
      homeAddress: masked.homeAddress ?? null,
      permanentAddress: masked.permanentAddress ?? null,
      hobbies: employee.hobbies,
      habits: employee.habits,
      note: employee.note,
      photoFileId: employee.photoFileId,
      version: employee.version,
      createdAt: employee.createdAt.toISOString(),
      updatedAt: employee.updatedAt.toISOString(),
    };
    return detail;
  }

  private formatDate(value: Date | null | undefined): string | null {
    if (!value) return null;
    return value.toISOString().slice(0, 10);
  }

  private writeAudit(
    auth: RequestAuth,
    action: string,
    targetId: string | null,
    payload: Record<string, unknown>,
  ): Promise<void> {
    return this.auditService.write({
      module: 'employee',
      action,
      targetType: 'employee',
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
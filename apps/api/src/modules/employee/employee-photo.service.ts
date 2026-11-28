import { Injectable, Logger } from '@nestjs/common';
import { ERRORS, type EmployeePhotoUploadResult } from '@em/shared';
import { BizException } from '../../common/exceptions/biz.exception';
import { LocalStorageService } from '../../common/storage/local-storage.service';
import { DataScopeService } from '../../core/data-scope/data-scope.service';
import type { RequestAuth } from '../../core/context/auth-context';
import { EmployeeRepository } from './employee.repository';

/** 员工照片大小上限（5MB）与类型白名单（只收图片，挡可执行/文档） */
export const EMPLOYEE_PHOTO_MAX_SIZE = 5 * 1024 * 1024;
export const EMPLOYEE_PHOTO_MIME = ['image/png', 'image/jpeg', 'image/webp'];

/** 落盘 bizType：与 sys_file.bizType 一致，读取时按它校验归属 */
const PHOTO_BIZ_TYPE = 'employee-photo';

/** 扩展名 → Content-Type（读取时按落盘扩展名回填） */
const MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};

/**
 * 员工照片（M6-27）：
 * - 上传先落 sys_file（LocalStorageService，bizType `employee-photo`），返回 fileId 由表单回填 `photoFileId`；
 * - 读取走 `GET /employees/:id/photo`，与员工详情同一套数据范围校验，避免凭 fileId 越权拉图；
 * - 替换/清空照片时由 EmployeeService 调 `removeFile` 清理旧对象，磁盘删除失败只记日志。
 */
@Injectable()
export class EmployeePhotoService {
  private readonly logger = new Logger(EmployeePhotoService.name);

  constructor(
    private readonly repo: EmployeeRepository,
    private readonly storage: LocalStorageService,
    private readonly dataScope: DataScopeService,
  ) {}

  async upload(
    auth: RequestAuth,
    file: { buffer: Buffer; originalname: string; mimetype: string; size: number } | undefined,
  ): Promise<EmployeePhotoUploadResult> {
    if (!file) throw new BizException(ERRORS.SYS_VALIDATION_FAILED, 'file missing');
    if (!file.size) throw new BizException(ERRORS.SYS_VALIDATION_FAILED, '照片文件为空');
    if (file.size > EMPLOYEE_PHOTO_MAX_SIZE) {
      throw new BizException(
        ERRORS.SYS_VALIDATION_FAILED,
        `照片超过 ${Math.round(EMPLOYEE_PHOTO_MAX_SIZE / 1024 / 1024)}MB 上限`,
      );
    }
    if (!EMPLOYEE_PHOTO_MIME.includes(file.mimetype)) {
      throw new BizException(
        ERRORS.SYS_VALIDATION_FAILED,
        `只支持 PNG / JPG / WEBP，收到 ${file.mimetype || '未知类型'}`,
      );
    }
    const stored = await this.storage.put(file.buffer, file.originalname, file.mimetype, PHOTO_BIZ_TYPE);
    const fileObject = await this.repo.createFileObject({
      bucket: 'local',
      objectKey: stored.objectKey,
      originalName: stored.originalName,
      mimeType: stored.mimeType,
      size: stored.size,
      sha256: stored.sha256,
      bizType: PHOTO_BIZ_TYPE,
      uploadedBy: auth.userId,
    });
    return {
      fileId: fileObject.id,
      objectKey: stored.objectKey,
      originalName: stored.originalName,
      mimeType: stored.mimeType,
      size: stored.size,
    };
  }

  /** 读员工照片字节：员工不存在/越权/无照片一律按未找到处理，不回显路径 */
  async read(
    auth: RequestAuth,
    employeeId: string,
  ): Promise<{ buffer: Buffer; mimeType: string }> {
    const employee = await this.repo.findById(employeeId);
    if (!employee) throw new BizException(ERRORS.EMP_NOT_FOUND);
    if (!this.dataScope.canAccessEmployee(auth.scope, employee.id, employee.deptId)) {
      throw new BizException(ERRORS.AUTH_FORBIDDEN, 'employee out of data scope');
    }
    if (!employee.photoFileId) throw new BizException(ERRORS.SYS_NOT_FOUND, 'employee photo empty');
    const fileObject = await this.repo.findFileObject(employee.photoFileId);
    if (!fileObject || fileObject.bizType !== PHOTO_BIZ_TYPE) {
      throw new BizException(ERRORS.SYS_NOT_FOUND, 'employee photo missing');
    }
    try {
      const buffer = await this.storage.read(fileObject.objectKey);
      const ext = fileObject.objectKey.slice(fileObject.objectKey.lastIndexOf('.')).toLowerCase();
      return { buffer, mimeType: MIME_BY_EXT[ext] ?? fileObject.mimeType ?? 'application/octet-stream' };
    } catch {
      throw new BizException(ERRORS.SYS_NOT_FOUND, 'employee photo file missing');
    }
  }

  /** 清理不再被引用的旧照片（替换或清空时调用）；不抛错，避免影响主流程 */
  async removeFile(fileId: string | null | undefined): Promise<void> {
    if (!fileId) return;
    try {
      const fileObject = await this.repo.findFileObject(fileId);
      if (!fileObject || fileObject.bizType !== PHOTO_BIZ_TYPE) return;
      await this.repo.deleteFileObject(fileObject.id);
      await this.storage.remove(fileObject.objectKey);
    } catch (error) {
      this.logger.warn(`清理旧照片失败（忽略）: ${fileId} ${String(error)}`);
    }
  }
}
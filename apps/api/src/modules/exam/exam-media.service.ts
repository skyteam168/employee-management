import { Injectable } from '@nestjs/common';
import { ERRORS, type ExamMediaUploadResult } from '@em/shared';
import { BizException } from '../../common/exceptions/biz.exception';
import { LocalStorageService } from '../../common/storage/local-storage.service';

/** 题目配图大小上限（5MB）与类型白名单（只收图片） */
export const EXAM_IMAGE_MAX_SIZE = 5 * 1024 * 1024;
export const EXAM_IMAGE_MIME = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];

/** 扩展名 → Content-Type（读取时没有原始 mime，按落盘扩展名回填） */
const MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};

/**
 * 题目配图（M3-10）：复用 LocalStorageService 落盘（bizType `exam`），
 * 题库表只存 objectKey；对外用 base64url 令牌读取，避免路由里带斜杠与目录穿越。
 */
@Injectable()
export class ExamMediaService {
  constructor(private readonly storage: LocalStorageService) {}

  async upload(
    file: { buffer: Buffer; originalname: string; mimetype: string; size: number } | undefined,
  ): Promise<ExamMediaUploadResult> {
    if (!file) throw new BizException(ERRORS.SYS_VALIDATION_FAILED, 'file missing');
    if (!file.size) {
      throw new BizException(ERRORS.SYS_VALIDATION_FAILED, '图片文件为空');
    }
    if (file.size > EXAM_IMAGE_MAX_SIZE) {
      throw new BizException(
        ERRORS.SYS_VALIDATION_FAILED,
        `图片超过 ${Math.round(EXAM_IMAGE_MAX_SIZE / 1024 / 1024)}MB 上限`,
      );
    }
    if (!EXAM_IMAGE_MIME.includes(file.mimetype)) {
      throw new BizException(
        ERRORS.SYS_VALIDATION_FAILED,
        `只支持 PNG / JPG / WEBP / GIF，收到 ${file.mimetype || '未知类型'}`,
      );
    }
    const stored = await this.storage.put(file.buffer, file.originalname, file.mimetype, 'exam');
    return {
      objectKey: stored.objectKey,
      token: Buffer.from(stored.objectKey, 'utf8').toString('base64url'),
      originalName: stored.originalName,
      mimeType: stored.mimeType,
      size: stored.size,
    };
  }

  /** 令牌 → 图片字节；令牌非法或文件不存在一律按未找到处理，不回显路径 */
  async read(token: string): Promise<{ buffer: Buffer; mimeType: string }> {
    let objectKey = '';
    try {
      objectKey = Buffer.from(token, 'base64url').toString('utf8');
    } catch {
      throw new BizException(ERRORS.SYS_NOT_FOUND, 'image token invalid');
    }
    if (!/^exam\/\d{6}\/[0-9a-f-]{36}\.[a-z0-9]{2,5}$/.test(objectKey)) {
      throw new BizException(ERRORS.SYS_NOT_FOUND, 'image token invalid');
    }
    try {
      const buffer = await this.storage.read(objectKey);
      const ext = objectKey.slice(objectKey.lastIndexOf('.')).toLowerCase();
      return { buffer, mimeType: MIME_BY_EXT[ext] ?? 'application/octet-stream' };
    } catch {
      throw new BizException(ERRORS.SYS_NOT_FOUND, `image not found: ${objectKey}`);
    }
  }
}
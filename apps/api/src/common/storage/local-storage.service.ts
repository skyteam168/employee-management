import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import * as path from 'node:path';

/** 落盘结果（与 sys_file 记录一一对应） */
export interface StoredObject {
  objectKey: string;
  originalName: string;
  mimeType: string | null;
  size: number;
  sha256: string;
}

/**
 * 本地文件存储（rule.md §1：文件统一走 StorageService，业务代码不感知实现）。
 * M2 阶段先用本地目录（`STORAGE_LOCAL_DIR`，默认 apps/api/uploads），M4 可替换为 MinIO 实现而不动业务代码。
 * objectKey 形如 `talk/202611/<uuid>.pdf`，读取时强制校验落在根目录内，防目录穿越。
 */
@Injectable()
export class LocalStorageService {
  private readonly logger = new Logger(LocalStorageService.name);
  private readonly root: string;

  constructor(config: ConfigService) {
    const dir = config.get<string>('STORAGE_LOCAL_DIR') ?? 'uploads';
    this.root = path.isAbsolute(dir) ? dir : path.resolve(process.cwd(), dir);
  }

  /** 存文件，返回 objectKey 与摘要；同内容不覆盖（objectKey 用 uuid） */
  async put(
    buffer: Buffer,
    originalName: string,
    mimeType: string | null,
    bizType: string,
  ): Promise<StoredObject> {
    const ext = path.extname(originalName).toLowerCase().slice(0, 10);
    const month = new Date().toISOString().slice(0, 7).replace('-', '');
    const objectKey = `${bizType}/${month}/${randomUUID()}${ext}`;
    const target = this.resolvePath(objectKey);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, buffer);
    const sha256 = createHash('sha256').update(buffer).digest('hex');
    return { objectKey, originalName, mimeType, size: buffer.length, sha256 };
  }

  async read(objectKey: string): Promise<Buffer> {
    return fs.readFile(this.resolvePath(objectKey));
  }

  /** 删除失败只记日志：附件行已删，磁盘残留不影响业务 */
  async remove(objectKey: string): Promise<void> {
    try {
      await fs.unlink(this.resolvePath(objectKey));
    } catch (error) {
      this.logger.warn(`删除文件失败（忽略）: ${objectKey} ${String(error)}`);
    }
  }

  /** objectKey → 绝对路径，越界直接抛错 */
  private resolvePath(objectKey: string): string {
    const target = path.resolve(this.root, objectKey);
    const rootWithSep = this.root.endsWith(path.sep) ? this.root : `${this.root}${path.sep}`;
    if (!target.startsWith(rootWithSep)) {
      throw new Error(`非法 objectKey: ${objectKey}`);
    }
    return target;
  }
}
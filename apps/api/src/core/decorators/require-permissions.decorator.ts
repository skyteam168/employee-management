import { SetMetadata } from '@nestjs/common';
import { PERMISSIONS_KEY } from '../constants';

/**
 * 声明接口所需权限码（rule.md §4.2），必须来自 @em/shared PERMISSIONS，禁止手写字符串。
 * 多个码默认「任一满足」即可（OR）；需要 AND 时在 Service 里显式校验并记录原因。
 */
export const RequirePermissions = (...codes: string[]): MethodDecorator & ClassDecorator =>
  SetMetadata(PERMISSIONS_KEY, codes);
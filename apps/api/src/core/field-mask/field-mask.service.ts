import { Injectable } from '@nestjs/common';
import { hasPermission } from '@em/shared';
import type { RequestAuth } from '../context/auth-context';
import { PERM } from '../permissions';
import { maskAddress, maskBankAccount, maskPhone } from '../../common/utils/text.util';

export interface MaskableEmployee {
  idCardNo?: string | null;
  idCardNoMask?: string | null;
  phone?: string | null;
  mobile?: string | null;
  homeAddress?: string | null;
  permanentAddress?: string | null;
  bankAccountNo?: string | null;
  [key: string]: unknown;
}

/**
 * 字段级脱敏（rule.md §4.4）：功能权限 ∩ 数据范围之后的第三层。
 * 无 employee:sensitive:read 的用户只能看到掩码值，列表与详情一致。
 */
@Injectable()
export class FieldMaskService {
  canViewSensitive(auth: RequestAuth): boolean {
    // M5-04：Agent（MCP）身份一律走掩码视图，不继承主体账号的敏感权限
    if (auth.forceSensitiveMask) return false;
    return hasPermission(auth.permissions, PERM.EMPLOYEE_SENSITIVE_READ);
  }

  maskEmployee<T extends MaskableEmployee>(employee: T, canSensitive: boolean): T {
    if (canSensitive) return { ...employee, idCardNo: employee.idCardNo ?? null };
    return {
      ...employee,
      idCardNo: null,
      phone: maskPhone(employee.phone),
      mobile: maskPhone(employee.mobile),
      homeAddress: maskAddress(employee.homeAddress),
      permanentAddress: maskAddress(employee.permanentAddress),
      bankAccountNo: maskBankAccount(employee.bankAccountNo),
    };
  }
}
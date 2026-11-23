import type { DataScopeItem, RoleSummary } from '@em/shared';

/** 数据范围展开后的结果（rule.md §4.3） */
export interface ResolvedScope {
  all: boolean;
  deptIds: string[];
  selfEmployeeId: string | null;
}

/** 认证通过后的身份（Guard 写入 request.auth，Controller 用 @CurrentUser 取） */
export interface AuthPrincipal {
  userId: string;
  username: string;
  displayName: string;
  employeeId: string | null;
  roles: RoleSummary[];
  permissions: string[];
  dataScopes: DataScopeItem[];
  scope: ResolvedScope;
}

export interface RequestAuth extends AuthPrincipal {
  traceId: string;
  ip: string | null;
  userAgent: string | null;
}
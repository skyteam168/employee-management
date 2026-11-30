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
  /** M6-30-5：当前账号的令牌版本，守卫拿它与 access 令牌里的 `tv` 比对（不一致即 401） */
  tokenVersion: number;
  roles: RoleSummary[];
  permissions: string[];
  dataScopes: DataScopeItem[];
  scope: ResolvedScope;
  /** M6-30-6：首次登录待改密。为 true 时前端强制跳改密页，后端除改密/登出/me 外一律拒绝 */
  mustChangePassword: boolean;
}

export interface RequestAuth extends AuthPrincipal {
  traceId: string;
  ip: string | null;
  userAgent: string | null;
  /**
   * M5-04：Agent（MCP）身份专用开关。为 true 时 `FieldMaskService` 一律按无敏感权限处理，
   * 即 Agent 永远拿到掩码字段，不继承主体账号的 `employee:sensitive:read`。
   * REST 身份不会设置此字段，行为不变。
   */
  forceSensitiveMask?: boolean;
}
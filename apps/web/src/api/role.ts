/** 角色与授权接口（rule.md §7.7：URL 只在本文件出现） */
import type { DataScopeItem, DataScopeType, PermissionType } from '@em/shared';
import { http } from './http';

export type { DataScopeType };

export interface RoleItem {
  id: string;
  code: string;
  nameZh: string;
  nameVi: string;
  nameEn?: string | null;
  description?: string | null;
  isSystem: boolean;
  status: number;
  /** 已授权限数 */
  permissionCount: number;
  /** 绑定用户数 */
  userCount: number;
}

export interface RolePermission {
  code: string;
  nameZh: string;
  nameVi: string;
  type: PermissionType;
  module: string;
}

export interface RoleDetail {
  id: string;
  code: string;
  nameZh: string;
  nameVi: string;
  nameEn?: string | null;
  description?: string | null;
  isSystem: boolean;
  status: number;
  userCount: number;
  permissions: RolePermission[];
  dataScopes: DataScopeItem[];
}

export interface CreateRolePayload {
  code: string;
  nameZh: string;
  nameVi: string;
  nameEn?: string;
  description?: string;
}

/** 编辑：编码不可改（编码是外部系统对接键） */
export interface UpdateRolePayload {
  nameZh?: string;
  nameVi?: string;
  nameEn?: string;
  description?: string;
  status?: number;
}

export const roleApi = {
  list(): Promise<RoleItem[]> {
    return http.get<RoleItem[]>('/roles');
  },
  detail(id: string): Promise<RoleDetail> {
    return http.get<RoleDetail>(`/roles/${id}`);
  },
  create(payload: CreateRolePayload): Promise<{ id: string }> {
    return http.post<{ id: string }>('/roles', payload);
  },
  update(id: string, payload: UpdateRolePayload): Promise<{ id: string }> {
    return http.patch<{ id: string }>(`/roles/${id}`, payload);
  },
  /** 覆盖式设置权限码，保存后立即生效 */
  setPermissions(id: string, codes: string[]): Promise<{ count: number }> {
    return http.post<{ count: number }>(`/roles/${id}/permissions`, { codes });
  },
  /** 覆盖式设置数据范围（可多条，取并集） */
  setDataScopes(id: string, scopes: DataScopeItem[]): Promise<{ count: number }> {
    return http.post<{ count: number }>(`/roles/${id}/data-scopes`, { scopes });
  },
  remove(id: string): Promise<{ deleted: true }> {
    return http.delete<{ deleted: true }>(`/roles/${id}`);
  },
};

export default roleApi;
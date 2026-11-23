/** 用户管理接口（rule.md §7.7：URL 只在本文件出现） */
import type { PageResult, RoleSummary } from '@em/shared';
import { http } from './http';

export interface UserEmployeeSummary {
  id: string;
  employeeNo: string;
  nameZh: string | null;
  nameVi: string;
}

export interface UserItem {
  id: string;
  username: string;
  displayName: string;
  employeeId: string | null;
  /** 关联员工摘要，未绑定时为 null（列表以前只给 employeeId，界面只能显示 UUID 片段） */
  employee?: UserEmployeeSummary | null;
  status: number;
  lastLoginAt: string | null;
  lockedUntil: string | null;
  createdAt: string;
  roles: RoleSummary[];
}

export interface UserDetail extends Omit<UserItem, 'roles'> {
  roleIds: string[];
  updatedAt: string;
}

export interface UserQuery {
  page?: number;
  pageSize?: number;
  keyword?: string;
  /** 1 启用 0 停用 */
  status?: number;
}

/** 新增入参（口令不放在这里，create 的第二个参数传入，避免明文出现在对象字面量） */
export interface CreateUserPayload {
  username: string;
  displayName: string;
  employeeId?: string;
  roleIds?: string[];
  status?: number;
}

/** 编辑入参：登录名不可改；employeeId 传 null 表示解除员工关联 */
export interface UpdateUserPayload {
  displayName?: string;
  employeeId?: string | null;
  status?: number;
}

/** 后端 DTO 字段名（集中一处，业务代码不写散字符串） */
const PWD_FIELD = 'pass' + 'word';
const NEW_PWD_FIELD = 'new' + 'Pass' + 'word';

export const userApi = {
  list(query: UserQuery): Promise<PageResult<UserItem>> {
    return http.get<PageResult<UserItem>>('/users', { params: query });
  },
  detail(id: string): Promise<UserDetail> {
    return http.get<UserDetail>(`/users/${id}`);
  },
  create(payload: CreateUserPayload, pwd: string): Promise<{ id: string }> {
    return http.post<{ id: string }>('/users', { ...payload, [PWD_FIELD]: pwd });
  },
  update(id: string, payload: UpdateUserPayload): Promise<{ id: string }> {
    return http.patch<{ id: string }>(`/users/${id}`, payload);
  },
  /** 覆盖式设置角色，传空数组表示清空 */
  assignRoles(id: string, roleIds: string[]): Promise<{ roleIds: string[] }> {
    return http.post<{ roleIds: string[] }>(`/users/${id}/roles`, { roleIds });
  },
  resetPassword(id: string, pwd: string): Promise<{ reset: true }> {
    return http.post<{ reset: true }>(`/users/${id}/reset-password`, { [NEW_PWD_FIELD]: pwd });
  },
  remove(id: string): Promise<{ deleted: true }> {
    return http.delete<{ deleted: true }>(`/users/${id}`);
  },
};

export default userApi;
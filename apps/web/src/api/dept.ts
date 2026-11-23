/** 组织架构接口（rule.md §7.7：URL 只在本文件出现） */
import type { DeptNode, DeptType } from '@em/shared';
import { http } from './http';
import type { RequestOptions } from './http';

export type { DeptType };

export interface DeptItem {
  id: string;
  parentId: string | null;
  code: string;
  nameZh: string;
  nameVi: string;
  nameEn?: string | null;
  type: DeptType;
  path: string;
  level: number;
  sortOrder: number;
  leaderEmployeeId?: string | null;
  status: number;
}

/** 新建：编码必填，其余按后端默认值 */
export interface CreateDeptPayload {
  parentId?: string | null;
  code: string;
  nameZh: string;
  nameVi: string;
  nameEn?: string | null;
  type: DeptType;
  sortOrder?: number;
  leaderEmployeeId?: string | null;
  status?: number;
}

/** 编辑：编码不可改（编码是外部系统对接键），parentId 传 null 表示提升为顶级 */
export interface UpdateDeptPayload {
  parentId?: string | null;
  nameZh?: string;
  nameVi?: string;
  nameEn?: string | null;
  type?: DeptType;
  sortOrder?: number;
  leaderEmployeeId?: string | null;
  clearLeader?: boolean;
  status?: number;
}

export const deptApi = {
  /** 组织树（后端按数据范围裁剪，节点 employeeCount 为在职人数；options.__silent 用于无权限时静默失败） */
  tree(options?: RequestOptions): Promise<DeptNode[]> {
    return http.get<DeptNode[]>('/depts/tree', options);
  },
  /** 平铺列表（下拉、名称解析用） */
  flat(): Promise<DeptItem[]> {
    return http.get<DeptItem[]>('/depts');
  },
  create(payload: CreateDeptPayload): Promise<DeptItem> {
    return http.post<DeptItem>('/depts', payload);
  },
  update(id: string, payload: UpdateDeptPayload): Promise<DeptItem> {
    return http.patch<DeptItem>(`/depts/${id}`, payload);
  },
  /** 拖拽换上级：等价于只改 parentId，后端级联重算子树 path/level */
  move(id: string, parentId: string): Promise<DeptItem> {
    return http.patch<DeptItem>(`/depts/${id}`, { parentId });
  },
  remove(id: string): Promise<void> {
    return http.delete<void>(`/depts/${id}`);
  },
};

export default deptApi;
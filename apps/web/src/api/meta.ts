/** 元数据接口：菜单由后端返回，前端不硬编码菜单树（rule.md §7.4） */
import type { PermissionDef } from '@em/shared';
import { http } from './http';

export interface PermissionGroup {
  module: string;
  items: PermissionDef[];
}

export const metaApi = {
  menus(): Promise<PermissionDef[]> {
    return http.get<PermissionDef[]>('/meta/menus');
  },
  permissions(): Promise<PermissionGroup[]> {
    return http.get<PermissionGroup[]>('/meta/permissions');
  },
};

export default metaApi;
/** 字典接口（rule.md §7.7：URL 只在本文件出现）。明细供表单下拉使用，登录用户即可读取。 */
import { http } from './http';

export interface DictMetaItem {
  id: string;
  code: string;
  nameZh: string;
  nameVi: string;
  nameEn?: string | null;
}

export interface DictItemOption {
  id: string;
  itemKey: string;
  labelZh: string;
  labelVi: string;
  labelEn?: string | null;
  sortOrder: number;
  status: number;
}

export const dictApi = {
  /** 按字典编码取明细（只返回启用的条目，已排序） */
  items(code: string): Promise<{ dict: DictMetaItem; items: DictItemOption[] }> {
    return http.get<{ dict: DictMetaItem; items: DictItemOption[] }>(`/dicts/${code}/items`);
  },
};
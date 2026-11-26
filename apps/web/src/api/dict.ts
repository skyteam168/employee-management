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

/** 字典清单行（含明细数量） */
export interface DictRow extends DictMetaItem {
  remark?: string | null;
  status: number;
  _count: { items: number };
}

/** 明细行（管理视角，含 value / status） */
export interface DictItemRow extends DictItemOption {
  dictId: string;
  value?: string | null;
}

export interface CreateDictPayload {
  code: string;
  nameZh: string;
  nameVi: string;
  nameEn?: string;
  remark?: string;
}

export interface UpdateDictPayload {
  nameZh?: string;
  nameVi?: string;
  nameEn?: string;
  remark?: string;
  status?: number;
}

export interface CreateDictItemPayload {
  dictId: string;
  itemKey: string;
  labelZh: string;
  labelVi: string;
  labelEn?: string;
  value?: string;
  sortOrder?: number;
}

export interface UpdateDictItemPayload {
  labelZh?: string;
  labelVi?: string;
  labelEn?: string;
  value?: string;
  sortOrder?: number;
  status?: number;
}

export const dictApi = {
  /** 按字典编码取明细（只返回启用的条目，已排序） */
  items(code: string): Promise<{ dict: DictMetaItem; items: DictItemOption[] }> {
    return http.get<{ dict: DictMetaItem; items: DictItemOption[] }>(`/dicts/${code}/items`);
  },

  /** 字典清单（含明细数量），供字典维护页使用 */
  list(): Promise<DictRow[]> {
    return http.get<DictRow[]>('/dicts');
  },

  /** 管理视角：按字典 id 取全部明细（含停用项） */
  itemsByDict(dictId: string): Promise<{ dict: DictMetaItem; items: DictItemRow[] }> {
    return http.get<{ dict: DictMetaItem; items: DictItemRow[] }>('/dict-items', { params: { dictId } });
  },

  createDict(payload: CreateDictPayload): Promise<{ id: string }> {
    return http.post<{ id: string }>('/dicts', payload);
  },

  updateDict(id: string, payload: UpdateDictPayload): Promise<{ id: string }> {
    return http.patch<{ id: string }>(`/dicts/${id}`, payload);
  },

  removeDict(id: string): Promise<{ deleted: true }> {
    return http.delete<{ deleted: true }>(`/dicts/${id}`);
  },

  createItem(payload: CreateDictItemPayload): Promise<{ id: string }> {
    return http.post<{ id: string }>('/dict-items', payload);
  },

  updateItem(id: string, payload: UpdateDictItemPayload): Promise<{ id: string }> {
    return http.patch<{ id: string }>(`/dict-items/${id}`, payload);
  },

  removeItem(id: string): Promise<{ deleted: true }> {
    return http.delete<{ deleted: true }>(`/dict-items/${id}`);
  },
};

export default dictApi;
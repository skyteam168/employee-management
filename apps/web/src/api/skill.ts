/** 技能库与岗位矩阵接口（rule.md §7.7：URL 只在本文件出现） */
import type {
  PositionOption,
  PositionSkillMatrix,
  SkillDetail,
  SkillItem,
  SkillLevelItem,
} from '@em/shared';
import { http } from './http';

export interface SkillListQuery {
  keyword?: string;
  category?: string;
  status?: number;
}

export interface CreateSkillPayload {
  code: string;
  nameZh: string;
  nameVi: string;
  nameEn?: string;
  category?: string;
}

export interface UpdateSkillPayload {
  nameZh?: string;
  nameVi?: string;
  nameEn?: string | null;
  category?: string | null;
  status?: number;
}

export interface PositionSkillRow {
  skillId: string;
  requiredLevel: number;
}

export const skillApi = {
  list(query: SkillListQuery = {}): Promise<SkillItem[]> {
    return http.get<SkillItem[]>('/skills', { params: query });
  },
  categories(): Promise<string[]> {
    return http.get<string[]>('/skills/categories');
  },
  detail(id: string): Promise<SkillDetail> {
    return http.get<SkillDetail>(`/skills/${id}`);
  },
  create(payload: CreateSkillPayload): Promise<SkillDetail> {
    return http.post<SkillDetail>('/skills', payload);
  },
  update(id: string, payload: UpdateSkillPayload): Promise<SkillItem> {
    return http.patch<SkillItem>(`/skills/${id}`, payload);
  },
  remove(id: string): Promise<{ id: string }> {
    return http.delete<{ id: string }>(`/skills/${id}`);
  },
  /** 整体保存 1–5 级定义 */
  saveLevels(id: string, levels: SkillLevelItem[]): Promise<SkillLevelItem[]> {
    return http.put<SkillLevelItem[]>(`/skills/${id}/levels`, { levels });
  },
  positions(): Promise<PositionOption[]> {
    return http.get<PositionOption[]>('/skill-matrix/positions');
  },
  matrix(positionId: string): Promise<PositionSkillMatrix> {
    return http.get<PositionSkillMatrix>(`/skill-matrix/${positionId}`);
  },
  /** 整体保存岗位技能要求；未出现的技能视为不要求 */
  saveMatrix(positionId: string, items: PositionSkillRow[]): Promise<PositionSkillMatrix> {
    return http.put<PositionSkillMatrix>(`/skill-matrix/${positionId}`, { items });
  },
};

export default skillApi;
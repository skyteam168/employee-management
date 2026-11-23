/** 技能矩阵看板接口（rule.md §7.7：URL 只在本文件出现） */
import type { SkillBoardView } from '@em/shared';
import { http } from './http';

export interface SkillBoardQuery {
  workshopId?: string;
  keyword?: string;
  category?: string;
}

export const skillBoardApi = {
  overview(query: SkillBoardQuery = {}): Promise<SkillBoardView> {
    return http.get<SkillBoardView>('/skill-board', { params: query });
  },
};
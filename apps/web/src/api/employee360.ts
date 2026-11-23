/** 员工 360 视图接口（rule.md §7.7：URL 只在本文件出现） */
import type { Employee360View } from '@em/shared';
import { http } from './http';

export const employee360Api = {
  overview(employeeId: string): Promise<Employee360View> {
    return http.get<Employee360View>(`/employees/${employeeId}/360`);
  },
};

export default employee360Api;
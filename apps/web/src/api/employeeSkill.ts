/** 员工技能与证书接口（rule.md §7.7：URL 只在本文件出现） */
import type { CertificateExpiryResult, CertificateItem, EmployeeSkillItem } from '@em/shared';
import { http } from './http';

export interface UpsertEmployeeSkillPayload {
  skillId: string;
  level: number;
  assessedAt?: string;
  remark?: string;
}

export interface CertificatePayload {
  certName: string;
  certNo?: string;
  issuer?: string;
  issueDate?: string;
  expireDate?: string;
  remark?: string;
}

export interface CertificateExpiryQuery {
  days?: number;
  deptId?: string;
}

export const employeeSkillApi = {
  listSkills(employeeId: string): Promise<EmployeeSkillItem[]> {
    return http.get<EmployeeSkillItem[]>(`/employees/${employeeId}/skills`);
  },
  saveSkill(employeeId: string, payload: UpsertEmployeeSkillPayload): Promise<EmployeeSkillItem[]> {
    return http.put<EmployeeSkillItem[]>(`/employees/${employeeId}/skills`, payload);
  },
  removeSkill(employeeId: string, id: string): Promise<{ ok: true }> {
    return http.delete<{ ok: true }>(`/employees/${employeeId}/skills/${id}`);
  },
  listCertificates(employeeId: string): Promise<CertificateItem[]> {
    return http.get<CertificateItem[]>(`/employees/${employeeId}/certificates`);
  },
  createCertificate(employeeId: string, payload: CertificatePayload): Promise<CertificateItem[]> {
    return http.post<CertificateItem[]>(`/employees/${employeeId}/certificates`, payload);
  },
  updateCertificate(
    employeeId: string,
    id: string,
    payload: Partial<CertificatePayload>,
  ): Promise<CertificateItem[]> {
    return http.patch<CertificateItem[]>(`/employees/${employeeId}/certificates/${id}`, payload);
  },
  removeCertificate(employeeId: string, id: string): Promise<{ ok: true }> {
    return http.delete<{ ok: true }>(`/employees/${employeeId}/certificates/${id}`);
  },
  expiring(query: CertificateExpiryQuery = {}): Promise<CertificateExpiryResult> {
    return http.get<CertificateExpiryResult>('/certificates/expiring', { params: query });
  },
};
/** 员工子表接口（M1-01，rule.md §7.7：URL 只在本文件出现） */
import type {
  ContractStatus,
  DeptOption,
  EmployeeContractItem,
  EmployeeEducationItem,
  EmployeeEmergencyItem,
  EmployeeTransferItem,
} from '@em/shared';
import { http } from './http';

export interface EducationPayload {
  school: string;
  major?: string;
  degree?: string;
  startDate?: string;
  endDate?: string;
  graduated?: boolean;
  remark?: string;
}

export interface ContractPayload {
  contractNo: string;
  contractType: string;
  startDate: string;
  endDate?: string;
  signDate?: string;
  status?: ContractStatus;
  remark?: string;
}

export interface TransferPayload {
  fromDeptId?: string;
  toDeptId: string;
  transferDate: string;
  reason?: string;
  remark?: string;
}

export interface EmergencyPayload {
  contactName: string;
  relation?: string;
  phone?: string;
  address?: string;
}

/** 四类子表的统一路径片段，组件里按 tab 名取用 */
export const PROFILE_PATHS = {
  educations: 'educations',
  contracts: 'contracts',
  transfers: 'transfers',
  emergencies: 'emergencies',
} as const;

export type ProfileKind = keyof typeof PROFILE_PATHS;

function url(employeeId: string, kind: ProfileKind, id?: string): string {
  const base = `/employees/${employeeId}/${PROFILE_PATHS[kind]}`;
  return id ? `${base}/${id}` : base;
}

export const employeeProfileApi = {
  listEducations(employeeId: string): Promise<EmployeeEducationItem[]> {
    return http.get<EmployeeEducationItem[]>(url(employeeId, 'educations'));
  },
  createEducation(employeeId: string, payload: EducationPayload): Promise<EmployeeEducationItem> {
    return http.post<EmployeeEducationItem>(url(employeeId, 'educations'), payload);
  },
  updateEducation(employeeId: string, id: string, payload: Partial<EducationPayload>): Promise<EmployeeEducationItem> {
    return http.patch<EmployeeEducationItem>(url(employeeId, 'educations', id), payload);
  },
  removeEducation(employeeId: string, id: string): Promise<{ deleted: true }> {
    return http.delete<{ deleted: true }>(url(employeeId, 'educations', id));
  },

  listContracts(employeeId: string): Promise<EmployeeContractItem[]> {
    return http.get<EmployeeContractItem[]>(url(employeeId, 'contracts'));
  },
  createContract(employeeId: string, payload: ContractPayload): Promise<EmployeeContractItem> {
    return http.post<EmployeeContractItem>(url(employeeId, 'contracts'), payload);
  },
  updateContract(employeeId: string, id: string, payload: Partial<ContractPayload>): Promise<EmployeeContractItem> {
    return http.patch<EmployeeContractItem>(url(employeeId, 'contracts', id), payload);
  },
  removeContract(employeeId: string, id: string): Promise<{ deleted: true }> {
    return http.delete<{ deleted: true }>(url(employeeId, 'contracts', id));
  },

  listTransfers(employeeId: string): Promise<EmployeeTransferItem[]> {
    return http.get<EmployeeTransferItem[]>(url(employeeId, 'transfers'));
  },
  createTransfer(employeeId: string, payload: TransferPayload): Promise<EmployeeTransferItem> {
    return http.post<EmployeeTransferItem>(url(employeeId, 'transfers'), payload);
  },
  updateTransfer(employeeId: string, id: string, payload: Partial<TransferPayload>): Promise<EmployeeTransferItem> {
    return http.patch<EmployeeTransferItem>(url(employeeId, 'transfers', id), payload);
  },
  removeTransfer(employeeId: string, id: string): Promise<{ deleted: true }> {
    return http.delete<{ deleted: true }>(url(employeeId, 'transfers', id));
  },

  listEmergencies(employeeId: string): Promise<EmployeeEmergencyItem[]> {
    return http.get<EmployeeEmergencyItem[]>(url(employeeId, 'emergencies'));
  },
  createEmergency(employeeId: string, payload: EmergencyPayload): Promise<EmployeeEmergencyItem> {
    return http.post<EmployeeEmergencyItem>(url(employeeId, 'emergencies'), payload);
  },
  updateEmergency(employeeId: string, id: string, payload: Partial<EmergencyPayload>): Promise<EmployeeEmergencyItem> {
    return http.patch<EmployeeEmergencyItem>(url(employeeId, 'emergencies', id), payload);
  },
  removeEmergency(employeeId: string, id: string): Promise<{ deleted: true }> {
    return http.delete<{ deleted: true }>(url(employeeId, 'emergencies', id));
  },

  /** 调动可选部门（后端按当前账号数据范围过滤） */
  transferDepts(): Promise<DeptOption[]> {
    return http.get<DeptOption[]>('/employee-options/transfer-depts');
  },
};

export default employeeProfileApi;
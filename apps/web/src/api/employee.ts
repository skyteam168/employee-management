/** 员工档案接口（rule.md §7.7：URL 只在本文件出现） */
import type {
  EmployeeDetail,
  EmployeeImportResult,
  EmployeePhotoUploadResult,
  EmploymentStatus,
  EmployeeType,
  Gender,
  PageResult,
} from '@em/shared';
import { http, request } from './http';

export interface EmployeeQuery {
  page?: number;
  pageSize?: number;
  keyword?: string;
  /** 组织 id（车间/部门/班组均可），与后端数据范围取交集 */
  deptId?: string;
  workshopId?: string;
  employmentStatus?: EmploymentStatus;
  employeeType?: EmployeeType;
}

/** 新增/编辑入参，字段与后端 CreateEmployeeDto 对齐（日期一律 YYYY-MM-DD） */
export interface EmployeePayload {
  employeeNo: string;
  nameZh?: string;
  nameVi: string;
  nameEn?: string;
  gender?: Gender;
  birthDate?: string;
  nationality?: string;
  idCardNo?: string;
  idIssueDate?: string;
  idIssuePlace?: string;
  maritalStatus?: string;
  deptId: string;
  positionId?: string;
  positionName?: string;
  employeeType: EmployeeType;
  employmentStatus: EmploymentStatus;
  hireDate: string;
  leaveDate?: string;
  resignReason?: string;
  currentTask?: string;
  currentStation?: string;
  currentShift?: string;
  phone?: string;
  mobile?: string;
  email?: string;
  homeAddress?: string;
  permanentAddress?: string;
  hobbies?: string;
  habits?: string;
  note?: string;
  /** 照片文件 id（M6-27 上传接口返回；传 null 表示清空照片） */
  photoFileId?: string | null;
  version?: number;
}

export const employeeApi = {
  list(query: EmployeeQuery): Promise<PageResult<EmployeeDetail>> {
    return http.get<PageResult<EmployeeDetail>>('/employees', { params: query });
  },
  detail(id: string): Promise<EmployeeDetail> {
    return http.get<EmployeeDetail>(`/employees/${id}`);
  },
  create(payload: EmployeePayload): Promise<EmployeeDetail> {
    return http.post<EmployeeDetail>('/employees', payload);
  },
  update(id: string, payload: EmployeePayload): Promise<EmployeeDetail> {
    return http.patch<EmployeeDetail>(`/employees/${id}`, payload);
  },
  remove(id: string): Promise<{ deleted: true }> {
    return http.delete<{ deleted: true }>(`/employees/${id}`);
  },
  /** 导出花名册（二进制流，文件名由前端按日期生成） */
  exportExcel(query: EmployeeQuery): Promise<Blob> {
    return request<Blob>({
      url: '/employees/export',
      method: 'GET',
      params: query,
      responseType: 'blob',
      timeout: 60000,
    });
  },
  importTemplate(): Promise<Blob> {
    return request<Blob>({
      url: '/employees/import-template',
      method: 'GET',
      responseType: 'blob',
      timeout: 60000,
    });
  },
  importExcel(file: File): Promise<EmployeeImportResult> {
    const form = new FormData();
    form.append('file', file);
    return http.post<EmployeeImportResult>('/employees/import', form, { timeout: 120000 });
  },
  /** M6-27：上传员工照片（PNG/JPG/WEBP，≤ 5MB），返回 fileId 回填 photoFileId */
  uploadPhoto(file: File): Promise<EmployeePhotoUploadResult> {
    const form = new FormData();
    form.append('file', file);
    return http.post<EmployeePhotoUploadResult>('/employees/photo', form, { timeout: 60000 });
  },
  /** M6-27：按员工 id 拉照片字节（img 带不了 Authorization，故用 blob；无照片时静默失败） */
  photoBlob(id: string): Promise<Blob> {
    return http.get<Blob>(`/employees/${id}/photo`, { responseType: 'blob', __silent: true });
  },
};

export default employeeApi;
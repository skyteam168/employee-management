/** 认证接口（rule.md §7.7：URL 只在本文件出现） */
import type { CurrentUser, LoginResult } from '@em/shared';
import { http } from './http';

export interface LoginPayload {
  username: string;
  password: string;
}

export interface ChangePasswordPayload {
  oldPassword: string;
  newPassword: string;
}

export const authApi = {
  login(payload: LoginPayload): Promise<LoginResult> {
    return http.post<LoginResult>('/auth/login', payload);
  },
  refresh(refreshToken: string): Promise<LoginResult> {
    return http.post<LoginResult>('/auth/refresh', { refreshToken }, { __silent: true });
  },
  me(): Promise<CurrentUser> {
    return http.get<CurrentUser>('/auth/me');
  },
  logout(): Promise<{ loggedOut: true }> {
    return http.post<{ loggedOut: true }>('/auth/logout', undefined, { __silent: true });
  },
  changePassword(payload: ChangePasswordPayload): Promise<{ changed: true }> {
    return http.post<{ changed: true }>('/auth/change-password', payload);
  },
};

export default authApi;
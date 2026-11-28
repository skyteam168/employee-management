/**
 * 统一 HTTP 出口（rule.md §7.6）：
 * - 注入 Bearer token 与 traceId
 * - 按请求体类型决定 Content-Type：FormData/Blob 交给浏览器，其余 JSON
 * - 拆包 { code, message, data, traceId }，code !== 0 抛 ApiError
 * - 401 自动用 refreshToken 续期一次，失败则清空令牌并跳登录
 * - 错误文案按错误码取三语（@em/shared ERRORS）
 */
import type { ApiResponse, LoginResult } from '@em/shared';
import { ERRORS } from '@em/shared';
import axios, { AxiosError, type AxiosRequestConfig, type InternalAxiosRequestConfig } from 'axios';
import { ElMessage } from 'element-plus';
import { currentLocale, translate } from '@/locales';
import { clearTokens, getAccessToken, getRefreshToken, setTokens } from '@/utils/token';

const BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? '/api/v1').replace(/\/+$/, '');

export class ApiError extends Error {
  constructor(
    readonly code: number,
    message: string,
    readonly traceId = '',
    readonly details?: string[],
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** 错误码 -> 当前界面语言文案 */
export function describeErrorCode(code: number): string | null {
  const def = Object.values(ERRORS).find((item) => item.code === code);
  if (!def) return null;
  const locale = currentLocale();
  if (locale === 'vi-VN') return def.messageVi;
  if (locale === 'en-US') return def.messageEn;
  return def.messageZh;
}

interface RetriableConfig extends InternalAxiosRequestConfig {
  __retried?: boolean;
  __silent?: boolean;
}

/** 调用方可传的选项：__silent = 不弹全局错误提示 */
export interface RequestOptions extends AxiosRequestConfig {
  __silent?: boolean;
}

const service = axios.create({
  baseURL: BASE_URL,
  timeout: 20000,
});

let unauthorizedHandler: (() => void) | null = null;
/** 由 router/main 注册：清空登录态并跳转登录页 */
export function setUnauthorizedHandler(handler: () => void): void {
  unauthorizedHandler = handler;
}

let refreshing: Promise<string> | null = null;

async function refreshAccessToken(): Promise<string> {
  const token = getRefreshToken();
  if (!token) throw new ApiError(1002, describeErrorCode(1002) ?? 'token expired');
  const res = await axios.post<ApiResponse<LoginResult>>(
    `${BASE_URL}/auth/refresh`,
    { refreshToken: token },
    { timeout: 15000 },
  );
  const payload = res.data?.data;
  if (!payload?.accessToken) throw new ApiError(1002, describeErrorCode(1002) ?? 'token expired');
  setTokens(payload.accessToken, payload.refreshToken);
  return payload.accessToken;
}

function newTraceId(): string {
  return `web-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * 请求体是否由浏览器自己决定 Content-Type（M6-27）：
 * FormData 必须让浏览器补 `multipart/form-data; boundary=...`，手写会把 boundary 漏掉；
 * 更要紧的是不能在实例上写死 application/json——axios 1.x 见 json 头会把 FormData 序列化成 JSON，
 * 后端 multer 拿不到 file，上传类接口直接 400。
 */
function isBrowserTypedBody(data: unknown): boolean {
  if (typeof FormData !== 'undefined' && data instanceof FormData) return true;
  if (typeof Blob !== 'undefined' && data instanceof Blob) return true;
  if (typeof URLSearchParams !== 'undefined' && data instanceof URLSearchParams) return true;
  if (typeof ArrayBuffer !== 'undefined' && (data instanceof ArrayBuffer || ArrayBuffer.isView(data))) {
    return true;
  }
  return false;
}

service.interceptors.request.use((config) => {
  const token = getAccessToken();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  if (!config.headers['X-Trace-Id']) config.headers['X-Trace-Id'] = newTraceId();
  if (isBrowserTypedBody(config.data)) {
    // 删掉头，交给浏览器按 body 类型生成（含 multipart boundary）
    config.headers.delete('Content-Type');
  } else if (config.data != null && !config.headers.getContentType()) {
    config.headers.setContentType('application/json');
  }
  return config;
});

service.interceptors.response.use(
  // 返回值已被拆包为 data，不再是 AxiosResponse（故显式标注 any）
  (response): any => {
    const body = response.data as ApiResponse<unknown> | undefined;
    if (body && typeof body === 'object' && typeof body.code === 'number') {
      if (body.code === 0) return body.data;
      throw new ApiError(body.code, describeErrorCode(body.code) ?? body.message, body.traceId ?? '');
    }
    return body;
  },
  async (error: AxiosError<ApiResponse<unknown>>) => {
    const config = error.config as RetriableConfig | undefined;
    const status = error.response?.status;
    const body = error.response?.data as (ApiResponse<unknown> & { details?: string[] }) | undefined;
    const url = config?.url ?? '';

    // 401：业务令牌过期 -> 续期一次（登录/续期接口本身除外）
    const canRetry =
      status === 401 &&
      !!config &&
      !config.__retried &&
      !url.includes('/auth/login') &&
      !url.includes('/auth/refresh') &&
      !!getRefreshToken();

    if (canRetry && config) {
      config.__retried = true;
      try {
        refreshing ??= refreshAccessToken().finally(() => {
          refreshing = null;
        });
        const token = await refreshing;
        config.headers.Authorization = `Bearer ${token}`;
        return service.request(config);
      } catch {
        clearTokens();
        unauthorizedHandler?.();
        throw new ApiError(1002, describeErrorCode(1002) ?? translate('common.unknownError'));
      }
    }

    const apiError =
      typeof body?.code === 'number'
        ? new ApiError(body.code, describeErrorCode(body.code) ?? body.message, body.traceId ?? '', body.details)
        : new ApiError(
            status ?? 0,
            !error.response ? translate('common.networkError') : (error.message ?? translate('common.unknownError')),
          );

    if (status === 401 && !url.includes('/auth/login')) {
      clearTokens();
      unauthorizedHandler?.();
    }
    if (!config?.__silent && url && !url.includes('/auth/login')) {
      ElMessage.error({ message: apiError.message, grouping: true });
    }
    throw apiError;
  },
);

/** 统一请求入口；返回值已拆包为 data */
export async function request<T>(config: RequestOptions): Promise<T> {
  const result = await service.request(config as AxiosRequestConfig);
  return result as T;
}

export const http = {
  get<T>(url: string, config: RequestOptions = {}): Promise<T> {
    return request<T>({ ...config, url, method: 'GET' });
  },
  post<T>(url: string, data?: unknown, config: RequestOptions = {}): Promise<T> {
    return request<T>({ ...config, url, method: 'POST', data });
  },
  put<T>(url: string, data?: unknown, config: RequestOptions = {}): Promise<T> {
    return request<T>({ ...config, url, method: 'PUT', data });
  },
  patch<T>(url: string, data?: unknown, config: RequestOptions = {}): Promise<T> {
    return request<T>({ ...config, url, method: 'PATCH', data });
  },
  delete<T>(url: string, config: RequestOptions = {}): Promise<T> {
    return request<T>({ ...config, url, method: 'DELETE' });
  },
};

export default service;
/** 令牌落盘（localStorage）。刷新页面后由 /auth/me 重建用户态。 */
const ACCESS_KEY = 'em.accessToken';
const REFRESH_KEY = 'em.refreshToken';
const USERNAME_KEY = 'em.rememberUsername';

export function getAccessToken(): string {
  return localStorage.getItem(ACCESS_KEY) ?? '';
}

export function getRefreshToken(): string {
  return localStorage.getItem(REFRESH_KEY) ?? '';
}

export function setTokens(accessToken: string, refreshToken: string): void {
  localStorage.setItem(ACCESS_KEY, accessToken);
  localStorage.setItem(REFRESH_KEY, refreshToken);
}

export function clearTokens(): void {
  localStorage.removeItem(ACCESS_KEY);
  localStorage.removeItem(REFRESH_KEY);
}

export function getRememberedUsername(): string {
  return localStorage.getItem(USERNAME_KEY) ?? '';
}

export function setRememberedUsername(username: string): void {
  if (username) localStorage.setItem(USERNAME_KEY, username);
  else localStorage.removeItem(USERNAME_KEY);
}
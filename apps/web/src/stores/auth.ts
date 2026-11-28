/**
 * 登录态与权限快照（rule.md §3：store 只放会话态，业务列表数据放页面里）。
 * 权限码来自 /auth/me，菜单来自 /meta/menus，前端不硬编码。
 */
import type { CurrentUser, DataScopeType, LoginResult, PermissionDef } from '@em/shared';
import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import authApi from '@/api/auth';
import metaApi from '@/api/meta';
import { clearTokens, getAccessToken, getRefreshToken, setTokens } from '@/utils/token';

export const useAuthStore = defineStore('auth', () => {
  const accessToken = ref(getAccessToken());
  const refreshToken = ref(getRefreshToken());
  const user = ref<CurrentUser | null>(null);
  /** M6-30-6：首次登录待改密。为 true 时全局路由守卫强制跳改密页 */
  const pwdPending = ref(false);
  const menus = ref<PermissionDef[]>([]);
  /** 是否已用 /auth/me 完成过一次会话重建 */
  const loaded = ref(false);

  const isLoggedIn = computed(() => !!accessToken.value);
  const permissions = computed(() => new Set(user.value?.permissions ?? []));
  const displayName = computed(() => user.value?.displayName || user.value?.username || '');
  const roles = computed(() => user.value?.roles ?? []);

  /** 数据范围：ALL 优先，其次 DEPT，最后 SELF（仅用于界面展示提示，真正的过滤在后端） */
  const dataScope = computed<DataScopeType>(() => {
    const scopes = user.value?.dataScopes ?? [];
    if (scopes.some((item) => item.scopeType === 'ALL')) return 'ALL';
    if (scopes.some((item) => item.scopeType === 'DEPT')) return 'DEPT';
    return 'SELF';
  });

  function hasPermission(code?: string | string[]): boolean {
    if (!code) return true;
    const list = Array.isArray(code) ? code : [code];
    return list.some((item) => permissions.value.has(item));
  }

  function applyLoginResult(result: LoginResult): void {
    setTokens(result.accessToken, result.refreshToken);
    accessToken.value = result.accessToken;
    refreshToken.value = result.refreshToken;
    user.value = result.user;
    // M6-30-6：登录/刷新都带回待改密标志，前端据此强制跳改密页
    pwdPending.value = result.mustChangePassword ?? result.user.mustChangePassword ?? false;
  }


  async function login(username: string, password: string): Promise<CurrentUser> {
    const result = await authApi.login({ username, password });
    applyLoginResult(result);
    await loadMenus();
    loaded.value = true;
    return result.user;
  }

  async function loadMenus(): Promise<void> {
    menus.value = await metaApi.menus();
  }

  /** 刷新页面后用令牌重建用户态（/auth/me） */
  async function bootstrap(): Promise<void> {
    if (loaded.value && user.value) return;
    if (!accessToken.value) accessToken.value = getAccessToken();
    if (!refreshToken.value) refreshToken.value = getRefreshToken();
    if (!accessToken.value) throw new Error('NO_TOKEN');
    const me = await authApi.me();
    user.value = me;
    pwdPending.value = me.mustChangePassword ?? false;
    await loadMenus();
    loaded.value = true;
  }

  /** M6-30-6：修改本人密码（成功后即解除待改密状态） */
  async function changePassword(oldPwd: string, newPwd: string): Promise<void> {
    await authApi.changePassword({ oldPassword: oldPwd, newPassword: newPwd });
    pwdPending.value = false;
    if (user.value) user.value = { ...user.value, mustChangePassword: false };
  }

  function reset(): void {
    clearTokens();
    accessToken.value = '';
    refreshToken.value = '';
    user.value = null;
    menus.value = [];
    loaded.value = false;
    pwdPending.value = false;
  }

  async function logout(): Promise<void> {
    try {
      if (accessToken.value) await authApi.logout();
    } catch {
      // 后端不可用时也要本地退出，忽略异常
    } finally {
      reset();
    }
  }

  return {
    accessToken,
    user,
    menus,
    loaded,
    isLoggedIn,
    permissions,
    displayName,
    roles,
    dataScope,
    hasPermission,
    pwdPending,
    changePassword,
    login,
    loadMenus,
    bootstrap,
    reset,
    logout,
  };
});

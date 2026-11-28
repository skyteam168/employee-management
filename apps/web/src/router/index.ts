/**
 * 路由：Hash 模式（内网部署免 Nginx rewrite，rule.md §3）。
 * 菜单路由在登录后用 /meta/menus 动态注册，meta.permission 做二次校验。
 */
import type { PermissionDef } from '@em/shared';
import { createRouter, createWebHashHistory, type RouteLocationNormalized, type RouteRecordRaw } from 'vue-router';
import i18n from '@/locales';
import { useAuthStore } from '@/stores/auth';
import { isKnownRoutePath, resolveView } from './view-registry';

export const ROOT_ROUTE_NAME = 'Root';

const routes: RouteRecordRaw[] = [
  {
    path: '/login',
    name: 'Login',
    component: () => import('@/views/login/index.vue'),
    meta: { public: true, title: 'login.title' },
  },
  {
    path: '/',
    name: ROOT_ROUTE_NAME,
    component: () => import('@/layout/index.vue'),
    redirect: '/dashboard',
    children: [
      {
        path: 'dashboard',
        name: 'Dashboard',
        component: () => import('@/views/dashboard/index.vue'),
        meta: { title: 'menu.home', icon: 'home' },
      },
      {
        path: '403',
        name: 'Forbidden',
        component: () => import('@/views/error/403.vue'),
        meta: { title: 'error.forbiddenTitle' },
      },
    ],
  },
  {
    // 业务习惯地址：/departments 等价于菜单里的 /system/depts
    path: '/departments',
    redirect: '/system/depts',
  },
  {
    // 作答端（M3-05）：独立外壳，不挂后台侧边栏；登录即可访问，不走菜单注册
    path: '/exam',
    component: () => import('@/layout/ExamLayout.vue'),
    children: [
      {
        path: 'my',
        name: 'ExamMyList',
        component: () => import('@/views/exam/attempt/ExamMyList.vue'),
        meta: { title: 'examAttempt.mine.title' },
      },
      {
        path: 'session/:id',
        name: 'ExamSession',
        component: () => import('@/views/exam/attempt/ExamSession.vue'),
        meta: { title: 'examAttempt.session.title' },
      },
    ],
  },
  {
    // M6-30-6：首次登录强制改密。独立外壳，不挂后台侧边栏，
    // 避免进主布局时触发大量业务请求（此时后端只放行改密/登出/me）。
    path: '/change-password',
    name: 'ChangePassword',
    component: () => import('@/views/auth/ChangePassword.vue'),
    meta: { title: 'changePassword.title' },
  },
  {
    path: '/:pathMatch(.*)*',
    name: 'NotFound',
    component: () => import('@/views/error/404.vue'),
    meta: { title: 'error.notFoundTitle' },
  },
];

const router = createRouter({
  history: createWebHashHistory(),
  routes,
  scrollBehavior: () => ({ top: 0 }),
});

/** 已动态注册的菜单路由名，退出登录时清理，避免换账号后残留 */
const registeredNames = new Set<string>();

/** 把后端菜单注册成 Root 下的子路由（幂等） */
export function registerMenuRoutes(menus: PermissionDef[]): void {
  for (const menu of menus) {
    if (!menu.routePath) continue;
    const path = menu.routePath.replace(/^\/+/, '');
    if (router.hasRoute(menu.code)) {
      registeredNames.add(menu.code);
      continue;
    }
    router.addRoute(ROOT_ROUTE_NAME, {
      path,
      name: menu.code,
      component: resolveView(menu.routePath),
      meta: {
        permission: menu.code,
        icon: menu.icon,
        menuModule: menu.module,
        menuNameZh: menu.nameZh,
        menuNameVi: menu.nameVi,
        menuNameEn: menu.nameEn,
      },
    });
    registeredNames.add(menu.code);
  }
}

/** 退出登录后清理动态路由 */
export function resetMenuRoutes(): void {
  for (const name of registeredNames) {
    if (router.hasRoute(name)) router.removeRoute(name);
  }
  registeredNames.clear();
}

router.beforeEach(async (to) => {
  const auth = useAuthStore();

  // 登录页：已登录则回首页
  if (to.name === 'Login') {
    return auth.isLoggedIn ? { path: '/' } : true;
  }

  if (!auth.isLoggedIn) {
    return { path: '/login', query: to.fullPath && to.fullPath !== '/' ? { redirect: to.fullPath } : {} };
  }

  // 刷新页面 / 直接访问菜单 URL：先用 /auth/me 重建会话，再注册动态路由后重新导航
  if (!auth.loaded) {
    try {
      await auth.bootstrap();
      registerMenuRoutes(auth.menus);
      return { path: to.path, query: to.query, hash: to.hash, replace: true };
    } catch {
      auth.reset();
      return { path: '/login', query: { redirect: to.fullPath } };
    }
  }

  // 刚登录完（loaded 已为 true）也要补注册菜单路由；幂等
  registerMenuRoutes(auth.menus);

  // M6-30-6：待改密状态下，除改密页外一律拦回改密页
  if (auth.pwdPending) {
    return to.name === 'ChangePassword' ? true : { path: '/change-password', replace: true };
  }
  // 已改完密还停在改密页（或直接输地址）→ 回首页
  if (to.name === 'ChangePassword') {
    return { path: '/' };
  }

  // 兜底：本次解析时菜单路由还没注册（首次进入/权限变更）-> 注册后重新导航一次
  if (to.name === 'NotFound') {
    const matched = router.resolve(to.fullPath).name;
    if (matched && matched !== 'NotFound') {
      return { path: to.path, query: to.query, hash: to.hash, replace: true };
    }
    // 路径在系统页面登记表里、但菜单没下发给当前账号：是「无权限」，不是「地址不存在」
    if (isKnownRoutePath(to.path)) {
      return { name: 'Forbidden', query: { from: to.path } };
    }
    return true;
  }

  const permission = to.meta.permission;
  if (permission && !auth.hasPermission(permission)) {
    return { name: 'Forbidden', query: { from: to.fullPath } };
  }
  return true;
});

/** 根据当前路由与语言刷新页面标题（切语言时也调用） */
export function applyDocumentTitle(to: RouteLocationNormalized): void {
  const appName = i18n.global.t('common.appName');
  // 标题后缀用品牌简称，避免「人员管理系统 · Flyknit 人员管理系统」这类重复
  const appBrand = i18n.global.te('common.appShortName') ? i18n.global.t('common.appShortName') : appName;
  const locale = i18n.global.locale.value;
  let title = '';
  const key = to.meta.title;
  if (key && i18n.global.te(key)) {
    title = i18n.global.t(key);
  } else if (to.meta.menuNameZh) {
    if (locale === 'vi-VN') title = to.meta.menuNameVi || to.meta.menuNameZh;
    else if (locale === 'en-US') title = to.meta.menuNameEn || to.meta.menuNameZh;
    else title = to.meta.menuNameZh;
  }
  document.title = title ? `${title} · ${appBrand}` : appName;
}

router.afterEach((to) => {
  applyDocumentTitle(to);
});

export default router;
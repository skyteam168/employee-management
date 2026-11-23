import 'vue-router';

/**
 * 路由 meta 类型扩展：动态菜单路由由后端菜单表生成（rule.md §7.4）
 * public     免登录可访问
 * title      i18n 标题键
 * permission 进入该页所需权限码（后端下发的 code）
 * menu*      菜单三语名（用于 document.title 与面包屑）
 */
declare module 'vue-router' {
  interface RouteMeta {
    public?: boolean;
    title?: string;
    permission?: string;
    icon?: string;
    menuModule?: string;
    menuNameZh?: string;
    menuNameVi?: string;
    menuNameEn?: string;
  }
}
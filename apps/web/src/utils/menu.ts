/** 菜单展示辅助：三语名称、按模块分组（数据来自后端 /meta/menus） */
import type { PermissionDef } from '@em/shared';
import type { Component } from 'vue';
import {
  Calendar,
  Coin,
  Connection,
  Cpu,
  Document,
  Grid,
  HomeFilled,
  Lock,
  Menu as MenuIcon,
  Notebook,
  OfficeBuilding,
  TrendCharts,
  User,
  UserFilled,
} from '@element-plus/icons-vue';
import { currentLocale, i18n } from '@/locales';

/** 菜单名称按当前界面语言取，缺失回落中文 */
export function menuLabel(menu: Pick<PermissionDef, 'nameZh' | 'nameVi' | 'nameEn'>): string {
  const locale = currentLocale();
  if (locale === 'vi-VN') return menu.nameVi || menu.nameZh;
  if (locale === 'en-US') return menu.nameEn || menu.nameZh;
  return menu.nameZh;
}

/** 侧边栏分组顺序（模块 = 权限码第一段） */
const GROUP_ORDER = ['employee', 'talk', 'appraisal', 'exam', 'election', 'analytics', 'system'];

export interface MenuGroup {
  module: string;
  label: string;
  items: PermissionDef[];
}

export function groupMenus(menus: PermissionDef[]): MenuGroup[] {
  const map = new Map<string, PermissionDef[]>();
  for (const menu of menus) {
    const list = map.get(menu.module) ?? [];
    list.push(menu);
    map.set(menu.module, list);
  }
  const modules = [...map.keys()].sort((a, b) => {
    const ia = GROUP_ORDER.indexOf(a);
    const ib = GROUP_ORDER.indexOf(b);
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
  });
  return modules.map((module) => {
    const key = `menu.group.${module}`;
    return {
      module,
      label: i18n.global.te(key) ? i18n.global.t(key) : i18n.global.t('menu.group.other'),
      items: (map.get(module) ?? []).slice().sort((a, b) => a.sortOrder - b.sortOrder),
    };
  });
}

const ICONS: Record<string, Component> = {
  user: User,
  chart: TrendCharts,
  file: Document,
  task: Notebook,
  database: Coin,
  calendar: Calendar,
  users: UserFilled,
  factory: OfficeBuilding,
  table: Grid,
  security: Lock,
  machine: Cpu,
  home: HomeFilled,
  workflow: Connection,
};

/** 后端 icon 名 -> Element Plus 图标组件（未登记用通用图标） */
export function resolveMenuIcon(name?: string | null): Component {
  return (name && ICONS[name]) || MenuIcon;
}
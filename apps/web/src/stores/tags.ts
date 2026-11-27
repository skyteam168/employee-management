/**
 * 顶栏页签（tags view）状态：只放界面状态，业务数据不进 store（rule.md §3）。
 * 按浏览器会话持久化（sessionStorage），整页刷新后恢复；退出登录时清空。
 */
import { defineStore } from 'pinia';
import { ref, watch } from 'vue';

export interface TagView {
  /** 路由路径，作为页签唯一键 */
  path: string;
  /** 路由名（菜单 code，首页为 Dashboard） */
  name: string;
  /** i18n 标题键（首页等固定页使用） */
  titleKey?: string;
  nameZh?: string;
  nameVi?: string;
  nameEn?: string;
  /** 固定页签：无关闭按钮，「关闭其它 / 关闭全部」时保留 */
  affix?: boolean;
}

const STORAGE_KEY = 'em.tagsView';

/** 页签上限：超出后自动关闭最早打开的非固定页签 */
export const MAX_TAGS = 20;

function isTag(value: unknown): value is TagView {
  if (!value || typeof value !== 'object') return false;
  const tag = value as TagView;
  return typeof tag.path === 'string' && tag.path.length > 0 && typeof tag.name === 'string';
}

/** 会话内恢复（损坏或非数组时按空处理，不抛错打断进入系统） */
function load(): TagView[] {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const list: unknown = JSON.parse(raw);
    return Array.isArray(list) ? list.filter(isTag) : [];
  } catch {
    return [];
  }
}

export const useTagsStore = defineStore('tags', () => {
  const tags = ref<TagView[]>(load());

  watch(
    tags,
    (value) => {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(value));
    },
    { deep: true },
  );

  /** 新增页签（已存在则更新三语名）；超出上限时返回被挤掉的页签 */
  function add(tag: TagView): TagView[] {
    const index = tags.value.findIndex((item) => item.path === tag.path);
    if (index >= 0) {
      const old = tags.value[index];
      // 页面内再次进入只刷新名称，固定标记以首次登记为准
      tags.value[index] = { ...old, ...tag, affix: old.affix };
      return [];
    }
    tags.value.push(tag);
    if (tags.value.length <= MAX_TAGS) return [];
    const overflow = tags.value.length - MAX_TAGS;
    const removed: TagView[] = [];
    tags.value = tags.value.filter((item) => {
      if (removed.length < overflow && !item.affix && item.path !== tag.path) {
        removed.push(item);
        return false;
      }
      return true;
    });
    return removed;
  }

  /** 关闭单个页签（固定页签忽略） */
  function remove(path: string): void {
    tags.value = tags.value.filter((item) => item.path !== path || item.affix);
  }

  /** 关闭除指定页签外的其它页签（固定页签保留） */
  function removeOthers(path: string): void {
    tags.value = tags.value.filter((item) => item.affix || item.path === path);
  }

  /** 关闭全部，仅保留固定页签 */
  function removeAll(): void {
    tags.value = tags.value.filter((item) => item.affix);
  }

  /** 退出登录时清空（换账号不串页签） */
  function reset(): void {
    tags.value = [];
    sessionStorage.removeItem(STORAGE_KEY);
  }

  return { tags, add, remove, removeOthers, removeAll, reset };
});
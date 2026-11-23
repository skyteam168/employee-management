/**
 * v-permission：按权限码控制按钮/区块（rule.md §7.4）。
 * 用法：<el-button v-permission="'system:user:create'">新增</el-button>
 */
import type { Directive, DirectiveBinding } from 'vue';
import { useAuthStore } from '@/stores/auth';

function apply(el: HTMLElement, binding: DirectiveBinding<string | string[]>) {
  const auth = useAuthStore();
  const allowed = auth.hasPermission(binding.value);
  el.style.display = allowed ? '' : 'none';
  el.setAttribute('aria-hidden', allowed ? 'false' : 'true');
}

export const permissionDirective: Directive<HTMLElement, string | string[]> = {
  mounted(el, binding) {
    apply(el, binding);
  },
  updated(el, binding) {
    apply(el, binding);
  },
};

export default permissionDirective;
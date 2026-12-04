/**
 * 版本与发布口径（与 task.md 里程碑台账同源）
 *
 * - 次版本号 = 已交付的里程碑序号：M1 → 0.1.0，M2 → 0.2.0，M3 → 0.3.0，M4 → 0.4.0；
 * - 当前状态：M0–M6 全部交付（M6-30 上线前 P0 六项已闭环），按正式版 1.0.0 定版；
 * - 版本变更后，同步更新本文件以及根目录、apps/api、apps/web 的 package.json version（apps/api 另需同步
 *   `src/core/app-version.ts`，`/meta/health` 与 Swagger 读这里），
 *   顶栏、侧栏与工作台读的都是这里，不要在页面里硬编码版本串。
 */
export const APP_VERSION = '1.0.0';
export const APP_MILESTONE = 'M6';
export const APP_RELEASE_DATE = '2026-12-04';

/** 侧栏 / 顶栏展示串：v1.0.0 · M6 */
export const APP_RELEASE_LABEL = `v${APP_VERSION} · ${APP_MILESTONE}`;
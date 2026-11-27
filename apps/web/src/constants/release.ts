/**
 * 版本与发布口径（与 task.md 里程碑台账同源）
 *
 * - 次版本号 = 已交付的里程碑序号：M1 → 0.1.0，M2 → 0.2.0，M3 → 0.3.0，M4 → 0.4.0；
 * - 当前状态：M0–M4 已交付，M5（MCP / Agent 接入）进行中、M6（加固、压测、UAT、上线）待开始，
 *   因此版本停在 0.4.0；
 * - 里程碑验收通过后，同步更新本文件以及根目录、apps/api、apps/web 的 package.json version，
 *   顶栏、侧栏与工作台读的都是这里，不要在页面里硬编码版本串。
 */
export const APP_VERSION = '0.4.0';
export const APP_MILESTONE = 'M4';
export const APP_RELEASE_DATE = '2026-11-27';

/** 侧栏 / 顶栏展示串：v0.4.0 · M4 */
export const APP_RELEASE_LABEL = `v${APP_VERSION} · ${APP_MILESTONE}`;
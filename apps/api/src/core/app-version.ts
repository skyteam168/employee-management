/**
 * API 对外版本号（正式版）
 *
 * 与根目录、apps/api、apps/web 的 package.json version 及
 * apps/web/src/constants/release.ts 的 APP_VERSION 保持一致。
 * `/meta/health` 与 Swagger 文档标题都读这里，不要在控制器里再硬编码版本串。
 */
export const APP_VERSION = '1.0.0';
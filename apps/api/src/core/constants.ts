/** 元数据键（Decorator 与 Guard 之间共享，禁止散落字符串） */
export const IS_PUBLIC_KEY = 'em:is_public';
export const PERMISSIONS_KEY = 'em:permissions';
export const AUDIT_KEY = 'em:audit';
/** M6-30-6：标记「待改密状态下仍可访问」的接口（改密 / 登出 / me） */
export const PASSWORD_CHANGE_ALLOWED_KEY = 'em:password_change_allowed';
export const TRACE_ID_HEADER = 'x-trace-id';
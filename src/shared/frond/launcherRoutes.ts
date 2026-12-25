/**
 * 启动器内联页跳转路由白名单。
 * 允许带 query（如 `/settings?tab=frond`），但 pathname 必须精确命中白名单，
 * 防止 `//evil.com`、`/settings/../x` 之类路径穿越或协议相对地址。
 */
export const LAUNCHER_ROUTE_PATHS = [
  '/photos',
  '/snippets',
  '/pomodoro',
  '/notes',
  '/reminders',
  '/calendar',
  '/tools',
  '/tags',
  '/stats',
  '/settings',
  '/help',
  '/about'
] as const

const ALLOWED_PATHS = new Set<string>(LAUNCHER_ROUTE_PATHS)
const MAX_ROUTE_LENGTH = 256
const MAX_QUERY_LENGTH = 128

export function isAllowedLauncherRoute(route: unknown): route is string {
  if (typeof route !== 'string') return false
  if (route.length === 0 || route.length > MAX_ROUTE_LENGTH) return false
  if (!route.startsWith('/') || route.startsWith('//') || route.includes('\\')) return false
  let parsed: URL
  try {
    parsed = new URL(route, 'https://leaf.invalid')
  } catch {
    return false
  }
  if (parsed.origin !== 'https://leaf.invalid') return false
  if (parsed.hash || parsed.search.length > MAX_QUERY_LENGTH) return false
  return ALLOWED_PATHS.has(parsed.pathname)
}

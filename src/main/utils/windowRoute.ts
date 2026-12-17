/**
 * 窗口路由校验（审查 2026-12-17 P3）。
 *
 * `create-new-window` 以前对 route 不做任何校验，任意字符串会经 `navigate-to-route`
 * 事件送进渲染层路由。这里限定为「应用内路径 + 常见 query 字符」，
 * 覆盖现有唯一调用 `/photos?boot-view=<encodeURIComponent(...)>`。
 */
const WINDOW_ROUTE_RE = /^\/?[A-Za-z0-9\-_/.?=&%]{1,256}$/

export function isValidWindowRoute(route: unknown): route is string {
  return typeof route === 'string' && WINDOW_ROUTE_RE.test(route)
}

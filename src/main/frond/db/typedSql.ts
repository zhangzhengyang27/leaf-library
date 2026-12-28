/**
 * Frond · better-sqlite3 类型化访问收口（B46 战役核心件）
 *
 * 背景：better-sqlite3 v13 无 bundled types、@types/better-sqlite3 未跟进 v13 ——
 * TS 从 lib/*.js 推断类型，所有 prepare()/run()/get()/all() 返回 any，
 * 全仓 no-unsafe-* 家族因此有 2,400+ 条（docs/BUGS.md B46）。
 *
 * 本文件是**全仓唯一**触达裸 statement 返回值的地方：调用方拿到的一切都是
 * 显式泛型参数给出的类型。做法 = 把「行形状」的责任交给调用点的泛型参数，
 * 裸 any 的转换集中在这里一次性豁免（行数固定、有测试、有审查注释）。
 * 棘轮（scripts/unsafe-ratchet.mjs）保证仓内其它文件不再新增 unsafe。
 *
 * 语义与 better-sqlite3 完全一致：错误照抛（不吞），不包事务。
 */

import type Database from 'better-sqlite3'

type SqlStmt<Row = unknown> = Database.Statement<Row>

export interface SqlDb {
  prepare<Row = unknown>(sql: string): SqlStmt<Row>
  exec(sql: string): void
  transaction<TArgs extends unknown[], T>(fn: (...args: TArgs) => T): (...args: TArgs) => T
}

/** 把裸 Database 包成泛型 facade；运行时零包装（直通原 handle） */
export function sqlFacade(db: unknown): SqlDb {
  return db as SqlDb
}

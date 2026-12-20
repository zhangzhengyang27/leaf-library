/**
 * Frond 模块数据库连接兼容层：所有 Frond 仓库统一通过应用域库 `leaf-app.db` 访问。
 */
import { appDatabase } from '../../db/appDatabase'

export const database = {
  get handle() {
    return appDatabase.handle
  },
  get maybeHandle() {
    return appDatabase.maybeHandle
  }
}

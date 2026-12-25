/**
 * 智能夹读取与计数（M4 嵌套 + B-08 计数缓存）：
 * 祖先链逐夹编译 WHERE，计数结果按「库 + 规则版本 + 祖先链 + 写入代数」缓存 15 秒。
 */
import { photoRepository, type Photo } from '../db/repos/PhotoRepository'
import { smartAlbumRepository } from '../db/repos/SmartAlbumRepository'
import {
  buildSmartAlbumWhere,
  type CompiledWhere,
  type SmartAlbumRules
} from '../db/smartAlbumRules'
import { activeRoot } from '../modules/libraryRegistry'
import { applySemanticQuery } from '../services/semanticRules'

/** 智能夹计数缓存（按库、规则版本、写入代数、TTL 失效） */
export class SmartAlbumReadService {
  private readonly smartAlbumCountCache = new Map<
    string,
    { value: number; version: number; expiresAt: number }
  >()
  private static readonly SMART_COUNT_TTL_MS = 15_000

  /**
   * M4 嵌套智能夹：把「待定父级 + 排除自己」的祖先链逐夹编译成 WHERE 片段。
   * 每夹独立走 buildSmartAlbumWhere（v2 嵌套组/正则照常编译，组深度/节点数闸
   * 逐夹生效——祖先链是另一维度，不占 SMART_ALBUM_MAX_DEPTH 名额）；
   * 语义条件逐夹解析（祖先带 semanticQuery 时同样 fail-closed）；
   * 空规则父级编译为 1=1，天然不约束。祖先链深度不设上限（写路径环防护已挡死成环）。
   */
  private async ancestorWheresFor(
    parentId: string | null | undefined,
    excludeId?: string
  ): Promise<CompiledWhere[]> {
    const chain = smartAlbumRepository.getAncestorChain(parentId, excludeId)
    const parts: CompiledWhere[] = []
    for (const ancestor of chain) {
      parts.push(buildSmartAlbumWhere(await applySemanticQuery(ancestor.rules)))
    }
    return parts
  }

  /**
   * 打开智能夹取数（也是侧栏内容的「计数通道」：打开父夹看到的数量 = 父夹自身
   * 规则的命中，不叠加任何子级——Eagle 口径如此）。
   * M4：子级命中 = 子级规则 AND 全部祖先规则（逐夹编译后求交）。
   */
  async getSmartAlbumPhotos(id: string): Promise<Photo[]> {
    const album = smartAlbumRepository.getById(id)
    if (!album) return []
    const ancestorWheres = await this.ancestorWheresFor(album.parentId, album.id)
    return photoRepository.queryByRules(await applySemanticQuery(album.rules), ancestorWheres)
  }

  /**
   * B-08：侧栏智能夹计数。异步 COUNT(*)，按「库 + 规则版本 + 祖先链 + 写入代数」
   * 缓存 15 秒；任何写操作会让 `total_changes` 增长，下一轮自然重算。
   * 批量入口一次调用只取一次 dataVersion，避免逐夹查版本。
   */
  async countSmartAlbums(ids: string[]): Promise<Record<string, number>> {
    const version = photoRepository.dataVersion()
    const nowTs = Date.now()
    const out: Record<string, number> = {}
    for (const id of ids) {
      const album = smartAlbumRepository.getById(id)
      if (!album) {
        out[id] = 0
        continue
      }
      const chain = smartAlbumRepository.getAncestorChain(album.parentId, album.id)
      const cacheKey = [
        activeRoot(),
        id,
        album.updatedAt,
        chain.map((a) => `${a.id}:${a.updatedAt}`).join(','),
        version
      ].join('|')
      const hit = this.smartAlbumCountCache.get(cacheKey)
      if (hit && hit.expiresAt > nowTs) {
        out[id] = hit.value
        continue
      }
      const ancestorWheres = await this.ancestorWheresFor(album.parentId, album.id)
      const rules = await applySemanticQuery(album.rules)
      const value = photoRepository.countByRules(rules, ancestorWheres)
      this.smartAlbumCountCache.set(cacheKey, {
        value,
        version,
        expiresAt: nowTs + SmartAlbumReadService.SMART_COUNT_TTL_MS
      })
      out[id] = value
    }
    // 防手滑传超大列表把进程内存撑住：只保留最近 500 条的缓存
    if (this.smartAlbumCountCache.size > 500) {
      const keys = [...this.smartAlbumCountCache.keys()]
      for (const k of keys.slice(0, this.smartAlbumCountCache.size - 500))
        this.smartAlbumCountCache.delete(k)
    }
    return out
  }

  /**
   * 规则试运行（编辑智能文件夹时实时预览结果数）。
   * M4：scope 带待定父级时预览按「子级 AND 该父级的祖先链」口径——与保存后打开
   * 该夹看到的一致（编辑既有夹时 excludeId 把自己摘出链条，防自引用）；
   * 不带 scope 走纯规则求值（旧调用方语义不变）。
   * 语义条件（若有）在进 SQL 前解析成 id 快照；模型未就绪时按 fail-closed 出空。
   */
  async queryPhotosByRules(
    rules: SmartAlbumRules,
    scope?: { parentId?: string | null; excludeId?: string }
  ): Promise<Photo[]> {
    if (!scope) {
      return photoRepository.queryByRules(await applySemanticQuery(rules))
    }
    const ancestorWheres = await this.ancestorWheresFor(scope.parentId, scope.excludeId)
    return photoRepository.queryByRules(await applySemanticQuery(rules), ancestorWheres)
  }
}

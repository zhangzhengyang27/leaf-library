import { randomUUID } from 'node:crypto'
import {
  photoRepository,
  type Photo,
  type PhotoProcessingResult,
  type PhotoRepository
} from '../db/repos/PhotoRepository'
import { smartAlbumRepository, type SmartAlbum } from '../db/repos/SmartAlbumRepository'
import {
  photoFolderRepository,
  type FolderDeleteSnapshot,
  type PhotoFolder
} from '../db/repos/PhotoFolderRepository'
import type { FolderDeleteImpact, FolderDeleteResult } from '@shared/types'
import {
  buildSmartAlbumWhere,
  type CompiledWhere,
  type SmartAlbumRules
} from '../db/smartAlbumRules'
import { activeRoot, activeSubdir } from '../modules/libraryRegistry'
import {
  copyFileSync,
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  realpathSync,
  rmSync,
  statSync,
  unlinkSync,
  utimesSync
} from 'fs'
import { hashFileStreaming } from '../utils/fileHash'
import { basename, isAbsolute, join } from 'path'
import { isInsideOrEqual } from '../utils/pathContainment'
import { sanitizeFileNameBase } from '@shared/filename'
import { uniqueFilePath } from '../utils/screenshotFile'
import { planLibraryMoveRepair } from '../utils/libraryMoveRepair'
import { isBundlePath, isSensitiveImportPath } from '../utils/pathPolicy'
import { applySemanticQuery, stripSemanticSnapshot } from '../services/semanticRules'
import { readXmpSidecar } from '../services/xmpSidecar'

export type { Photo, SmartAlbum, SmartAlbumRules, PhotoFolder }

/** 导入时可随路径带的元数据（拷贝入库后按「目标路径」重键传给仓库层） */
export interface ImportMeta {
  width?: number
  height?: number
  fileSize?: number
  createdAt?: number
  modifiedAt?: number
  source?: string
  kind?: import('@shared/assetTypes').AssetKind
  sourceUrl?: string
  description?: string
  /** copy 模式：这条素材的原文件路径 */
  sourcePath?: string
  /** copy 模式：原文件的出生时间。副本的 birthtime 是导入那一刻，不带就会改掉「创建日期」 */
  fsCreatedAt?: number
}

/** C-14：重复导入策略（skip = 旧行为） */
export type { ImportDuplicatePolicy } from '@shared/importTypes'
import type { ImportDuplicatePolicy } from '@shared/importTypes'

/** C-15：逐文件导入失败回调 */
export interface ImportAddOptions {
  duplicatePolicy?: ImportDuplicatePolicy
  /** 被拒绝/拷贝失败/不可达的逐文件原因 */
  onFailure?: (path: string, reason: string) => void
  /** 命中已存在（skip / metadataOnly）或被替换的逐文件结果 */
  onSkipped?: (path: string, reason: string) => void
}

/** 路径存在且是普通文件（非目录/设备/失效路径）；目录拖入库会成为无法预览的死条目 */
function isRegularFile(p: string): boolean {
  try {
    return lstatSync(p).isFile()
  } catch {
    return false
  }
}

/** 单条入库的路径防线：必须是绝对路径的普通文件，且非凭据/私钥类敏感文件 */
function assertImportablePath(p: string): void {
  if (typeof p !== 'string' || !isAbsolute(p)) {
    throw new Error(`导入路径必须是绝对路径：${p}`)
  }
  if (isSensitiveImportPath(p)) {
    throw new Error(`出于安全考虑，不允许导入凭据/私钥类文件：${basename(p)}`)
  }
  if (!isRegularFile(p) && !isBundlePath(p)) {
    throw new Error(`不是可导入的普通文件：${p}`)
  }
}

/**
 * PhotoDataStore — 5-7 纯转发层。
 */
export class PhotoDataStore {
  private readonly folderDeleteUndo = new Map<
    string,
    { snapshot: FolderDeleteSnapshot; expiresAt: number; libraryRoot: string }
  >()
  /** 提示条承诺 10 秒；主进程多留 2 秒，兜住渲染层排队/IPC 延迟 */
  private static readonly FOLDER_DELETE_UNDO_TTL_MS = 12_000
  private static readonly FOLDER_DELETE_UNDO_MAX = 10
  /** B-08：智能夹计数缓存（按库、规则版本、写入代数、TTL 失效） */
  private readonly smartAlbumCountCache = new Map<
    string,
    { value: number; version: number; expiresAt: number }
  >()
  private static readonly SMART_COUNT_TTL_MS = 15_000

  getPhotos(): Photo[] {
    return photoRepository.getPhotos()
  }

  getPhotoByPath(filePath: string): Photo | undefined {
    return photoRepository.getPhotoByPath(filePath)
  }

  /** 含回收站软删行（回收站素材预览走 image://video://rawfile:// 与 readTextFile 时用） */
  getPhotoByPathIncludingDeleted(filePath: string): Photo | undefined {
    return photoRepository.getPhotoByPathIncludingDeleted(filePath)
  }

  getPhotoById(id: string): Photo | undefined {
    return photoRepository.getPhotoById(id)
  }

  addPhoto(filePath: string, metadata?: { width?: number; height?: number }): Photo {
    assertImportablePath(filePath)
    return photoRepository.addPhoto(filePath, metadata)
  }

  addPhotos(
    filePaths: string[],
    metadataMap?: Map<string, ImportMeta>,
    options?: ImportAddOptions
  ): Photo[] {
    // 入口统一校验：非字符串/相对路径/目录与失效路径跳过；凭据/私钥类敏感文件
    // 拒绝入库（防「先入库再经 image:// 读内容」绕过协议白名单）。单个不合法不中断整批。
    const importable: string[] = []
    for (const p of filePaths) {
      if (typeof p !== 'string' || !isAbsolute(p)) {
        console.warn('[PhotoDataStore] addPhotos 跳过非法路径:', p)
        options?.onFailure?.(String(p), '不是绝对路径')
        continue
      }
      if (isSensitiveImportPath(p)) {
        console.warn('[PhotoDataStore] addPhotos 拒绝导入敏感文件:', p)
        options?.onFailure?.(p, '凭据/私钥类文件禁止导入')
        continue
      }
      // bundle（.app/.framework/…）按单个素材项入库，不是普通文件
      if (!isRegularFile(p) && !isBundlePath(p)) {
        console.warn('[PhotoDataStore] addPhotos 跳过非普通文件:', p)
        options?.onFailure?.(p, '不是可导入的普通文件（目录/设备/失效路径）')
        continue
      }
      // B-20：0 字节文件入库只会得到空缩略图/坏卡片，入口直接拒绝并给原因
      try {
        if (statSync(p).size === 0) {
          console.warn('[PhotoDataStore] addPhotos 跳过空文件:', p)
          options?.onFailure?.(p, '文件为空（0 字节）')
          continue
        }
      } catch {
        options?.onFailure?.(p, '无法读取文件大小（不可达/权限不足）')
        continue
      }
      importable.push(p)
    }
    return this.addPhotosInner(importable, metadataMap, options)
  }

  private addPhotosInner(
    filePaths: string[],
    metadataMap?: Map<string, ImportMeta>,
    options?: ImportAddOptions
  ): Photo[] {
    // D-020：入库即拷贝进库（Eagle 语义）。库内已有文件与不可达文件保持原样
    const policy = options?.duplicatePolicy ?? 'skip'
    const mapped: string[] = []
    /** 本次调用新拷贝进库的目标文件（只删确实没落库的那些） */
    const copiedTargets: string[] = []
    /** C-14 replace：已存在的行换绑到新副本（保留标签/评分/文件夹等元数据） */
    const replacedPhotos: Photo[] = []
    // 元数据按「目标路径」重键：拷贝项补 source_path，未拷贝项透传原元数据。
    // 注意 metadataMap 常为 undefined（拖拽/监控导入），此时也要建表——否则 source_path 丢失。
    const remappedMeta = new Map<string, ImportMeta>()
    let anyCopied = false
    // 同批内同一路径先去重：不去重会拷出两份副本、建出两行（mapped=[c1,c2]）
    for (const p of new Set(filePaths)) {
      const origMeta = metadataMap?.get(p)
      // 库内文件 + keepBoth：仍然允许再拷一份副本（用户明确要「保留两者」）
      if ((this.isInsideLibrary(p) && policy !== 'keepBoth') || !existsSync(p)) {
        if (origMeta) remappedMeta.set(p, origMeta)
        mapped.push(p)
        continue
      }
      // 两种"这个原文件其实已经在库里"：D-020 之前按引用入库的行（file_path 就是它），
      // 以及拷贝入库后再导入的行（file_path 是副本，只能按 source_path 认）
      const known =
        photoRepository.getPhotoByPathIncludingDeleted(p) ??
        photoRepository.getPhotoBySourcePathIncludingDeleted(p)
      if (known) {
        if (policy === 'skip') {
          options?.onSkipped?.(p, '已在库中，已跳过')
          mapped.push(known.filePath)
          if (origMeta) remappedMeta.set(known.filePath, origMeta)
          continue
        }
        if (policy === 'metadataOnly') {
          // 只补缺失的宽高，不新建行、不动文件
          if (origMeta?.width != null || origMeta?.height != null) {
            photoRepository.updatePhoto(known.id, {
              width: known.width ?? origMeta?.width,
              height: known.height ?? origMeta?.height
            })
          }
          options?.onSkipped?.(p, '已在库中，仅更新元数据')
          mapped.push(known.filePath)
          if (origMeta) remappedMeta.set(known.filePath, origMeta)
          continue
        }
        if (policy === 'replace') {
          const replied = this.replaceExistingFromSource(known, p, origMeta)
          if (replied) {
            replacedPhotos.push(replied)
            options?.onSkipped?.(p, '已替换库中同源素材（保留原标签/评分）')
          } else {
            options?.onFailure?.(p, '替换失败：无法拷贝或写入库')
          }
          continue
        }
        // keepBoth 落到下面：强制再拷一份新副本
      }
      // 副本的 birthtime 是"这一刻"，直接 stat 会把创建日期/修改日期改写成导入时间
      // （「创建日期」排序与「修改日期」条件都吃这两列）→ 原文件的出生时间随元数据带进去，
      // mtime/atime 由 copyIntoLibrary 用 utimesSync 落回副本
      let originBirth: number | undefined
      try {
        const st = statSync(p)
        if (st.birthtimeMs > 0) originBirth = Math.round(st.birthtimeMs)
      } catch {
        /* 不可达就不带 */
      }
      const copied = this.copyIntoLibrary(p)
      if (copied) {
        mapped.push(copied)
        copiedTargets.push(copied)
        anyCopied = true
        remappedMeta.set(copied, {
          ...origMeta,
          sourcePath: p,
          // 调用方显式带来的出生时间优先（Eagle btime 等），否则取原文件 stat
          fsCreatedAt: origMeta?.fsCreatedAt ?? originBirth
        })
      } else {
        // C-15：拷贝失败不再回退成库外引用行——那会让「导入成功」的条目一点开就断链。
        console.warn('[PhotoDataStore] 拷贝入库失败，跳过:', p)
        options?.onFailure?.(p, '复制到素材库失败（权限/磁盘/文件被占用）')
      }
    }
    try {
      const added = photoRepository.addPhotos(
        mapped,
        anyCopied || remappedMeta.size > 0 ? remappedMeta : undefined
      )
      return [...replacedPhotos, ...added]
    } catch (err) {
      // 只删「确实没落库」的副本：addPhotos 按 200 条一批分别提交，无条件回滚会把
      // 已提交行的文件一起删掉，那些行当场变断链
      for (const t of copiedTargets) {
        try {
          if (existsSync(t) && !photoRepository.getPhotoByPath(t)) unlinkSync(t)
        } catch {
          /* 删不掉就留给断链扫描 */
        }
      }
      throw err
    }
  }

  /** C-14 replace：把已有行换绑到源文件的新副本，保留标签/评分/文件夹/描述 */
  private replaceExistingFromSource(
    existing: Photo,
    srcPath: string,
    meta?: ImportMeta
  ): Photo | undefined {
    const copied = this.copyIntoLibrary(srcPath)
    if (!copied) return undefined
    let size = 0
    try {
      size = statSync(copied).size
    } catch {
      /* 0 也可入库 */
    }
    const updated = photoRepository.replaceFile(existing.id, {
      filePath: copied,
      fileName: basename(copied),
      fileSize: size,
      width: meta?.width,
      height: meta?.height
    })
    if (!updated) return undefined
    // 旧副本在库内且换绑成功才删，避免误删用户的原文件
    if (existing.filePath !== copied && this.isInsideLibrary(existing.filePath)) {
      try {
        if (existsSync(existing.filePath)) unlinkSync(existing.filePath)
      } catch {
        /* 留给断链扫描 */
      }
    }
    return updated
  }

  // —— D-020：拷贝式入库 / 断链 ——

  /** 用 path.relative 判定包含关系：旧实现的 `root + '/'` 字符串前缀匹配
   *  在 win32 反斜杠路径上永远匹配不上 → 每次导入都会重复拷贝一份。
   *  两侧都先 realpath：库根可能是个软链（`images` 被链到库外、或 userData 走
   *  /var↔/private/var 那类别名），按字面判会把用户自己的文件算成"库内"，
   *  而「清空回收站」只删判成库内的文件 */
  isInsideLibrary(p: string): boolean {
    return isInsideOrEqual(this.realpath(p), this.realpath(activeRoot()))
  }

  /** 解析软链/别名段；路径不存在时按原样比（新副本本来就还不存在） */
  private realpath(p: string): string {
    try {
      return realpathSync(p)
    } catch {
      return p
    }
  }

  /**
   * copy 落盘：images/YYMM/<原名>；不可达文件返回 null。
   * `nameOverride` 供「创建副本」这类要换个显示名的调用方用（副本.ext），
   * 目的是一次就拷到位，不要让调用方自己拼路径绕开重名探测。
   *
   * 名字**保持原样**（重名才追加 ` 2`）：库内路径的唯一性是目录给的（按月的 YYMM 分桶
   * + 重名探测），而 file_name 是卡片/检查器直接显示的那一行——早期实现给每个副本加
   * `<uuid8>_` 前缀，结果是用户导入的东西在界面上全长着乱码前缀的名字。
   * Eagle 同理：原件按原名存在 `<库>/images/<id>.info/` 里。
   */
  copyIntoLibrary(srcPath: string, nameOverride?: string): string | null {
    const root = activeRoot()
    if (!existsSync(srcPath)) return null
    const d = new Date()
    const yymm = `${String(d.getFullYear()).slice(2)}${String(d.getMonth() + 1).padStart(2, '0')}`
    const dir = join(root, 'images', yymm)
    mkdirSync(dir, { recursive: true })
    const origBase = nameOverride ?? basename(srcPath)
    const dot = origBase.lastIndexOf('.')
    const stem = sanitizeFileNameBase(dot > 0 ? origBase.slice(0, dot) : origBase) || 'file'
    const ext = dot > 0 ? origBase.slice(dot) : ''
    const dest = uniqueFilePath(dir, stem, ext)
    try {
      // .app / .framework 这类 bundle 是按「单个素材项」入库的（pathPolicy 同源），
      // copyFileSync 对目录必抛 EISDIR → 以前会静默留成库外引用行，迁移时每次数成 failed
      if (isBundlePath(srcPath)) cpSync(srcPath, dest, { recursive: true })
      else copyFileSync(srcPath, dest)
      // 时间戳回到原文件：副本的 mtime 是这一刻，而「修改日期」筛选/排序吃 fs_modified_at
      try {
        const st = statSync(srcPath)
        utimesSync(dest, st.atime, st.mtime)
      } catch {
        /* 时间戳尽力而为 */
      }
      return dest
    } catch (err) {
      console.error('[PhotoDataStore] copy-into-library failed:', srcPath, err)
      // 拷到一半失败（bundle 尤其可能）不要把半个目录留在库里
      try {
        if (existsSync(dest)) rmSync(dest, { recursive: true, force: true })
      } catch {
        /* 清不掉就交给断链扫描 */
      }
      return null
    }
  }

  /** 断链扫描：标记丢失/恢复出现，分批让出事件循环 */
  async scanMissing(): Promise<{
    missing: number
    restored: number
    scanned: number
    /** 扫完之后**当前**断链条目总数：missing 只报本次新标记的，重复扫描时会是 0 */
    remaining: number
  }> {
    const rows = photoRepository.listAllForStorageScan()
    let missing = 0
    let restored = 0
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i]
      const ok = existsSync(r.filePath)
      if (!ok && r.missingAt == null) {
        photoRepository.setMissing(r.id, Date.now())
        missing += 1
      } else if (ok && r.missingAt != null) {
        photoRepository.setMissing(r.id, null)
        restored += 1
      }
      if (i % 500 === 499) await new Promise((res) => setTimeout(res, 0))
    }
    return {
      missing,
      restored,
      scanned: rows.length,
      remaining: photoRepository.listMissingIds().length
    }
  }

  /**
   * 把所有断链条目软删进回收站（可还原，不是真删）。
   *
   * 为什么要这个入口：一次误删/换盘之后库里可能几千条 missing_at，用户只能逐条看到
   * 「⚠ 丢失」徽章，没有任何办法把这一堆清出视野。软删是可逆的——东西还在回收站，
   * 日后从备份找回文件还能「重新定位」；等真要清空回收站时，missing 的行磁盘上本来就
   * 没有文件，D-020 那道"只删库内副本"的守卫不会被绕过。
   */
  moveMissingToTrash(): number {
    const ids = photoRepository.listMissingIds()
    if (ids.length === 0) return 0
    return photoRepository.deletePhotos(ids)
  }

  /**
   * 重新定位丢失素材（要求新路径存在）。
   * D-020：选中的新文件在库外时先拷进库、把出处记进 source_path，而不是把行换绑到
   * 库外路径——后者等于趁用户修一次断链，悄悄把这条素材退回引用形态。
   */
  relinkPhoto(id: string, newPath: string): Photo | undefined {
    if (!existsSync(newPath)) throw new Error('新文件不存在')
    if (!this.isInsideLibrary(newPath)) {
      const copied = this.copyIntoLibrary(newPath)
      if (copied) return photoRepository.relinkPhoto(id, copied, newPath)
      console.warn('[PhotoDataStore] relink 拷贝入库失败，退回换绑原路径:', newPath)
    }
    return photoRepository.relinkPhoto(id, newPath)
  }

  /**
   * B-15：批量重定位——选一个目录，按文件名（大小写不敏感）匹配断链素材；
   * 同名多份时优先文件大小一致的那份。匹配到的走单条 relinkPhoto（保留元数据）。
   */
  async relinkMissingFromFolder(root: string): Promise<{
    matched: number
    unmatched: number
    failed: number
    unmatchedNames: string[]
  }> {
    if (!existsSync(root)) throw new Error('目录不存在')
    const files: Array<{ path: string; name: string; size: number }> = []
    const walk = (dir: string, depth: number): void => {
      if (depth > 8 || files.length >= 20_000) return
      let entries: Array<{ name: string; isDirectory(): boolean; isFile(): boolean }>
      try {
        entries = readdirSync(dir, { withFileTypes: true })
      } catch {
        return
      }
      for (const entry of entries) {
        const p = join(dir, entry.name)
        if (entry.isDirectory()) walk(p, depth + 1)
        else if (entry.isFile()) {
          try {
            const st = statSync(p)
            files.push({ path: p, name: entry.name.normalize('NFC').toLowerCase(), size: st.size })
          } catch {
            /* 单文件读不到不阻塞整批 */
          }
        }
      }
    }
    walk(root, 0)

    const byName = new Map<string, Array<{ path: string; size: number }>>()
    for (const f of files) {
      const arr = byName.get(f.name)
      if (arr) arr.push({ path: f.path, size: f.size })
      else byName.set(f.name, [{ path: f.path, size: f.size }])
    }

    const missing = photoRepository.listMissingDetails()
    let matched = 0
    let failed = 0
    const unmatchedNames: string[] = []
    const usedPaths = new Set<string>()
    const unmatchedRows: typeof missing = []
    for (const row of missing) {
      const key = row.fileName.normalize('NFC').toLowerCase()
      const candidates = byName.get(key)
      if (!candidates || candidates.length === 0) {
        unmatchedRows.push(row)
        continue
      }
      // 大小一致优先；没有大小信息时取第一份
      let idx = 0
      if (row.fileSize && row.fileSize > 0) {
        const exact = candidates.findIndex((c) => c.size === row.fileSize)
        if (exact >= 0) idx = exact
      }
      const chosen = candidates.splice(idx, 1)[0]
      try {
        this.relinkPhoto(row.id, chosen.path)
        usedPaths.add(chosen.path)
        matched += 1
      } catch {
        failed += 1
      }
    }

    // B-15：文件名对不上（用户改过名/批量导出重命名）时，用内容 md5 兜底。
    // 只对「大小一致且还没被占用」的候选做流式哈希，避免整个目录全量读一遍。
    const hashCache = new Map<string, string>()
    for (const row of unmatchedRows) {
      if (!row.hash) {
        unmatchedNames.push(row.fileName)
        continue
      }
      const candidates = files.filter(
        (f) => !usedPaths.has(f.path) && (!row.fileSize || f.size === row.fileSize)
      )
      let found: string | null = null
      for (const candidate of candidates) {
        try {
          let digest = hashCache.get(candidate.path)
          if (!digest) {
            digest = await hashFileStreaming(candidate.path)
            hashCache.set(candidate.path, digest)
          }
          if (digest === row.hash) {
            found = candidate.path
            break
          }
        } catch {
          /* 单文件读不到继续找 */
        }
      }
      if (!found) {
        unmatchedNames.push(row.fileName)
        continue
      }
      try {
        this.relinkPhoto(row.id, found)
        usedPaths.add(found)
        matched += 1
      } catch {
        failed += 1
      }
    }

    return {
      matched,
      unmatched: unmatchedNames.length,
      failed,
      unmatchedNames: unmatchedNames.slice(0, 50)
    }
  }

  /**
   * F17：库目录移动修复——missing 素材按「旧根相对路径 → 新根」批量重映射。
   * dryRun 只返回可修复数；oldRoot 由用户选择（原库目录）。
   */
  repairMovedLibrary(
    oldRoot: string,
    dryRun: boolean
  ): {
    missing: number
    repairable: number
    repaired: number
  } {
    const newRoot = activeRoot()
    const missing = photoRepository.listMissing()
    const plan = planLibraryMoveRepair(
      missing.map((m) => ({ id: m.id, filePath: m.filePath })),
      oldRoot,
      newRoot,
      existsSync
    )
    if (!dryRun && plan.length > 0) {
      photoRepository.relinkBatch(plan)
    }
    return { missing: missing.length, repairable: plan.length, repaired: dryRun ? 0 : plan.length }
  }

  /**
   * 存量迁移器（copy 模式落地）：把库外引用的文件批量拷入 images/YYMM 并换绑。
   * dryRun 只统计；每 50 条一批让出事件循环，幂等（已在库内的自动跳过）。
   */
  /**
   * 把一条素材的文件收进库内（Eagle 语义：编辑动作要落在库自己的副本上）。
   *
   * 为什么必须先这一步：本库此刻 5,178 条素材里有 5,152 条的 file_path 直接指向
   * 桌面上的原文件（导入时没拷贝入库）。就地旋转/翻转等于改写用户散在自己磁盘上的
   * 原始文件，撤销不了——所以编辑类动作一律先 materialize，原文件保持不动，
   * source_path 记下出处。
   *
   * 库根就是当前库目录（legacy 库即 userData，D-020 起支持收库编辑），
   * 拷贝失败才抛错——绝不退化成就地改用户散在磁盘上的原始文件。
   */
  materializeIntoLibrary(photoId: string): string {
    const photo = photoRepository.getPhotoById(photoId)
    if (!photo) throw new Error('素材不存在')
    if (this.isInsideLibrary(photo.filePath)) return photo.filePath
    if (!existsSync(photo.filePath)) throw new Error('素材文件已丢失')
    const dest = this.copyIntoLibrary(photo.filePath)
    if (!dest) throw new Error('拷贝入资源库失败（磁盘空间或权限？）')
    photoRepository.updateMigrationBatch([
      { id: photoId, filePath: dest, fileName: basename(dest), sourcePath: photo.filePath }
    ])
    return dest
  }

  async migrateIntoLibrary(opts: { dryRun: boolean }): Promise<{
    scanned: number
    candidates: number
    totalSize: number
    copied: number
    failed: number
  }> {
    const rows = photoRepository.listAllForStorageScan()
    const candidates: Array<{ id: string; filePath: string; size: number }> = []
    let totalSize = 0
    for (const r of rows) {
      if (this.isInsideLibrary(r.filePath) || !existsSync(r.filePath)) continue
      let size = 0
      try {
        size = statSync(r.filePath).size
      } catch {
        continue
      }
      candidates.push({ id: r.id, filePath: r.filePath, size })
      totalSize += size
    }
    const result = {
      scanned: rows.length,
      candidates: candidates.length,
      totalSize,
      copied: 0,
      failed: 0
    }
    if (opts.dryRun || candidates.length === 0) return result

    let batch: Array<{ id: string; filePath: string; fileName: string; sourcePath: string }> = []
    for (const c of candidates) {
      const dest = this.copyIntoLibrary(c.filePath)
      if (!dest) {
        result.failed += 1
        continue
      }
      batch.push({
        id: c.id,
        filePath: dest,
        fileName: basename(dest),
        sourcePath: c.filePath
      })
      result.copied += 1
      if (batch.length >= 50) {
        photoRepository.updateMigrationBatch(batch)
        batch = []
        await new Promise((res) => setTimeout(res, 0))
      }
    }
    if (batch.length > 0) photoRepository.updateMigrationBatch(batch)
    return result
  }

  updatePhoto(
    id: string,
    updates: Partial<
      Pick<Photo, 'width' | 'height' | 'isFavorite' | 'lastViewedAt' | 'sourceUrl' | 'tags'>
    >
  ): Photo | undefined {
    return photoRepository.updatePhoto(id, updates)
  }

  updatePhotos(
    ids: string[],
    updates: Partial<Pick<Photo, 'rating' | 'description' | 'isFavorite' | 'lastViewedAt'>>
  ): Photo[] {
    return photoRepository.updatePhotos(ids, updates)
  }

  /** round20：替换文件（保留元数据） */
  replaceFile(
    id: string,
    updates: {
      filePath: string
      fileName: string
      fileSize: number
      width?: number
      height?: number
      hash?: string
      phash?: string
      kind?: import('@shared/assetTypes').AssetKind
      durationMs?: number
    }
  ): Photo | undefined {
    return photoRepository.replaceFile(id, updates)
  }

  deletePhoto(id: string): boolean {
    return photoRepository.deletePhoto(id)
  }

  deletePhotos(ids: string[]): number {
    return photoRepository.deletePhotos(ids)
  }

  getPhotosByDateSection(): Map<string, Photo[]> {
    return photoRepository.getPhotosByDateSection()
  }

  getDateSections(): string[] {
    // 轻量 SQL 版（审查 P3-20）：旧实现全量加载 + JS 分组只为取组名列表
    return photoRepository.getDateSections()
  }

  getPhotosByIds(ids: string[]): Photo[] {
    return photoRepository.getPhotosByIds(ids)
  }

  // —— §3 L4 / §2.B 固定入口：未分类 / 最近添加 / 最近查看 ——

  getUnsortedPhotos(): Photo[] {
    return photoRepository.getUnsortedPhotos()
  }

  getRecentPhotos(limit?: number): Photo[] {
    return photoRepository.getRecentPhotos(limit)
  }

  getRecentViewedPhotos(limit?: number): Photo[] {
    return photoRepository.getRecentViewedPhotos(limit)
  }

  sidebarCounts(): { all: number; untagged: number; recentViewed: number } {
    return photoRepository.sidebarCounts()
  }

  setLastViewed(id: string): void {
    photoRepository.setLastViewed(id)
  }

  searchPhotos(query: string, opts?: { alias?: boolean }): Photo[] {
    return photoRepository.searchPhotos(query, opts)
  }

  filterPhotosByTags(tags: string[]): Photo[] {
    return photoRepository.filterPhotosByTags(tags)
  }

  getFavoritePhotos(): Photo[] {
    return photoRepository.getFavoritePhotos()
  }

  toggleFavorite(id: string): Photo | undefined {
    return photoRepository.toggleFavorite(id)
  }

  setRating(id: string, rating: number): Photo | undefined {
    return photoRepository.setRating(id, rating)
  }

  setDescription(id: string, description: string): Photo | undefined {
    return photoRepository.setDescription(id, description)
  }

  addTag(id: string, tag: string): Photo | undefined {
    return photoRepository.addTag(id, tag)
  }

  removeTag(id: string, tag: string): Photo | undefined {
    return photoRepository.removeTag(id, tag)
  }

  addTagToPhotos(ids: string[], tag: string): number {
    return photoRepository.addTagToPhotos(ids, tag)
  }

  removeTagFromPhotos(ids: string[], tag: string): number {
    return photoRepository.removeTagFromPhotos(ids, tag)
  }

  getAllTags(): string[] {
    return photoRepository.getAllTags()
  }

  getPhotoCount(): number {
    return photoRepository.getPhotoCount()
  }

  countOcrPending(): number {
    return photoRepository.countOcrPending()
  }

  /** 阶段 4.5 统计面板：扩展维度聚合 */
  getStatsDetail(): ReturnType<PhotoRepository['getStatsDetail']> {
    return photoRepository.getStatsDetail()
  }

  clearAllPhotos(): void {
    photoRepository.clearAllPhotos()
  }

  // —— 回收站 ——

  getRecycleBinPhotos(): Photo[] {
    return photoRepository.getRecycleBinPhotos()
  }

  restorePhotos(ids: string[]): number {
    return photoRepository.restorePhotos(ids)
  }

  /**
   * 清空回收站：删行 + 删**库内**副本（Eagle 也是这一步才真删字节）。
   * 只删落在库根内的普通文件——D-020 之前入库的引用式素材，它的 file_path 就是
   * 用户自己磁盘上的原件，清空回收站不该把它删了；原件留给用户自己处置，
   * 素材行没了就是库里没了。返回被清理的 photoId（调用方负责缩略图目录）。
   */
  clearRecycleBin(): string[] {
    const doomed = photoRepository.getRecycleBinPhotos()
    const ids = photoRepository.clearRecycleBin()
    for (const p of doomed) {
      if (!this.isInsideLibrary(p.filePath)) continue
      try {
        if (lstatSync(p.filePath).isFile()) unlinkSync(p.filePath)
      } catch {
        /* 删不掉留给断链扫描标记 */
      }
    }
    return ids
  }

  /** B-13：按保留期清理回收站（days<=0 = 不清理），字节删除口径与 clearRecycleBin 一致 */
  purgeRecycleBinOlderThan(days: number): string[] {
    if (!Number.isFinite(days) || days <= 0) return []
    const doomed = photoRepository.getRecycleBinPhotos()
    const ids = photoRepository.purgeRecycleBinOlderThan(days)
    if (ids.length === 0) return []
    const set = new Set(ids)
    for (const p of doomed) {
      if (!set.has(p.id) || !this.isInsideLibrary(p.filePath)) continue
      try {
        if (lstatSync(p.filePath).isFile()) unlinkSync(p.filePath)
      } catch {
        /* 删不掉留给断链扫描标记 */
      }
    }
    return ids
  }

  // —— 智能文件夹 ——

  listSmartAlbums(): SmartAlbum[] {
    return smartAlbumRepository.list()
  }

  createSmartAlbum(name: string, rules: SmartAlbumRules, parentId?: string | null): SmartAlbum {
    return smartAlbumRepository.create(name, stripSemanticSnapshot(rules), parentId)
  }

  updateSmartAlbum(
    id: string,
    updates: { name?: string; rules?: SmartAlbumRules; parentId?: string | null }
  ): SmartAlbum | undefined {
    if (!updates.rules) return smartAlbumRepository.update(id, updates)
    return smartAlbumRepository.update(id, {
      ...updates,
      rules: stripSemanticSnapshot(updates.rules)
    })
  }

  /** M4：移动智能夹到目标父级（null = 根级）；环防护在 repo（中文错误直出 toast） */
  moveSmartAlbum(id: string, parentId: string | null): SmartAlbum | undefined {
    return smartAlbumRepository.moveTo(id, parentId)
  }

  deleteSmartAlbum(id: string): boolean {
    return smartAlbumRepository.remove(id)
  }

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
        expiresAt: nowTs + PhotoDataStore.SMART_COUNT_TTL_MS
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

  // —— 文件夹分组（五期） ——

  listPhotoFolders(): ReturnType<PhotoDataStore['listFoldersSafe']> {
    return this.listFoldersSafe()
  }

  createPhotoFolder(name: string, parentId?: string | null): PhotoFolder {
    return photoFolderRepository.create(name, parentId)
  }

  renamePhotoFolder(id: string, name: string): PhotoFolder | undefined {
    return photoFolderRepository.update(id, { name })
  }

  getFolderDeleteImpact(id: string): FolderDeleteImpact | null {
    return photoFolderRepository.getDeleteImpact(id)
  }

  /**
   * 删除文件夹并生成撤销快照（B-02，提示条 10 秒）。
   * 快照只在主进程内存里，密码密文不跨 IPC；撤销窗口过后自动淘汰。
   */
  deletePhotoFolder(id: string, deleteImages = false): FolderDeleteResult {
    const impact = photoFolderRepository.getDeleteImpact(id)
    if (!impact) return { ok: false }
    const snapshot = photoFolderRepository.snapshotForDelete(id)
    const ok = photoFolderRepository.remove(id, deleteImages)
    if (!ok || !snapshot) return { ok }

    this.pruneFolderDeleteUndo()
    const undoToken = randomUUID()
    this.folderDeleteUndo.set(undoToken, {
      snapshot,
      expiresAt: Date.now() + PhotoDataStore.FOLDER_DELETE_UNDO_TTL_MS,
      // 撤销 token 只在删它的那个库里有效：切库后不能把旧库结构写进新库
      libraryRoot: activeRoot()
    })
    // 只保留最近 N 个快照：批量删文件夹时不无限占内存
    while (this.folderDeleteUndo.size > PhotoDataStore.FOLDER_DELETE_UNDO_MAX) {
      const oldest = this.folderDeleteUndo.keys().next().value
      if (!oldest) break
      this.folderDeleteUndo.delete(oldest)
    }
    return { ok: true, undoToken, impact }
  }

  /** 撤销文件夹删除：快照不存在/过期/已切库/目标 id 已被占用时返回 false */
  restorePhotoFolder(undoToken: string): boolean {
    const entry = this.folderDeleteUndo.get(undoToken)
    if (!entry) return false
    this.folderDeleteUndo.delete(undoToken)
    if (entry.expiresAt < Date.now()) return false
    if (entry.libraryRoot !== activeRoot()) return false
    return photoFolderRepository.restoreDeleteSnapshot(entry.snapshot)
  }

  private pruneFolderDeleteUndo(): void {
    const ts = Date.now()
    for (const [token, entry] of this.folderDeleteUndo) {
      if (entry.expiresAt < ts) this.folderDeleteUndo.delete(token)
    }
  }

  assignPhotosToFolder(folderId: string | null, photoIds: string[]): number {
    const n = photoFolderRepository.assignPhotos(folderId, photoIds)
    // 二十四轮（Eagle 设置自动标签）：素材归入文件夹时自动补打文件夹规则内的标签
    if (folderId && n > 0) {
      for (const tag of photoFolderRepository.getAutoTags(folderId)) {
        try {
          photoRepository.addTagToPhotos(photoIds, tag)
        } catch {
          /* 单个标签失败不阻断归组 */
        }
      }
    }
    return n
  }

  /** 二十四轮：移动文件夹（改父级，null=根级；含防环校验） */
  movePhotoFolder(id: string, parentId: string | null): void {
    photoFolderRepository.move(id, parentId)
  }

  /** 二十四轮：文件夹 emoji 图标 */
  setFolderIcon(id: string, icon: string | null): void {
    photoFolderRepository.setIcon(id, icon)
  }

  /** F10：自由网格摆放读取 */
  getFreeformPositions(
    folderId: string
  ): Array<{ photoId: string; x: number; y: number; scale: number }> {
    return photoFolderRepository.getFreeformPositions(folderId)
  }

  /** F10：自由网格摆放覆盖式保存 */
  setFreeformPositions(
    folderId: string,
    items: Array<{ photoId: string; x: number; y: number; scale: number }>
  ): void {
    photoFolderRepository.setFreeformPositions(folderId, items)
  }

  /** 二十四轮：读取文件夹自动标签规则 */
  getFolderAutoTags(id: string): string[] {
    return photoFolderRepository.getAutoTags(id)
  }

  /** 二十四轮：保存自动标签规则，并立即应用到文件夹内现有素材 */
  setFolderAutoTags(id: string, tags: string[]): void {
    const cleaned = [...new Set(tags.map((t) => t.trim()).filter(Boolean))]
    photoFolderRepository.setAutoTags(id, cleaned.length > 0 ? JSON.stringify(cleaned) : null)
    if (cleaned.length === 0) return
    const ids = photoRepository
      .getAll()
      .filter((p) => p.folderId === id)
      .map((p) => p.id)
    for (const tag of cleaned) {
      try {
        photoRepository.addTagToPhotos(ids, tag)
      } catch {
        /* 单个标签失败不阻断保存 */
      }
    }
  }

  getFolderPhotos(folderId: string): Photo[] {
    return photoRepository.getAll().filter((p) => p.folderId === folderId)
  }

  /** D-013 二轮：列表不外泄加密密码体，改发 hasPassword 布尔 */
  listFoldersSafe(): Array<
    import('../db/repos/PhotoFolderRepository').PhotoFolder & { hasPassword?: boolean }
  > {
    return photoFolderRepository.list().map((f) => {
      const { password, ...rest } = f
      return password ? { ...rest, hasPassword: true } : rest
    })
  }

  // —— 批量操作（五期） ——

  /**
   * 批量重命名。**先收库再改名**：renameFiles 是 `renameSync` 真改磁盘，
   * 而 D-020 之前入库的引用行 `file_path` 就是用户散在磁盘上的原件（本库实测 5,152 条
   * 指向 ~/Desktop）——不改这一步，批量重命名等于在用户自己的目录里改他的文件名。
   * 收库失败（原文件已丢）的条目记进 conflicts，让弹窗如实显示"这条没改"。
   */
  renamePhotos(
    items: Array<{ id: string; pattern?: string; start?: number; name?: string }>,
    opts?: { libraryName?: string }
  ): {
    renamed: Array<{ id: string; fileName: string; filePath: string }>
    conflicts: Array<{ id: string; fileName: string }>
  } {
    const safe: typeof items = []
    const conflicts: Array<{ id: string; fileName: string }> = []
    for (const it of items) {
      const photo = photoRepository.getPhotoById(it.id)
      if (!photo) continue
      if (!this.isInsideLibrary(photo.filePath)) {
        try {
          this.materializeIntoLibrary(it.id)
        } catch (err) {
          console.warn('[PhotoDataStore] 改名前收库失败，跳过该条:', photo.filePath, err)
          conflicts.push({ id: photo.id, fileName: photo.fileName })
          continue
        }
      }
      safe.push(it)
    }
    const r = photoRepository.renameFiles(safe, opts)
    return { renamed: r.renamed, conflicts: [...conflicts, ...r.conflicts] }
  }

  /** 转换为 WebP：新文件落 userData/converted，入库为新素材（source='converted'），原文件不动 */
  async convertPhotosToWebP(ids: string[]): Promise<number> {
    return this.convertPhotos(ids, { format: 'webp', quality: 82 })
  }

  /**
   * 批量格式转换（F3，对齐 Eagle 格式转换器）：webp/png/jpg/avif 互转，
   * 可选质量与最大宽度；产物落 userData/converted 入库为新素材，原文件不动。
   * png 无质量参数（sharp 忽略），签名保持统一。
   */
  async convertPhotos(
    ids: string[],
    opts: {
      format: 'webp' | 'png' | 'jpg' | 'avif'
      quality?: number
      maxWidth?: number
      /** B-22：时间戳前缀（默认，防覆盖） / 原文件名-格式（冲突自动加序号） */
      nameMode?: 'timestamp' | 'suffix'
    }
  ): Promise<number> {
    const sharp = (await import('sharp')).default
    const { join } = await import('path')
    const { mkdirSync, writeFileSync } = await import('fs')
    const dir = activeSubdir('converted')
    mkdirSync(dir, { recursive: true })
    const quality = Math.max(1, Math.min(100, Math.round(opts.quality ?? 82)))
    const maxW = opts.maxWidth && opts.maxWidth > 0 ? Math.round(opts.maxWidth) : null
    const ext = `.${opts.format}`
    const fmt = opts.format === 'jpg' ? 'jpeg' : opts.format
    let count = 0
    for (const id of ids) {
      const photo = photoRepository.getPhotoById(id)
      if (!photo || photo.kind !== 'image') continue
      const lower = photo.fileName.toLowerCase()
      // 同格式跳过（jpg 需同时匹配 .jpg/.jpeg）
      const isSameFormat = opts.format === 'jpg' ? /\.jpe?g$/.test(lower) : lower.endsWith(ext)
      if (isSameFormat) continue
      try {
        let pipeline = sharp(photo.filePath)
        if (maxW) pipeline = pipeline.resize({ width: maxW, withoutEnlargement: true })
        const { data: buffer, info } = await pipeline
          .toFormat(fmt, fmt === 'png' ? {} : { quality })
          .toBuffer({ resolveWithObject: true })
        const base = photo.fileName.replace(/\.[^.]+$/, '')
        const outPath =
          opts.nameMode === 'suffix'
            ? uniqueFilePath(dir, `${base}-${opts.format}`, ext)
            : join(dir, `${Date.now()}_${randomUUID().slice(0, 8)}_${base}${ext}`)
        writeFileSync(outPath, buffer)
        photoRepository.addPhoto(outPath, {
          source: 'converted',
          kind: 'image',
          width: info.width,
          height: info.height
        })
        count += 1
      } catch (err) {
        console.error('[PhotoDataStore] convert failed:', id, err)
      }
    }
    return count
  }

  /**
   * M-03：从同名 XMP sidecar 回读评分/描述/关键词。
   * 只覆盖 sidecar 中出现的字段；标签只增不减，避免误删用户在 Leaf 里新增的标签。
   */
  async applyXmpSidecars(ids: string[]): Promise<{
    updated: number
    missing: number
    failed: number
  }> {
    let updated = 0
    let missing = 0
    let failed = 0
    for (const id of ids) {
      try {
        const photo = photoRepository.getPhotoById(id)
        if (!photo) {
          failed += 1
          continue
        }
        const data = readXmpSidecar(photo.filePath)
        if (!data) {
          missing += 1
          continue
        }
        const patch: { rating?: number; description?: string } = {}
        if (data.rating !== undefined) patch.rating = data.rating
        if (data.description !== undefined) patch.description = data.description
        if (Object.keys(patch).length > 0) photoRepository.updatePhotos([id], patch)
        for (const tag of data.tags) photoRepository.addTagToPhotos([id], tag)
        updated += 1
      } catch (err) {
        console.error('[PhotoDataStore] apply xmp failed:', id, err)
        failed += 1
      }
    }
    return { updated, missing, failed }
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

  // —— 以图搜图 / 相似查重（二期） ——

  findSimilarPhotos(photoId: string, threshold = 10): Array<{ photo: Photo; distance: number }> {
    return photoRepository.findSimilarPhotos(photoId, threshold)
  }

  getDuplicatePhotoGroups(
    threshold = 10,
    opts?: { mode?: 'phash' | 'hash'; photoIds?: string[] }
  ): Photo[][] {
    return photoRepository.getDuplicatePhotoGroups(threshold, opts)
  }

  // —— 处理管线（渲染层基本只读，供调试/重跑） ——

  reprocessPhoto(id: string): void {
    photoRepository.setThumbStatus(id, 0)
  }
}

export type { PhotoProcessingResult }

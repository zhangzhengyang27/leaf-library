/**
 * Leaf · 数据库备份 / 还原（迁移中心 UI 用）
 *
 * 设计：
 * - exportDb()：把 leaf.db（含 WAL / SHM）复制到用户选的位置（showSaveDialog）
 * - importDb()：用户选 db 文件，先关 db handle，用其覆盖现有 db，重启应用
 * - factoryReset()：删 leaf.db + WAL + SHM + 重启；下次启动重建数据库
 *
 * 安全策略：
 * - 所有破坏性操作（import / reset）执行后调 app.relaunch() + app.quit()
 * - 用户的「选择路径」通过 dialog 模块，不自己拼路径
 */

import { dialog, app, BrowserWindow } from 'electron'
import { existsSync, copyFileSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { isInsideOrEqual } from '../utils/pathContainment'
import { database } from './database'
import { log } from '../services/LogService'
import { decryptBackupFile, isEncryptedBackupFile } from '../services/BackupEncryption'
import { readBackupManifest, sha256File } from '../services/BackupIntegrity'
import { gunzipFile } from '../utils/gzipFile'
import { activeRoot, activeSubdir } from '../modules/libraryRegistry'
import {
  buildSnapshot,
  describeSnapshot,
  estimateSnapshot,
  restoreSnapshot,
  verifySnapshot,
  type SnapshotSourceDir
} from '../utils/librarySnapshot'

/** I-04：库快照包含的原文件与派生目录（legacy 库也落在同一库根下） */
function snapshotSourceDirs(): SnapshotSourceDir[] {
  const root = activeRoot()
  return [
    { name: 'images', path: join(root, 'images') },
    { name: 'screenshots', path: join(root, 'screenshots') },
    { name: 'thumbs', path: activeSubdir('thumbs') },
    { name: 'wallpaper', path: activeSubdir('wallpaper') },
    { name: 'bookmarks', path: activeSubdir('bookmarks') },
    { name: 'clips', path: activeSubdir('clips') },
    { name: 'converted', path: activeSubdir('converted') },
    // 与 LibraryMigrationService.LIBRARY_SUBDIRS 对齐：裁切参数/转写/外部编辑结果也是用户数据
    { name: 'crops', path: activeSubdir('crops') },
    { name: 'transcripts', path: activeSubdir('transcripts') },
    { name: 'external-edits', path: activeSubdir('external-edits') }
  ]
}

/** 估算快照体积（不选目录，设置页可直接展示） */
export function estimateLibrarySnapshot(): ReturnType<typeof estimateSnapshot> {
  return estimateSnapshot(database.path(), snapshotSourceDirs())
}

/** I-04：创建含原文件的库快照。失败会重新打开 DB，避免应用停在无库状态。 */
export async function createLibrarySnapshot(getMainWindow: () => BrowserWindow | null): Promise<{
  created: boolean
  dir: string | null
  bytes?: number
  files?: number
}> {
  const win = getMainWindow()
  const picked = await dialog.showOpenDialog(win ?? undefined!, {
    title: '选择快照保存位置',
    properties: ['openDirectory', 'createDirectory']
  })
  if (picked.canceled || picked.filePaths.length === 0) {
    return { created: false, dir: null }
  }
  const parentDir = picked.filePaths[0]
  const estimate = estimateSnapshot(database.path(), snapshotSourceDirs())
  const mb = (estimate.bytes / 1024 / 1024).toFixed(1)
  const confirm = await dialog.showMessageBox(win ?? undefined!, {
    type: 'question',
    title: '创建库快照',
    message: `将把数据库、原文件与缩略图复制到所选目录（约 ${mb} MB，${estimate.files} 个文件）。`,
    detail: `目标：${parentDir}\n\n快照期间库会短暂关闭数据库；完成后自动恢复。原文件较多时会占用同等磁盘空间。`,
    buttons: ['开始创建', '取消'],
    defaultId: 0,
    cancelId: 1
  })
  if (confirm.response !== 0) return { created: false, dir: null }

  try {
    database.close()
    const result = await buildSnapshot({
      dbPath: database.path(),
      dirs: snapshotSourceDirs(),
      parentDir,
      appVersion: app.getVersion()
    })
    log.info('dbBackup', `library snapshot created at ${result.dir}`)
    return {
      created: true,
      dir: result.dir,
      bytes: result.manifest.totals.bytes,
      files: result.manifest.totals.files
    }
  } catch (error) {
    database.open()
    log.error('dbBackup', `snapshot failed: ${(error as Error).message}`, error)
    throw error
  }
}

/**
 * I-04：从快照恢复。先校验 SHA256，再确认；现有 DB/目录改名 `.pre-restore-*` 保留。
 * 成功后重启应用。
 */
export async function restoreLibrarySnapshot(getMainWindow: () => BrowserWindow | null): Promise<{
  restored: boolean
  dir: string | null
  backups?: string[]
}> {
  const win = getMainWindow()
  const picked = await dialog.showOpenDialog(win ?? undefined!, {
    title: '选择 Leaf 库快照目录',
    properties: ['openDirectory']
  })
  if (picked.canceled || picked.filePaths.length === 0) {
    return { restored: false, dir: null }
  }
  const snapshotDir = picked.filePaths[0]
  const destRoot = activeRoot()
  const dbTarget = database.path()

  // 快照不能在将被替换的目录里，否则恢复时会把源目录改名
  for (const dir of snapshotSourceDirs()) {
    if (isInsideOrEqual(snapshotDir, dir.path)) {
      throw new Error(`快照目录位于 ${dir.name} 内，请先移动到库外再恢复`)
    }
  }

  const manifest = await verifySnapshot(snapshotDir)
  const confirm = await dialog.showMessageBox(win ?? undefined!, {
    type: 'warning',
    title: '从快照恢复整库',
    message: '将用快照覆盖当前数据库、原文件与缩略图，然后重启应用。',
    detail: `快照：${describeSnapshot(manifest)}\n\n当前库：${destRoot}\n现有数据库与目录会改名保留为 .pre-restore-<时间戳>，不会直接删除；确认恢复？`,
    buttons: ['确认恢复', '取消'],
    defaultId: 1,
    cancelId: 1
  })
  if (confirm.response !== 0) return { restored: false, dir: null }

  try {
    database.close()
    const result = await restoreSnapshot({
      snapshotDir,
      destRoot,
      dbTargetPath: dbTarget
    })
    log.warn('dbBackup', `restored snapshot ${snapshotDir}, relaunching`)
    setTimeout(() => {
      app.relaunch()
      app.quit()
    }, 100)
    return { restored: true, dir: snapshotDir, backups: result.backups }
  } catch (error) {
    database.open()
    log.error('dbBackup', `snapshot restore failed: ${(error as Error).message}`, error)
    throw error
  }
}

/**
 * 把当前 leaf.db 复制到用户选的位置。
 * 返回保存路径（用户取消则 null）。
 */
export async function exportDb(getMainWindow: () => BrowserWindow | null): Promise<string | null> {
  const win = getMainWindow()
  const dbPath = database.path()

  const result = await dialog.showSaveDialog(win ?? undefined!, {
    title: '导出数据库',
    defaultPath: `leaf-${new Date().toISOString().slice(0, 10)}.db`,
    filters: [{ name: 'SQLite 数据库', extensions: ['db'] }],
    properties: ['createDirectory', 'showOverwriteConfirmation']
  })

  if (result.canceled || !result.filePath) return null

  try {
    // 关 db 以确保 WAL flush 到主文件
    database.close()
    copyFileSync(dbPath, result.filePath)
    log.info('dbBackup', `exported db to ${result.filePath}`)
    // 下次 database.handle 访问时会自动 ensureOpen
    return result.filePath
  } catch (e) {
    log.error('dbBackup', `export failed: ${(e as Error).message}`, e)
    throw e
  }
}

/**
 * 用户提供的 db 文件覆盖当前 db。
 * 副作用：重启应用（不重启的话新 db 不会生效）。
 */
export async function importDb(getMainWindow: () => BrowserWindow | null): Promise<{
  imported: boolean
  filePath: string | null
}> {
  const win = getMainWindow()
  const dbPath = database.path()

  const result = await dialog.showOpenDialog(win ?? undefined!, {
    title: '导入数据库',
    filters: [{ name: 'Leaf 数据库/压缩/加密备份', extensions: ['db', 'gz', 'leafbak'] }],
    properties: ['openFile']
  })

  if (result.canceled || result.filePaths.length === 0) {
    return { imported: false, filePath: null }
  }

  const src = result.filePaths[0]
  if (!src || !existsSync(src)) {
    return { imported: false, filePath: null }
  }

  // I-03/H-09：先按 manifest 校验用户选中的原始备份（加密/gzip 的哈希都对应外层文件），
  // 再解密/解压到临时文件；不直接动当前库。
  let tempDir: string | null = null
  let sourcePath = src
  let integrityText = '无 SHA256 manifest（旧备份）'
  try {
    const manifest = readBackupManifest(src)
    if (manifest) {
      const actual = await sha256File(src)
      if (actual === manifest.sha256) {
        integrityText = 'SHA256 校验通过'
      } else {
        const mismatch = await dialog.showMessageBox(win ?? undefined!, {
          type: 'warning',
          title: '备份校验不匹配',
          message: '备份文件的 SHA256 与 manifest 不一致，文件可能损坏或被改动。',
          detail: `期望：${manifest.sha256}\n实际：${actual}\n\n仍要导入吗？`,
          buttons: ['仍然导入', '取消'],
          defaultId: 1,
          cancelId: 1
        })
        if (mismatch.response !== 0) {
          return { imported: false, filePath: null }
        }
        integrityText = 'SHA256 校验不匹配（用户选择仍然导入）'
      }
    }

    if (isEncryptedBackupFile(src)) {
      tempDir = mkdtempSync(join(app.getPath('temp'), 'leaf-db-import-'))
      sourcePath = join(tempDir, 'decrypted.db')
      await decryptBackupFile(src, sourcePath)
      integrityText += '；加密备份已用本机系统密钥解出'
    } else if (/\.gz$/i.test(src)) {
      tempDir = mkdtempSync(join(app.getPath('temp'), 'leaf-db-import-'))
      sourcePath = join(tempDir, 'decompressed.db')
      await gunzipFile(src, sourcePath)
      integrityText += '；gzip 已解压'
    }

    // 二次确认（用户可能误选错文件）
    const confirm = await dialog.showMessageBox(win ?? undefined!, {
      type: 'warning',
      title: '确认导入数据库',
      message: '导入数据库将覆盖当前所有数据，且无法撤销。',
      detail: `即将用：${src}\n校验：${integrityText}\n当前数据：${dbPath}\n\n导入后应用会自动重启。`,
      buttons: ['确认导入', '取消'],
      defaultId: 1,
      cancelId: 1
    })
    if (confirm.response !== 0) {
      if (tempDir) rmSync(tempDir, { recursive: true, force: true })
      return { imported: false, filePath: null }
    }

    // 关 db + 清 WAL/SHM + 拷贝 + 重启
    database.close()
    const walPath = `${dbPath}-wal`
    const shmPath = `${dbPath}-shm`
    if (existsSync(walPath)) rmSync(walPath)
    if (existsSync(shmPath)) rmSync(shmPath)
    copyFileSync(sourcePath, dbPath)
    log.info('dbBackup', `imported db from ${src} (${integrityText}), relaunching`)
    // 延后重启（让 IPC response 回去）
    setTimeout(() => {
      if (tempDir) rmSync(tempDir, { recursive: true, force: true })
      app.relaunch()
      // quit（而非 exit）：让 will-quit 清理（监控/剪藏/截图服务）走完，DB 已在上面显式 close
      app.quit()
    }, 100)
    return { imported: true, filePath: src }
  } catch (e) {
    if (tempDir) rmSync(tempDir, { recursive: true, force: true })
    log.error('dbBackup', `import failed: ${(e as Error).message}`, e)
    throw e
  }
}

/**
 * 恢复出厂：删 leaf.db + WAL + SHM，重启应用。
 * 下次启动自动重建数据库（空 SQLite + dataMigrations() 跳过）。
 */
export async function factoryReset(getMainWindow: () => BrowserWindow | null): Promise<boolean> {
  const win = getMainWindow()
  const dbPath = database.path()

  const confirm = await dialog.showMessageBox(win ?? undefined!, {
    type: 'warning',
    title: '恢复出厂设置',
    message: '此操作将清空所有数据（标签 / 壁纸 / 番茄钟 / 截图 / 录制 / 收藏）。',
    detail: '操作不可撤销。建议先「导出数据库」备份。\n\n确认继续？',
    buttons: ['确认清空', '取消'],
    defaultId: 1,
    cancelId: 1
  })
  if (confirm.response !== 0) return false

  try {
    database.close()
    const walPath = `${dbPath}-wal`
    const shmPath = `${dbPath}-shm`
    if (existsSync(walPath)) rmSync(walPath)
    if (existsSync(shmPath)) rmSync(shmPath)
    rmSync(dbPath)
    log.warn('dbBackup', `factory reset, relaunching`)
    setTimeout(() => {
      app.relaunch()
      // quit（而非 exit）：让 will-quit 清理（监控/剪藏/截图服务）走完，DB 已在上面显式 close
      app.quit()
    }, 100)
    return true
  } catch (e) {
    log.error('dbBackup', `factory reset failed: ${(e as Error).message}`, e)
    throw e
  }
}

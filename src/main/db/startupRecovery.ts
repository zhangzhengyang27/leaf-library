import { copyFileSync, existsSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs'
import { basename, join } from 'node:path'
import { dialog, shell } from 'electron'
import { backupDirFor, backupStamp } from './backup'

/**
 * I-05：启动时数据库打不开/迁移失败的自助恢复。
 *
 * 不做自动覆盖：先把损坏库改名留证，再由用户在对话框里明确选择用最近一份
 * 启动快照恢复。恢复失败则回到“打开备份目录/退出”，不循环重试。
 */
export interface StartupRecoveryOptions {
  open: () => void
  dbPath: string
  userDataDir: string
  error: Error
}

export interface StartupRecoveryResult {
  ok: boolean
  recoveredFrom?: string
  corruptCopy?: string
}

/** 启动快照（含日常 50MB 快照与迁移前 pre-migration 快照），新→旧。 */
export function listStartupBackups(dbPath: string, userDataDir: string): string[] {
  const dir = backupDirFor(userDataDir, dbPath)
  if (!existsSync(dir)) return []
  const prefix = `${basename(dbPath)}.`
  try {
    return readdirSync(dir)
      .filter((f) => f.startsWith(prefix) && f.endsWith('.bak'))
      .sort()
      .reverse()
      .map((f) => join(dir, f))
  } catch {
    return []
  }
}

function restoreFromBackup(dbPath: string, backup: string): string {
  const stamp = backupStamp(new Date())
  const corruptCopy = `${dbPath}.corrupt-${stamp}`
  if (existsSync(dbPath)) {
    try {
      renameSync(dbPath, corruptCopy)
    } catch {
      copyFileSync(dbPath, corruptCopy)
      rmSync(dbPath, { force: true })
    }
  }
  for (const suffix of ['-wal', '-shm']) {
    try {
      rmSync(`${dbPath}${suffix}`, { force: true })
    } catch {
      // ignore
    }
  }
  copyFileSync(backup, dbPath)
  if (existsSync(`${backup}-wal`)) copyFileSync(`${backup}-wal`, `${dbPath}-wal`)
  return corruptCopy
}

export async function openDatabaseWithRecovery(
  opts: StartupRecoveryOptions
): Promise<StartupRecoveryResult> {
  const firstError = opts.error
  const backups = listStartupBackups(opts.dbPath, opts.userDataDir)
  const canRestore = backups.length > 0
  const buttons = canRestore ? ['用最近备份恢复', '打开备份目录', '退出'] : ['打开备份目录', '退出']
  const detail =
    `数据库无法打开：${firstError.message}\n\n` +
    (canRestore
      ? `找到 ${backups.length} 份启动快照，最近一份：${basename(backups[0])}\n` +
        `恢复会用该快照覆盖当前库；当前损坏库会改名保留为 .corrupt-*，不会直接删除。`
      : '未找到可用的启动快照。可以打开备份目录手动处理，或退出后从外部备份恢复。')

  const choice = await dialog.showMessageBox({
    type: 'error',
    title: 'Leaf 数据库需要恢复',
    message: '数据库无法打开',
    detail,
    buttons,
    defaultId: 0,
    cancelId: buttons.length - 1,
    noLink: true
  })

  const openBackupDir = async (): Promise<void> => {
    const dir = backupDirFor(opts.userDataDir, opts.dbPath)
    try {
      await shell.openPath(existsSync(dir) ? dir : opts.userDataDir)
    } catch {
      // ignore
    }
  }

  if (!canRestore) {
    if (choice.response === 0) await openBackupDir()
    return { ok: false }
  }

  if (choice.response === 1) {
    await openBackupDir()
    return { ok: false }
  }
  if (choice.response === 2) return { ok: false }

  const backup = backups[0]
  let corruptCopy: string
  try {
    corruptCopy = restoreFromBackup(opts.dbPath, backup)
  } catch (e) {
    await dialog.showMessageBox({
      type: 'error',
      message: '恢复失败',
      detail: `无法写入数据库文件：${(e as Error).message}\n\n备份仍在：${backup}`,
      buttons: ['确定'],
      noLink: true
    })
    await openBackupDir()
    return { ok: false }
  }

  try {
    opts.open()
  } catch (e) {
    await dialog.showMessageBox({
      type: 'error',
      message: '备份也无法打开',
      detail:
        `已尝试恢复：${basename(backup)}\n错误：${(e as Error).message}\n\n` +
        `损坏库副本：${corruptCopy}\n可以打开备份目录换一份更早的快照，或退出后手动恢复。`,
      buttons: ['打开备份目录', '退出'],
      defaultId: 0,
      cancelId: 1,
      noLink: true
    })
    await openBackupDir()
    return { ok: false, recoveredFrom: backup, corruptCopy }
  }

  await dialog.showMessageBox({
    type: 'info',
    message: '已从备份恢复',
    detail:
      `使用快照：${basename(backup)}\n` +
      `损坏库保留为：${corruptCopy}\n\n` +
      `快照之后新增的修改不在其中；如需追回，可把 .corrupt-* 交给技术支持分析。`,
    buttons: ['继续使用'],
    noLink: true
  })
  return { ok: true, recoveredFrom: backup, corruptCopy }
}

/** 诊断包/库体检用：列出快照及大小，不读内容。 */
export function describeStartupBackups(
  dbPath: string,
  userDataDir: string
): Array<{ path: string; bytes: number; mtime: number }> {
  return listStartupBackups(dbPath, userDataDir).map((p) => {
    try {
      const st = statSync(p)
      return { path: p, bytes: st.size, mtime: st.mtimeMs }
    } catch {
      return { path: p, bytes: 0, mtime: 0 }
    }
  })
}

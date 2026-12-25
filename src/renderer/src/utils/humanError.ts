/**
 * G-07：把底层错误翻成「发生了什么 + 下一步怎么办」。
 *
 * 原始 message 仍保留在 detail，供“复制详情”反馈；不要把 SQLITE/ENOENT 原样当标题。
 */
export interface HumanizedError {
  title: string
  reason: string
  next: string
  detail: string
  code?: string
}

function rawMessage(error: unknown): string {
  if (error instanceof Error) return error.message || error.name
  if (typeof error === 'string') return error
  try {
    return JSON.stringify(error)
  } catch {
    return String(error)
  }
}

function errorCode(error: unknown): string | undefined {
  if (error && typeof error === 'object' && 'code' in error) {
    const code = (error as { code?: unknown }).code
    if (typeof code === 'string') return code
  }
  return undefined
}

export function humanizeError(error: unknown, fallbackTitle = '操作失败'): HumanizedError {
  const detail = rawMessage(error).slice(0, 2000)
  const code = errorCode(error)
  const text = `${code ?? ''} ${detail}`.toLowerCase()

  if (text.includes('enoent') || text.includes('no such file')) {
    return {
      title: fallbackTitle,
      reason: '文件或目录不存在，可能已被移动、重命名或删除',
      next: '在文件管理器确认路径；库内素材可用“重新定位”或重新导入',
      detail,
      code
    }
  }
  if (text.includes('eacces') || text.includes('eperm') || text.includes('permission denied')) {
    return {
      title: fallbackTitle,
      reason: '没有读写权限，文件可能只读或被其他程序占用',
      next: '关闭占用该文件的程序；换到有权限的目录，或调整文件属性后重试',
      detail,
      code
    }
  }
  if (text.includes('enospc') || text.includes('no space left')) {
    return {
      title: fallbackTitle,
      reason: '磁盘空间不足',
      next: '清理目标盘空间，或把导出/转换目录换到剩余空间更大的磁盘',
      detail,
      code
    }
  }
  if (text.includes('eexist') || text.includes('already exists')) {
    return {
      title: fallbackTitle,
      reason: '同名文件或文件夹已存在',
      next: '换一个名称，或勾选覆盖/跳过同名项后重试',
      detail,
      code
    }
  }
  if (text.includes('emfile') || text.includes('too many open files')) {
    return {
      title: fallbackTitle,
      reason: '同时打开的文件过多',
      next: '减少批量数量，关闭其他占用文件的程序后重试',
      detail,
      code
    }
  }
  if (text.includes('sqlite_busy') || text.includes('database is locked')) {
    return {
      title: fallbackTitle,
      reason: '数据库正被另一个操作占用',
      next: '等待当前导入/导出结束再试；若持续出现，重启 Leaf',
      detail,
      code
    }
  }
  if (text.includes('sqlite_corrupt') || text.includes('malformed')) {
    return {
      title: fallbackTitle,
      reason: '数据库文件可能损坏',
      next: '先备份库目录，再用“库体检”修复；不要继续写入',
      detail,
      code
    }
  }
  if (
    text.includes('econnrefused') ||
    text.includes('etimedout') ||
    text.includes('enotfound') ||
    text.includes('fetch failed') ||
    text.includes('network error')
  ) {
    return {
      title: fallbackTitle,
      reason: '网络或本地服务不可达',
      next: '检查网络/代理与 AI 服务地址；本地模型确认服务已启动',
      detail,
      code
    }
  }
  if (text.includes('401') || text.includes('403') || text.includes('unauthorized')) {
    return {
      title: fallbackTitle,
      reason: '鉴权失败或没有权限',
      next: '重新填写 API Key/Token，确认账号有该操作权限',
      detail,
      code
    }
  }
  if (text.includes('413') || text.includes('too large') || text.includes('payload')) {
    return {
      title: fallbackTitle,
      reason: '文件或请求体超过限制',
      next: '压缩/拆分文件，或降低批量数量后重试',
      detail,
      code
    }
  }
  if (text.includes('enotdir') || text.includes('eisdir')) {
    return {
      title: fallbackTitle,
      reason: '路径类型不对：把文件当成了目录，或反之',
      next: '检查路径最后一级是文件还是文件夹，重新选择',
      detail,
      code
    }
  }
  if (text.includes('password') || text.includes('encrypted')) {
    return {
      title: fallbackTitle,
      reason: '文件已加密或密码不正确',
      next: '输入正确密码；没有密码时请向文件提供方索取',
      detail,
      code
    }
  }
  if (
    text.includes('unsupported') ||
    text.includes('decode') ||
    text.includes('invalid image') ||
    text.includes('corrupt')
  ) {
    return {
      title: fallbackTitle,
      reason: '文件格式不支持或文件已损坏',
      next: '用系统应用打开确认文件是否正常；可尝试重新生成缩略图或转码',
      detail,
      code
    }
  }
  return {
    title: fallbackTitle,
    reason: '发生了未预期的错误',
    next: '重试一次；若仍失败，复制详情反馈给开发者',
    detail,
    code
  }
}

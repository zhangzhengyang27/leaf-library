import {
  auditResultSummary,
  hasScope,
  isDryRun,
  photoSummary,
  requiredScopeFor,
  summarizeToolArgs,
  type McpContext,
  type McpRpcResult
} from './mcpTypes'
import { PROMPTS, RESOURCES, SERVER_INFO, TOOLS } from './mcpTools'

export type {
  McpAuditEvent,
  McpContext,
  McpPrincipal,
  McpRpcResult,
  McpScope,
  McpUndoEntry
} from './mcpTypes'

/** 处理一条 JSON-RPC 请求；body 解析失败由 HTTP 层兜底 */
export async function handleMcpJsonRpc(
  body: Record<string, unknown>,
  ctx: McpContext
): Promise<McpRpcResult> {
  const method = String(body.method ?? '')
  const id = body.id as string | number | null | undefined

  // 通知（无 id）：不回包
  if (id === undefined || id === null) {
    if (method === 'notifications/initialized' || method.startsWith('notifications/')) {
      return { status: 202, body: null }
    }
    return {
      status: 200,
      body: { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } }
    }
  }

  const ok = (result: Record<string, unknown>): McpRpcResult => ({
    status: 200,
    body: { jsonrpc: '2.0', id, result }
  })
  const err = (code: number, message: string): McpRpcResult => ({
    status: 200,
    body: { jsonrpc: '2.0', id, error: { code, message } }
  })

  switch (method) {
    case 'initialize':
      return ok({
        protocolVersion: '2025-06-18',
        capabilities: {
          tools: {},
          resources: {},
          prompts: {}
        },
        serverInfo: SERVER_INFO
      })
    case 'ping':
      return ok({})
    case 'resources/list':
      return ok({ resources: RESOURCES })
    case 'resources/templates/list':
      return ok({
        resourceTemplates: [
          {
            uriTemplate: 'leaf://photo/{id}',
            name: '单个素材元数据',
            description: '按素材 id 读取完整元数据（JSON）；id 从 leaf_photos_search 获取',
            mimeType: 'application/json'
          }
        ]
      })
    case 'resources/read': {
      const uri = String((body.params as { uri?: unknown } | undefined)?.uri ?? '')
      if (uri === 'leaf://library/stats') {
        return ok({
          contents: [
            {
              uri,
              mimeType: 'application/json',
              text: JSON.stringify(ctx.photos.getLibraryStats(), null, 2)
            }
          ]
        })
      }
      if (uri === 'leaf://library/tags') {
        return ok({
          contents: [
            {
              uri,
              mimeType: 'application/json',
              text: JSON.stringify(ctx.photos.getAllTags().slice(0, 1000), null, 2)
            }
          ]
        })
      }
      const match = /^leaf:\/\/photo\/([0-9a-fA-F-]{36})$/.exec(uri)
      if (match) {
        const p = ctx.photos.getPhotoById(match[1])
        if (!p) return err(-32004, `Resource not found: ${uri}`)
        return ok({
          contents: [
            {
              uri,
              mimeType: 'application/json',
              text: JSON.stringify({ ...photoSummary(p), filePath: p.filePath }, null, 2)
            }
          ]
        })
      }
      return err(-32004, `Resource not found: ${uri.slice(0, 200)}`)
    }
    case 'prompts/list':
      return ok({ prompts: PROMPTS })
    case 'prompts/get': {
      const params = (body.params ?? {}) as Record<string, unknown>
      const name = String(params.name ?? '')
      const args = (params.arguments ?? {}) as Record<string, unknown>
      if (name === 'library_overview') {
        const stats = ctx.photos.getLibraryStats()
        const tags = ctx.photos.getAllTags().slice(0, 50)
        return ok({
          description: '素材库总览',
          messages: [
            {
              role: 'user',
              content: {
                type: 'text',
                text:
                  `这是 Leaf 素材库的统计：${JSON.stringify(stats)}\n` +
                  `常用标签（前 50）：${tags.join('、') || '（无）'}\n\n` +
                  `请先总结库里有什么，再给出 3 条可执行的整理建议（标签合并/命名/待补元数据）。`
              }
            }
          ]
        })
      }
      if (name === 'find_and_tag') {
        const keyword = String(args.keyword ?? '').trim()
        if (!keyword) return err(-32602, 'keyword is required')
        const tag = String(args.tag ?? '').trim()
        return ok({
          description: '检索并补标签',
          messages: [
            {
              role: 'user',
              content: {
                type: 'text',
                text:
                  `请用 leaf_photos_search 检索「${keyword}」，对候选逐张用 leaf_get_image(size=thumb) 看图；` +
                  `只给确实匹配的素材写标签${tag ? `「${tag}」` : ''}，必要时用 leaf_update_description 补一句客观描述。` +
                  `写回前先告诉我你准备改哪些 id、依据是什么。`
              }
            }
          ]
        })
      }
      return err(-32602, `Unknown prompt: ${name}`)
    }
    case 'tools/list':
      return ok({
        // I-10：按 token scope 隐藏无权工具，客户端不会“看得见调不动”
        tools: TOOLS.filter((t) => hasScope(ctx.principal, requiredScopeFor(t.name))).map((t) => ({
          name: t.name,
          description: t.description,
          inputSchema: t.inputSchema,
          // E-17：客户端可据此在调用前提示写/破坏性操作
          annotations: {
            readOnlyHint: !t.write,
            destructiveHint: t.destructive === true,
            idempotentHint: !t.destructive
          }
        }))
      })
    case 'tools/call': {
      const params = (body.params ?? {}) as Record<string, unknown>
      const name = String(params.name ?? '')
      const tool = TOOLS.find((t) => t.name === name)
      if (!tool) return err(-32602, `Unknown tool: ${name}`)
      const requiredScope = requiredScopeFor(name)
      if (!hasScope(ctx.principal, requiredScope)) {
        ctx.audit?.({
          at: Date.now(),
          tool: name,
          ok: false,
          dryRun: isDryRun((params.arguments ?? {}) as Record<string, unknown>),
          durationMs: 0,
          argsSummary: summarizeToolArgs((params.arguments ?? {}) as Record<string, unknown>),
          resultSummary: `PERMISSION_DENIED: requires ${requiredScope}`,
          tokenId: ctx.principal?.tokenId,
          tokenName: ctx.principal?.name
        })
        return ok({
          isError: true,
          content: [
            {
              type: 'text',
              text: `PERMISSION_DENIED: 当前 Token 缺少 ${requiredScope} 权限，无法调用 ${name}`
            }
          ]
        })
      }
      if (ctx.isLocked?.()) {
        return {
          status: 403,
          body: {
            jsonrpc: '2.0',
            id,
            error: { code: -32001, message: 'Library is locked' }
          }
        }
      }
      try {
        const args = (params.arguments ?? {}) as Record<string, unknown>
        const startedAt = Date.now()
        const dryRun = isDryRun(args)
        const result = await tool.run(args, ctx)
        // get_image 等工具的返回值已是 MCP content 数组（image content 不能包成 text）
        const content = tool.returnsContent
          ? (result as unknown[])
          : [{ type: 'text', text: JSON.stringify(result, null, 2) }]
        ctx.audit?.({
          at: startedAt,
          tool: name,
          ok: true,
          dryRun,
          durationMs: Date.now() - startedAt,
          argsSummary: summarizeToolArgs(args),
          resultSummary: tool.returnsContent ? '[image content]' : auditResultSummary(result),
          tokenId: ctx.principal?.tokenId,
          tokenName: ctx.principal?.name
        })
        return ok({ content })
      } catch (e) {
        ctx.audit?.({
          at: Date.now(),
          tool: name,
          ok: false,
          dryRun: isDryRun((params.arguments ?? {}) as Record<string, unknown>),
          durationMs: 0,
          argsSummary: summarizeToolArgs((params.arguments ?? {}) as Record<string, unknown>),
          resultSummary: (e as Error).message.slice(0, 300),
          tokenId: ctx.principal?.tokenId,
          tokenName: ctx.principal?.name
        })
        return ok({
          isError: true,
          content: [{ type: 'text', text: (e as Error).message }]
        })
      }
    }
    default:
      return err(-32601, `Method not found: ${method}`)
  }
}

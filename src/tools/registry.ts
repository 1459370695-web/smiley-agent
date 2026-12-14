import { matchesGlob } from 'node:path'
import { z } from 'zod'
import { Workspace } from './workspace.js'

export type Call = { type: 'tool_use'; id: string; name: string; input: Record<string, unknown> }
export type Result = { type: 'tool_result'; tool_use_id: string; content: string; is_error?: boolean }
export type Definition = { name: string; description: string; input_schema: { type: 'object' } }
export type Run = (input: unknown, signal: AbortSignal) => Promise<string>
export const pathField = z.string().min(1).max(512)
const pattern = z.string().min(1).max(256)

export class Tools {
  readonly definitions: Definition[] = []
  private handlers = new Map<string, Run>()
  readonly workspace: Workspace

  add<T extends z.ZodObject>(name: string, description: string, schema: T,
    run: (input: z.output<T>, signal: AbortSignal) => Promise<string>) {
    const { $schema, ...json } = z.toJSONSchema(schema)
    this.definitions.push({ name, description, input_schema: { ...json, type: 'object' } })
    this.handlers.set(name, (input, signal) => {
      const parsed = schema.safeParse(input)
      if (!parsed.success) throw Error('参数无效，请检查工具定义')
      return run(parsed.data, signal)
    })
  }

  constructor(root = process.cwd()) {
    const ws = this.workspace = new Workspace(root)
    this.add('Read', '按行读取 UTF-8 文件，offset 从 1 开始', z.strictObject({
      path: pathField, offset: z.int().positive().optional(), limit: z.int().min(1).max(200).optional(),
    }), async ({ path, offset = 1, limit = 100 }) => {
      const lines = (await ws.read(path)).split(/\r?\n/)
      return lines.slice(offset - 1, offset - 1 + limit)
        .map((s, i) => path + ':' + (offset + i) + ': ' + s).join('\n')
    })

    const directory = { path: pathField.optional() }
    for (const name of ['List', 'Glob', 'Grep']) {
      const schema = name === 'List' ? z.strictObject(directory) : z.strictObject({ ...directory, pattern })
      this.add(name, {
        List: '列出目录，默认工作区根目录', Glob: '递归查找文件，如 **/*.ts，按工作区相对路径匹配',
        Grep: '在目录递归搜索字面字符串，区分大小写，返回文件和行号',
      }[name]!, schema, async (input, signal) => {
        const results: string[] = []
        let bytes = 0
        const query = 'pattern' in input ? String(input.pattern) : ''
        for await (const path of ws.walk(input.path ?? '.', name !== 'List', signal)) {
          signal.throwIfAborted()
          if (name === 'List' || (name === 'Glob' && matchesGlob(path, query))) results.push(path)
          if (name === 'Grep') {
            const data = await ws.read(path).catch(() => null)
            if (data === null) continue
            bytes += Buffer.byteLength(data)
            const lines = data.split(/\r?\n/)
            for (let i = 0; i < lines.length && results.length < 100; i++) {
              if (lines[i]!.includes(query)) results.push(path + ':' + (i + 1) + ': ' + lines[i]!.slice(0, 500))
            }
          }
          if (results.length >= 100 || bytes >= 16 * 1024 * 1024) {
            results.push('已达检索上限，请缩小目录')
            break
          }
        }
        return results.join('\n') || '未找到匹配项'
      })
    }
  }

  async execute(call: Call, signal: AbortSignal): Promise<Result> {
    const result = { type: 'tool_result' as const, tool_use_id: call.id }
    try {
      signal.throwIfAborted()
      const run = this.handlers.get(call.name)
      if (!run) throw Error('未知工具')
      const content = await run(call.input, signal)
      return { ...result, content: content.length > 12000 ? content.slice(0, 12000) + '\n[已截断]' : content }
    } catch (error) {
      signal.throwIfAborted()
      return { ...result, is_error: true, content: error instanceof Error && !('code' in error) ? error.message : '操作失败' }
    }
  }
}

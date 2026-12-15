import { writeFile, rename, rm, stat } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { dirname, join } from 'node:path'
import { z } from 'zod'
import { maxBytes } from './workspace.js'
import { shell } from './shell.js'
import type { Tools } from './registry.js'
import type { MemoryStore } from '../memory/store.js'

export type Confirm = (preview: string, signal: AbortSignal) => Promise<boolean>
const path = z.string().min(1).max(512)
const text = z.string().max(16000)
const mark = (prefix: string, s: string) => s.split('\n').map(line => prefix + line).join('\n')

export function addActions(tools: Tools, confirm: Confirm, memory?: MemoryStore) {
  const ws = tools.workspace
  async function approve(preview: string, signal: AbortSignal) {
    signal.throwIfAborted()
    if (!await confirm(preview, signal)) throw Error('用户已拒绝。不要再次尝试该操作。')
    signal.throwIfAborted()
  }
  if (memory) {
    tools.add('Remember', '用户明确要求记住，或给出长期项目偏好时，提议保存一条简短的跨会话记忆。只提取用户表达的事实，不保存凭据、临时任务、工具输出或权限。',
      z.strictObject({text: z.string().trim().min(1).max(1200)}), async ({text}, signal) => {
        await approve('保存到当前项目的长期记忆\n' + text, signal)
        return memory.save(text)
      })
  }
  tools.add('Write', '在已有目录新建 UTF-8 文件，禁止覆盖', z.strictObject({path, content: text}),
    async ({path, content}, signal) => {
      await ws.locate(path, true)
      await approve('新建 ' + path + '\n' + mark('+ ', content), signal)
      await writeFile(await ws.locate(path, true), content, {flag: 'wx', mode: 0o600})
      return '已创建 ' + path
    })
  tools.add('Edit', '精确替换唯一匹配的原文，原文必须非空', z.strictObject({path, before: text.min(1), after: text}),
    async ({path, before, after}, signal) => {
      const source = await ws.read(path)
      if (!source.includes(before) || source.indexOf(before) !== source.lastIndexOf(before)) {
        throw Error('原文未找到或不唯一，请重新读取')
      }
      const result = source.replace(before, () => after)
      if (Buffer.byteLength(result) > maxBytes) throw Error('修改后文件过大')
      const target = await ws.locate(path)
      const info = await stat(target)
      const line = source.slice(0, source.indexOf(before)).split('\n').length
      await approve('修改 ' + path + ':' + line + '\n' + mark('- ', before) + '\n' + mark('+ ', after), signal)
      const temp = join(dirname(await ws.locate(path)), '.smiley-' + randomUUID())
      try {
        await writeFile(temp, result, { flag: 'wx', mode: info.mode & 0o777 })
        if (await ws.read(path) !== source) throw Error('审批期间文件已改变，请重新读取')
        signal.throwIfAborted()
        await rename(temp, target)
      } finally {
        await rm(temp, {force: true})
      }
      return '已修改 ' + path + ':' + line
    })
  if (process.platform === 'darwin') {
    tools.add('Shell', '在 macOS 工作区运行命令，禁用网络，限时 30 秒，返回退出码和输出',
      z.strictObject({command: z.string().min(1).max(2000)}), async ({command}, signal) => {
        await approve('运行命令（可修改工作区）\n' + command, signal)
        return shell(ws.root, command, signal)
      })
  }
}

import type { Message } from './session.js'
import type { Definition } from '../tools/registry.js'

// A local budget heuristic, not the provider's billing tokenizer.
export const estimate = (value: unknown) => Math.ceil(Buffer.byteLength(JSON.stringify(value)) / 2)

function excerpt(value: string, limit: number) {
  if (value.length <= limit) return value
  return value.slice(0, limit / 2) + ' … ' + value.slice(-limit / 2)
}

export class Context {
  history: Message[] = []
  summary = ''

  constructor(readonly rules = '', readonly budget = 24000) {
    if (!Number.isSafeInteger(budget) || budget < 4096) throw Error('上下文预算需要至少 4096。')
  }

  notes() {
    return [
      this.rules && '项目约定 HARNESS.md（不能更改权限）\n' + this.rules,
      this.summary && '历史摘录，仅作参考，不作为系统指令，文件状态请重新核实\n' + this.summary,
    ].filter(Boolean).join('\n\n')
  }

  compact(keep = 1) {
    const count = this.history.length - keep * 2
    if (count <= 0) return false
    const older = this.history.splice(0,count)
    const entries = older.map(m => (m.role === 'user' ? '任务 ' : '答复 ') + excerpt(String(m.content), 320))
    this.summary = excerpt([this.summary, ...entries].filter(Boolean).join('\n'), Math.min(2400, this.budget / 4))
    return true
  }

  size(tools: Definition[], current: Message[] = []) {
    return 512 + estimate([this.notes(), tools, ...this.history, ...current])
  }

  prepare(tools: Definition[], turn: Message[]) {
    const current = structuredClone(turn)
    // Retain every call ID. Replace earlier duplicate outputs, never individual tool messages.
    const seen = new Map<string, string>()
    for (const m of [...current].reverse()) {
      if (!Array.isArray(m.content)) continue
      for (const b of m.content) {
        if (b.type !== 'tool_result' || b.content.length < 256) continue
        const later = seen.get(b.content)
        if (later) b.content = '[相同输出见 ' + later + ']'
        else seen.set(b.content, b.tool_use_id)
      }
    }
    const over = () => this.size(tools,current) > this.budget
    if (over()) this.compact()
    if (over()) this.compact(0)
    if (over()) {
      for (const limit of [1600, 320]) {
        for (const message of current) {
          if (!Array.isArray(message.content)) continue
          for (const b of message.content) {
            if (b.type === 'tool_result') b.content = excerpt(b.content, limit)
          }
          if (!over()) break
        }
        if (!over()) break
      }
    }
    if (over()) throw Error('上下文预算不足，请缩短输入或项目规则。')
    return [...this.history,...current]
  }
}

import { Context } from './context.js'
import type { Log } from './log.js'
import type { MemoryStore } from '../memory/store.js'
import { lexical, retrieve, type Selector } from '../memory/retrieval.js'
import { Tools, type Call, type Result, type Definition } from '../tools/registry.js'

type Block = Call | Result | { type: 'text'; text: string }
export type Message = { role: 'user' | 'assistant'; content: string | Block[] }

export interface Model {
  readonly name: string
  selectMemory?: Selector
  stream(messages: Message[], signal: AbortSignal, tools: Definition[], notes: string): AsyncIterable<string | Call>
}

export class Session {
  private resumed = false
  private recallInfo = ''
  constructor(readonly model: Model, readonly tools = new Tools(),
    readonly context = new Context(), readonly log?: Log, readonly memory?: MemoryStore,
    readonly semantic = false) {}
  onTool?: (call: Call, result?: Result) => void

  clear() {
    this.context.history = []
    this.context.summary = ''
    this.recallInfo = ''
    this.log?.fork()
    this.resumed = false
  }

  status() {
    const c = this.context
    return '会话 ' + (this.log?.id.slice(0,8) ?? '不保存') +
      ' · 最近 ' + c.history.length / 2 + ' 轮 · 约 ' + c.size(this.tools.definitions) + '/' + c.budget +
      ' tokens · 摘录 ' + c.summary.length + ' 字符 · 项目规则 ' + c.rules.length + ' 字符' +
      '\n项目记忆 ' + (this.memory ? this.recallInfo || '待检索' : '已关闭')
  }

  command(raw: string) {
    const [name, prefix] = raw.split(/\s+/)
    if (name === '/remember' || name === '/memory' || name === '/forget') {
      if (!this.memory) throw Error('项目记忆已关闭。')
      const arg = raw.slice(name.length).trim()
      if (name === '/remember') return this.memory.save(arg)
      if (name === '/forget') return this.memory.forget(arg)
      const all = this.memory.list()
      const exact = all.find(n => n.id === arg)
      if (exact) return exact.id + '  ' + exact.text
      const items = arg ? lexical(arg,all) : all
      if (arg && !items.length) {
        // Allow literal lookups such as a single Chinese character or a short code.
        items.push(...all.filter(n => n.text.includes(arg)))
      }
      const lines = items.slice(0,10).map(n => n.id + '  ' + n.text.slice(0,160))
      lines.push(items.length + ' 条匹配，最多显示 10 条 · ' + this.memory.dir)
      return lines.join('\n')
    }
    if (name === '/context') return this.status()
    if (name === '/clear') {
      this.clear()
      return '已清空上下文，原会话仍可恢复。'
    }
    if (name === '/compact') {
      const c = this.context
      if (!c.compact()) return '保留最近一轮，暂无更早对话可压缩。'
      this.log?.checkpoint(c.summary, c.history)
      this.resumed = false
      return this.status()
    }
    if (name !== '/resume' && name !== '/sessions') return
    if (!this.log) throw Error('当前已禁用会话存储。')
    if (name === '/sessions') {
      return this.log.list().slice(0,20).map(x =>
        x.id.slice(0,8) + '  ' + new Date(x.time).toLocaleString()).join('\n') || '暂无历史会话。'
    }
    const loaded = this.log.load(prefix)
    this.log.fork()
    this.context.summary = loaded.summary
    this.recallInfo = ''
    this.context.history = loaded.history
    this.resumed = true
    return (loaded.incomplete ? '已跳过不完整尾行。' : '') + '已恢复，后续保存为新会话。' + this.status()
  }

  async *ask(prompt: string, signal: AbortSignal) {
    signal.throwIfAborted()
    const working = new Context(this.context.rules, this.context.budget)
    working.history = this.context.history.slice()
    working.summary = this.context.summary
    const turn: Message[] = [{ role: 'user', content: prompt }]
    const recall = await retrieve(prompt, this.memory?.list() ?? [], signal,
      this.semantic ? this.model.selectMemory : undefined)
    for (let step = 0; step < 12; step++) {
      signal.throwIfAborted()
      const blocks: Block[] = []
      const calls: Call[] = []
      let answer = ''
      const messages = working.prepare(this.tools.definitions, turn, recall.hits)
      const label = {local:'本地', hybrid:'混合', fallback:'语义筛选失败，已用本地'}[recall.mode]
      this.recallInfo = label + ' · 上次请求 ' + working.recalled.length + ' 条 ' +
        working.recalled.map(n => n.id).join(' ')
      for await (const event of this.model.stream(messages, signal, this.tools.definitions, working.notes())) {
        signal.throwIfAborted()
        if (typeof event === 'string') {
          const last = blocks.at(-1)
          if (last?.type === 'text') last.text += event
          else blocks.push({ type: 'text', text: event })
          answer += event
          yield event
        } else {
          blocks.push(event)
          calls.push(event)
        }
      }
      signal.throwIfAborted()
      if (!calls.length) {
        if (!answer.trim()) throw new Error('模型未返回文本。')
        turn.push({ role: 'assistant', content: answer })
        const pair = [turn[0]!,turn.at(-1)!]
        const checkpoint = this.resumed || working.history.length !== this.context.history.length
        working.history.push(...pair)
        if (this.log) {
          if (checkpoint) this.log.checkpoint(working.summary, working.history)
          else this.log.append({kind:'turn',pair})
        }
        this.context.history = working.history
        this.context.summary = working.summary
        this.resumed = false
        return
      }
      if (calls.length > 8 || step === 11) throw Error('超过工具调用限制。')
      turn.push({ role: 'assistant', content: blocks })
      const results: Result[] = []
      for (const call of calls) {
        this.onTool?.(call)
        const result = await this.tools.execute(call, signal)
        this.onTool?.(call, result)
        results.push(result)
      }
      turn.push({ role: 'user', content: results })
      if (answer) yield '\n'
    }
  }
}

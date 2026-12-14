import { Tools, type Call, type Result, type Definition } from '../tools/registry.js'

type Block = Call | Result | { type: 'text'; text: string }
export type Message = { role: 'user' | 'assistant'; content: string | Block[] }

export interface Model {
  readonly name: string
  stream(messages: Message[], signal: AbortSignal, tools: Definition[]): AsyncIterable<string | Call>
}

export class Session {
  private history: Message[] = []

  constructor(readonly model: Model, readonly tools = new Tools()) {}
  onTool?: (call: Call, result?: Result) => void

  clear() {
    this.history = []
  }

  async *ask(prompt: string, signal: AbortSignal) {
    const turn: Message[] = [{ role: 'user', content: prompt }]
    for (let step = 0; step < 12; step++) {
      signal.throwIfAborted()
      const blocks: Block[] = []
      const calls: Call[] = []
      let answer = ''
      for await (const event of this.model.stream([...this.history, ...turn], signal, this.tools.definitions)) {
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
        this.history.push(...turn)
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

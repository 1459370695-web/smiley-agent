export type Message = { role: 'user' | 'assistant'; content: string }

export interface Model {
  readonly name: string
  stream(messages: Message[], signal: AbortSignal): AsyncIterable<string>
}

export class Session {
  private history: Message[] = []

  constructor(readonly model: Model) {}

  clear() {
    this.history = []
  }

  async *ask(prompt: string, signal: AbortSignal) {
    const input: Message = { role: 'user', content: prompt }
    let answer = ''
    for await (const chunk of this.model.stream([...this.history, input], signal)) {
      signal.throwIfAborted()
      answer += chunk
      yield chunk
    }
    signal.throwIfAborted()
    if (!answer.trim()) throw new Error('模型未返回文本。')
    // Commit the pair together so a failed stream never pollutes the next turn.
    this.history.push(input, { role: 'assistant', content: answer })
  }
}

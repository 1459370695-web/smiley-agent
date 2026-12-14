import { setTimeout as wait } from 'node:timers/promises'
import type { Model } from '../core/session.js'

export const demo: Model = {
  name: '离线演示 · 无模型',
  async *stream(messages, signal) {
    const previous = messages.at(-3)
    const reply = previous
      ? '上一轮你说「' + previous.content + '」。输入 /clear 可重置对话。'
      : '你好，我是 Smiley Agent。这里是离线演示，再发一句话就能查看上一轮输入。'
    for (const char of reply) {
      await wait(16, undefined, { signal })
      yield char
    }
  },
}

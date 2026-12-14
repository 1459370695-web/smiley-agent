import Anthropic from '@anthropic-ai/sdk'
import type { Model } from '../core/session.js'

export function messagesModel(name: string, apiKey: string, baseURL: string, transport?: typeof fetch): Model {
  // The SDK also reads these headers from the environment, even with an explicit API key.
  if (process.env.ANTHROPIC_CUSTOM_HEADERS) {
    throw new Error('请先取消 ANTHROPIC_CUSTOM_HEADERS，以免向其他服务发送额外凭据。')
  }
  const client = new Anthropic({
    baseURL, apiKey, authToken: null, maxRetries: 1, timeout: 90_000,
    logLevel: 'off', fetch: transport,
  })
  return {
    name,
    async *stream(messages, signal) {
      let reason: string | null = null
      let complete = false
      try {
        const events = await client.messages.create({
          model: name,
          max_tokens: 4096,
          ...(name.startsWith('deepseek-') ? { thinking: { type: 'disabled' as const } } : {}),
          system: '你是 Smiley Agent，一个终端对话助手。当前版本只能对话，无法访问文件或执行命令。',
          messages,
          stream: true,
        }, { signal })
        for await (const event of events) {
          if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
            yield event.delta.text
          } else if (event.type === 'message_delta' && event.delta.stop_reason) {
            reason = event.delta.stop_reason
          } else if (event.type === 'message_stop') {
            complete = true
          }
        }
      } catch (error) {
        signal.throwIfAborted()
        const status = error instanceof Anthropic.APIError ? error.status : undefined
        throw new Error(status
          ? '模型请求失败（HTTP ' + status + '），请检查密钥、模型名称或额度。'
          : '连接模型服务失败，请检查网络或稍后重试。')
      }
      if (!complete) throw new Error('回复流意外中断。')
      if (reason === 'max_tokens') throw new Error('达到输出上限，请缩小问题范围。')
      if (reason !== 'end_turn' && reason !== 'stop_sequence') {
        throw new Error('模型未正常结束本轮回复。')
      }
    },
  }
}

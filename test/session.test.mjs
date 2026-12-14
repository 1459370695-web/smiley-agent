import test from 'node:test'
import assert from 'node:assert/strict'
import { Session } from '../dist/core/session.js'
import { messagesModel } from '../dist/models/messages.js'

const ask = (session, prompt, signal = new AbortController().signal) =>
  Array.fromAsync(session.ask(prompt, signal))

function simulatedService(replies) {
  const requests = []
  const model = messagesModel('deepseek-flash', 'test-only', 'https://api.deepseek.com/anthropic',
    async (url, init) => {
      requests.push({ url: String(url), auth: new Headers(init.headers).get('authorization'), ...JSON.parse(init.body) })
      const { parts, finish } = replies.shift()
      const events = parts.map(text => ({
        type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text },
      }))
      if (finish) events.push({ type: 'message_delta', delta: { stop_reason: finish } }, { type: 'message_stop' })
      const body = events.map(e => 'event: ' + e.type + '\ndata: ' + JSON.stringify(e) + '\n\n').join('')
      return new Response(body, { headers: { 'content-type': 'text/event-stream' } })
    })
  return { session: new Session(model), requests }
}

test('DeepSeek Messages 请求支持流式增量、上下文和清空', async () => {
  const { session, requests } = simulatedService([
    { parts: ['蓝', '色'], finish: 'end_turn' },
    { parts: ['蓝色'], finish: 'end_turn' },
    { parts: ['不知道'], finish: 'end_turn' },
  ])
  assert.deepEqual(await ask(session, '记住蓝色'), ['蓝', '色'])
  assert.equal(requests[0].url, 'https://api.deepseek.com/anthropic/v1/messages')
  assert.equal(requests[0].auth, 'Bearer test-only')
  assert.equal(requests[0].stream, true)
  assert.equal(requests[0].model, 'deepseek-flash')
  await ask(session, '什么颜色？')
  assert.deepEqual(requests[1].messages, [
    { role: 'user', content: '记住蓝色' },
    { role: 'assistant', content: '蓝色' },
    { role: 'user', content: '什么颜色？' },
  ])
  session.clear()
  await ask(session, '还记得吗？')
  assert.equal(requests[2].messages.length, 1)
})

test('断流和超限时不提交半轮对话', async () => {
  const { session, requests } = simulatedService([
    { parts: ['部分'] }, { parts: ['截断'], finish: 'max_tokens' }, { parts: ['完整'], finish: 'end_turn' },
  ])
  await assert.rejects(ask(session, '第一轮'), /中断/)
  await assert.rejects(ask(session, '第二轮'), /上限/)
  await ask(session, '第三轮')
  assert.deepEqual(requests[2].messages, [{ role: 'user', content: '第三轮' }])
})

test('取消发生在最后一个分片之后也不写入历史', async () => {
  const controller = new AbortController()
  const session = new Session({
    async *stream(messages) { yield String(messages.length) },
  })
  const stream = session.ask('会被取消', controller.signal)
  assert.equal((await stream.next()).value, '1')
  controller.abort()
  await assert.rejects(stream.next(), { name: 'AbortError' })
  assert.deepEqual(await ask(session, '重来'), ['1'])
})

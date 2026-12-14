import { randomBytes } from 'node:crypto'
import { Session } from '../dist/core/session.js'
import { configuredModel } from '../dist/config.js'

async function smoke() {
  const model = configuredModel()
  if (!model.name.startsWith('deepseek-')) throw new Error('此测试仅适用于 DeepSeek。')
  const session = new Session(model)
  const code = randomBytes(4).toString('hex')
  async function ask(prompt) {
    const chunks = await Array.fromAsync(session.ask(prompt, AbortSignal.timeout(60_000)))
    console.log('收到文本片段数', chunks.length)
    return chunks.join('').trim()
  }
  await ask('请记住代号 ' + code + '，只回复 OK。')
  const answer = await ask('上一轮的代号是什么？只输出代号。')
  if (answer !== code) throw new Error('第二轮未准确复述代号。')
  console.log('双轮上下文验证通过', model.name)
}

smoke().catch(error => {
  console.error(error.message)
  process.exitCode = 1
})

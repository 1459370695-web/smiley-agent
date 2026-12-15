import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Session } from '../dist/core/session.js'
import { Tools } from '../dist/tools/registry.js'
import { configuredModel } from '../dist/config.js'
import { MemoryStore } from '../dist/memory/store.js'

const root = await mkdtemp(join(tmpdir(),'smiley-recall-'))
try {
  const model = configuredModel()
  if (!model.name.startsWith('deepseek-')) throw Error('此测试仅适用于 DeepSeek。')
  let passed = 0
  const trials = 3
  for (let i = 1; i <= trials; i++) {
    const make = provider => new Session(provider, new Tools(root), undefined, undefined,
      new MemoryStore(root, model.name, join(root, '.memory', String(i))))
    const code = randomBytes(4).toString('hex')
    const first = make(model)
    first.command('/remember 集成测试项目的签收代号是 ' + code)
    const [note] = first.memory.list()
    const fresh = make({
      ...model,
      stream(messages, ...args) {
        const prompt = messages[0].content
        assert.ok(prompt.includes(note.text), '客户端未传入原文')
        assert.ok(!prompt.includes(note.id), '主请求混入管理 ID')
        return model.stream(messages, ...args)
      },
    })
    const chunks = await Array.fromAsync(fresh.ask('只输出集成测试项目的签收代号。', AbortSignal.timeout(20000)))
    const answer = chunks.join('').trim()
    console.log('第', i, '次，客户端已传入原文，期望', code, '模型返回', JSON.stringify(answer.slice(0,120)))
    if (answer === code) passed++
  }
  console.log('新会话准确复述', passed, '/', trials)
  assert.equal(passed, trials)
} finally {
  await rm(root,{recursive:true,force:true})
}

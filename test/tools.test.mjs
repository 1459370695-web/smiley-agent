import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Tools } from '../dist/tools/registry.js'
import { Session } from '../dist/core/session.js'
import { messagesModel } from '../dist/models/messages.js'

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'smiley-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  await writeFile(join(root, 'a.ts'), 'first\nneedle')
  await writeFile(join(root, '.env.local'), 'needle-secret')
  await symlink(tmpdir(), join(root, 'outside'))
  return new Tools(root)
}

test('检索结果带行号，过滤隐藏文件并阻止越界', async t => {
  const tools = await fixture(t)
  const run = (name, input) => tools.execute({ name, input, id: 'a' }, t.signal)
  assert.equal((await run('List', {})).content, 'a.ts')
  assert.equal((await run('Glob', {pattern:'**/*.ts'})).content, 'a.ts')
  assert.equal((await run('Grep', {pattern:'needle'})).content, 'a.ts:2: needle')
  for (const path of ['../x', '/etc/hosts', 'outside/x', '.env.local']) {
    assert.ok((await run('Read', {path})).is_error)
  }
  assert.ok((await run('Read', {path:'a.ts', offset:0})).is_error)
})

test('流式工具参数拆包，按 ID 回传结果再请求回答', async t => {
  const tools = await fixture(t)
  const requests = []
  const model = messagesModel('deepseek-flash', 'fake', 'https://example.invalid', async (_, init) => {
    requests.push(JSON.parse(init.body))
    const first = requests.length === 1
    const events = first ? [
      {type:'content_block_start', content_block: {type:'tool_use', id:'c', name:'Read', input:{}}},
      ...['{"path":', '"a.ts"}'].map(partial_json => ({type:'content_block_delta', delta:{type:'input_json_delta',partial_json}})),
      {type:'content_block_stop'},
    ] : [{type:'content_block_delta', delta:{type:'text_delta',text:'a.ts:2'}}]
    events.push({type:'message_delta',delta:{stop_reason:first?'tool_use':'end_turn'}},{type:'message_stop'})
    return new Response(events.map(e => 'event: '+e.type+'\ndata: '+JSON.stringify(e)+'\n\n').join(''))
  })
  const session = new Session(model, tools)
  assert.deepEqual(await Array.fromAsync(session.ask('查找',t.signal)), ['a.ts:2'])
  const result = requests[1].messages.at(-1).content[0]
  assert.equal(result.tool_use_id,'c')
  assert.match(result.content,/a.ts:2: needle/)
})

test('反复请求同一个工具时有限停止', async t => {
  const session = new Session({async *stream(){yield {type:'tool_use', id:'a', name:'Unknown',input:{}}}}, await fixture(t))
  await assert.rejects(Array.fromAsync(session.ask('loop', t.signal)), /调用限制/)
})

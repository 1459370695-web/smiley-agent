import test from 'node:test'
import assert from 'node:assert/strict'
import { link, mkdir, mkdtemp, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Context } from '../dist/core/context.js'
import { Log } from '../dist/core/log.js'
import { Session } from '../dist/core/session.js'
import { MemoryStore } from '../dist/memory/store.js'
import { lexical, retrieve } from '../dist/memory/retrieval.js'
import { messagesModel } from '../dist/models/messages.js'
import { Tools } from '../dist/tools/registry.js'
import { addActions } from '../dist/tools/actions.js'

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'smiley-memory-'))
  t.after(() => rm(root, {recursive:true, force:true}))
  const store = (project = root, model = 'deepseek-flash') =>
    new MemoryStore(project, model, join(root, '.store'))
  return {root, store}
}

test('新会话的 SDK 请求只带相关原文，管理 ID 不干扰代号，历史不写入检索前缀', async t => {
  const {root, store} = await fixture(t)
  const requests = []
  // Real Messages SDK, simulated HTTP response.
  const model = messagesModel('deepseek-flash', 'test-only', 'https://example.invalid', async (_, init) => {
    requests.push(JSON.parse(init.body))
    const events = [
      {type:'content_block_delta', delta:{type:'text_delta', text:'收到'}},
      {type:'message_delta', delta:{stop_reason:'end_turn'}},
      {type:'message_stop'},
    ]
    return new Response(events.map(e => 'event: '+e.type+'\ndata: '+JSON.stringify(e)+'\n\n').join(''))
  })
  const first = new Session(model, new Tools(root), undefined, undefined, store())
  const fact = '集成测试项目的签收代号是 a120ef03'
  first.command('/remember ' + fact)
  const [{id}] = first.memory.list()
  first.command('/remember Redis 缓存保留 5 分钟')
  const log = new Log(root, model.name, join(root, '.logs'))
  const fresh = new Session(model, new Tools(root), undefined, log, store())
  const question = '只输出集成测试项目的签收代号。'
  await Array.fromAsync(fresh.ask(question, t.signal))
  const req = requests[0]
  assert.equal(req.messages.length, 1)
  assert.equal(req.messages[0].role, 'user')
  assert.ok(req.messages[0].content.includes(JSON.stringify([fact])))
  assert.ok(req.messages[0].content.endsWith(question))
  assert.ok(!JSON.stringify(req).includes(id))
  assert.doesNotMatch(req.system, /a120ef03/)
  assert.doesNotMatch(req.messages[0].content, /Redis/)
  assert.equal(log.load().history[0].content, question)
  assert.ok(fresh.command('/context').includes(id))
  fresh.command('/clear')
  assert.ok(fresh.command('/memory 签收').includes(id))
  assert.ok(fresh.command('/memory 签').includes(id))
  assert.equal(fresh.command('/memory ' + id), id + '  ' + fact)
  fresh.command('/forget ' + id)
  await Array.fromAsync(fresh.ask(question, t.signal))
  assert.deepEqual(requests[1].messages, [{role:'user',content:question}])
})

test('记忆按真实路径和模型隔离，拒绝凭据，跳过链接，前缀不唯一时不删除', async t => {
  const {root, store} = await fixture(t)
  const db = store()
  const project = join(root,'another')
  await mkdir(project)
  db.save('  导出编码 UTF-8  ')
  assert.match(db.save('导出编码 UTF-8'), /已有/)
  assert.deepEqual(store(project).list(), [])
  assert.deepEqual(store(root,'demo').list(), [])
  const [{id}] = db.list()
  const file = join(db.dir,id+'.md')
  assert.equal((await stat(file)).mode & 0o777, 0o600)
  assert.equal((await stat(db.dir)).mode & 0o777, 0o700)
  for (const value of ['密码：保密', 'API_KEY=placeholder', 'test\x1b[31m', '', 'x'.repeat(1201)]) {
    assert.throws(() => db.save(value))
  }
  const other = join(root, 'external')
  await writeFile(other, '外部数据')
  await symlink(other, join(db.dir, '000000000001.md'))
  await link(other, join(db.dir, '000000000002.md'))
  assert.deepEqual(db.list(), [{id,text:'导出编码 UTF-8'}])
  for (const n of ['a','b']) await writeFile(join(db.dir,'abcd0000000'+n+'.md'), n)
  assert.throws(() => db.forget('abc'), /4 位/)
  assert.throws(() => db.forget('abcd'), /不唯一/)
  assert.equal(db.list().length, 3)
})

test('Remember 每次单独确认，禁用时工具和命令都不可用', async t => {
  const {root, store} = await fixture(t)
  const tools = new Tools(root)
  const db = store()
  const previews = []
  addActions(tools, async text => previews.push(text) === 2, db)
  const call = {type:'tool_use', id:'id', name:'Remember', input:{text:'统一使用 pnpm'}}
  assert.equal((await tools.execute(call,t.signal)).is_error,true)
  assert.deepEqual(db.list(), [])
  assert.match((await tools.execute(call,t.signal)).content, /已记住/)
  assert.ok(previews.every(text => text.includes(call.input.text)))
  assert.equal(db.list().length,1)
  const disabled = new Tools(root)
  addActions(disabled, async () => true)
  assert.ok(!disabled.definitions.some(d => d.name === 'Remember'))
  assert.throws(() => new Session({}, disabled).command('/memory'), /关闭/)
})

test('一次提问只筛选一次，工具结果回传时保留记忆和调用 ID', async t => {
  const {root, store} = await fixture(t)
  const db = store()
  db.save('账单按分存储')
  let selections = 0
  const prompts = []
  const model = {
    async selectMemory(query, candidates) {
      selections++
      assert.equal(query,'How do we store money?')
      return [candidates[0].id]
    },
    async *stream(messages) {
      prompts.push(messages[0].content)
      if (messages.length === 1) yield {type:'tool_use',id:'list1',name:'List',input:{}}
      else {
        assert.equal(messages.at(-1).content[0].tool_use_id,'list1')
        yield '分'
      }
    },
  }
  const s = new Session(model, new Tools(root), undefined, undefined, db, true)
  await Array.fromAsync(s.ask('How do we store money?',t.signal))
  assert.equal(selections,1)
  assert.match(prompts[0], /账单按分存储/)
  assert.deepEqual(prompts,[prompts[0],prompts[0]])
  assert.match(s.status(),/混合/)
})

test('语义筛选限制候选数和长度，拒绝未知 ID，故障退回本地，用户取消直接停止', async t => {
  const notes = Array.from({length:40}, (_,i) => ({id:String(i),text:'x'.repeat(200)}))
  const match = {id:'40',text:'调整 parseInput 参数'}
  notes.push(match)
  assert.deepEqual(lexical('input', notes), [match])
  const query = 'parseInput ' + 'y'.repeat(800)
  const result = await retrieve(query,notes,t.signal,async (q,c) => {
    assert.equal(q.length,600)
    assert.equal(c.length,32)
    assert.equal(c[1].text.length,120)
    return ['0','0']
  })
  assert.deepEqual(result.hits,[notes[0],match])
  for (const select of [async () => ['39'], async () => {throw Error('offline')}]) {
    const r = await retrieve(query,notes,t.signal,select)
    assert.equal(r.mode,'fallback')
    assert.deepEqual(r.hits,[match])
  }
  const ac = new AbortController()
  await assert.rejects(retrieve(query,notes,ac.signal,async () => {
    ac.abort()
    return []
  }), {name:'AbortError'})
})

test('记忆只使用剩余预算，不截断问题或替换先前的有效命中', () => {
  const c = new Context('',4096)
  const turn = [{role:'user',content:'a'.repeat(6800)}]
  const small = {id:'small',text:'短记忆'}
  const large = {id:'large',text:'长'.repeat(300)}
  const result = c.prepare([],turn,[small,large])
  assert.deepEqual(c.recalled,[small])
  assert.ok(result[0].content.endsWith(turn[0].content))
  assert.equal(turn[0].content.length,6800)
  assert.ok(c.size([],result) <= c.budget)
})

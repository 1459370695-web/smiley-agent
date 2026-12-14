import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, appendFile, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '../dist/core/context.js'
import { Session } from '../dist/core/session.js'
import { Log } from '../dist/core/log.js'
import { Tools } from '../dist/tools/registry.js'

async function setup(t) {
  const root = await mkdtemp(join(tmpdir(),'smiley-history-'))
  t.after(() => rm(root,{recursive:true,force:true}))
  const requests = []
  function create(name='fixture') {
    const model = {name,async *stream(messages, signal, tools, notes) {
      requests.push({messages, notes})
      if (messages.at(-1).content === 'fail') throw Error('failed')
      yield '收到'
    }}
    return new Session(model,new Tools(root),new Context('使用中文',4096),new Log(root,name,root))
  }
  return { create, requests, ask: (session,q) => Array.fromAsync(session.ask(q,t.signal)) }
}

test('跨实例恢复，隔离模型，继续对话不覆盖原会话', async t => {
  const {create,ask,requests} = await setup(t)
  const a = create()
  await ask(a,'代号 1337')
  await assert.rejects(ask(a,'fail'),/failed/)
  assert.throws(() => create('different').command('/resume'))
  const b = create()
  b.command('/resume')
  await ask(b,'还记得吗')
  assert.equal(requests.at(-1).messages[0].content,'代号 1337')
  assert.match(requests.at(-1).notes,/使用中文/)
  assert.equal(b.log.list().length,2)
  assert.equal(b.log.load(a.log.id.slice(0,8)).history.length,2)
  assert.equal(b.log.load(b.log.id).history.length,4)
  assert.equal((await stat(join(b.log.dir,b.log.id+'.jsonl'))).mode & 0o777,0o600)
  b.clear()
  await ask(b,'新话题')
  assert.equal(requests.at(-1).messages.length,1)
})

test('手动压缩可恢复，忽略崩溃留下的半行，不悄悄越过损坏的完整记录', async t => {
  const {create,ask} = await setup(t)
  const a = create()
  await ask(a,'旧目标')
  await ask(a,'最后一轮')
  a.command('/compact')
  const file = join(a.log.dir,a.log.id+'.jsonl')
  await appendFile(file,'{"bad":')
  const b = create()
  assert.match(b.command('/resume'),/不完整/)
  assert.match(b.context.summary,/旧目标/)
  assert.equal(b.context.history[0].content,'最后一轮')
  await appendFile(file,'\n')
  assert.throws(() => b.command('/resume'),/损坏/)
})

test('自动压缩保留目标，超大输入不发送，不破坏已有上下文', async t => {
  const {create,ask,requests} = await setup(t)
  const a = create()
  for (let n=0;n<5;n++) await ask(a,'目标'+n+'文'.repeat(850))
  assert.match(a.context.summary,/目标0/)
  const before = a.status()
  await assert.rejects(ask(a,'大'.repeat(10000)),/预算/)
  assert.equal(requests.length,5)
  assert.equal(a.status(),before)
  const b=create()
  b.command('/resume')
  assert.deepEqual(b.context.history,a.context.history)
  assert.equal(b.context.summary,a.context.summary)
})

test('压缩当前轮保留工具 ID 和原始结果', () => {
  const c = new Context('',4096)
  const turn = [{role:'user',content:['a','b'].map(id=>({
    type:'tool_result',tool_use_id:id,content:'文'.repeat(8000)
  }))}]
  const out = c.prepare([],turn)
  assert.deepEqual(out[0].content.map(x=>x.tool_use_id),['a','b'])
  assert.ok(c.size([],out)<=4096)
  assert.equal(turn[0].content[0].content.length,8000)
})

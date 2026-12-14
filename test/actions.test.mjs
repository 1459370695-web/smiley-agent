import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, readFile, rm, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Tools } from '../dist/tools/registry.js'
import { addActions } from '../dist/tools/actions.js'
import { shell } from '../dist/tools/shell.js'

async function setup(t, approve) {
  const base = await mkdtemp(join(tmpdir(), 'smiley-actions-'))
  t.after(() => rm(base,{recursive:true,force:true}))
  const root = join(base, 'app')
  await mkdir(root)
  const tools = new Tools(root)
  if (approve) addActions(tools, approve)
  const run = (name,input) => tools.execute({name,input,id:'x'},t.signal)
  return {root, run}
}

test('只读和拒绝模式都不能新建文件', async t => {
  for (const approve of [undefined,async () => false]) {
    const {run,root} = await setup(t,approve)
    assert.ok((await run('Write',{path:'file', content:'new'})).is_error)
    assert.deepEqual(await readdir(root),[])
  }
})

test('精确编辑拒绝不唯一原文和确认期间的外部修改', async t => {
  const {run,root} = await setup(t,async preview => {
    assert.match(preview,/- abc/)
    await writeFile(join(root,'a'),'other')
    return true
  })
  await writeFile(join(root,'a'),'abcabc')
  const edit = before => run('Edit',{path:'a',before,after:'x'})
  assert.match((await edit('abc')).content,/不唯一/)
  assert.match((await edit('abcabc')).content,/已改变/)
  assert.equal(await readFile(join(root,'a'),'utf8'),'other')
})

const mac = { skip:process.platform !== 'darwin' }
test('复现失败，修改后重新执行成功', mac, async t => {
  const {run} = await setup(t,async () => true)
  const file = {path:'check.cjs', content:'require("node:assert").equal(2+2,5)'}
  assert.ok(!(await run('Write',file)).is_error)
  assert.ok((await run('Write',file)).is_error)
  const check = () => run('Shell',{command:'node check.cjs'})
  assert.match((await check()).content,/AssertionError/)
  assert.ok(!(await run('Edit',{path:file.path,before:'2+2,5',after:'2+2,4'})).is_error)
  assert.match((await check()).content,/exit 0/)
})

test('命令不能写出根目录、读取隐藏文件或外部同级文件，超时会中止', mac, async t => {
  const {root} = await setup(t)
  await writeFile(join(root,'.env.local'),'private')
  await writeFile(join(root,'../outside'),'private')
  for (const command of ['echo test > ../unexpected','cat .env.local','cat ../outside']) {
    await assert.rejects(shell(root,command,t.signal),/exit [1-9]/,command)
  }
  await assert.rejects(shell(root,'sleep 5',t.signal,100),/超时/)
})

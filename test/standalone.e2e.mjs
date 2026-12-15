import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFile, mkdir, mkdtemp, readdir, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { promisify } from 'node:util'
import manifest from '../package.json' with {type: 'json'}

const run = promisify(execFile)

test('单文件 CLI 在独立目录内运行，工具只读取调用者工作区', async t => {
  const root = await mkdtemp(join(tmpdir(), 'smiley-standalone-'))
  t.after(() => rm(root, {recursive:true, force:true}))
  const bin = join(root, 'bin')
  const cwd = join(root, 'project')
  const cli = join(bin, 'smiley')
  await mkdir(bin)
  await mkdir(cwd)
  await copyFile('artifacts/smiley', cli)
  await writeFile(join(cwd, 'demo.txt'), 'fixture-173')
  await writeFile(join(cwd, '.env.local'), 'SMILEY_MODEL=unrelated-project')
  const env = { PATH: process.env.PATH, DEEPSEEK_API_KEY: 'local-test' }
  const opts = { cwd, env, timeout: 10000 }
  assert.equal((await run(cli, ['--version'], opts)).stdout.trim(), manifest.version)
  assert.match((await run(cli, ['--no-save','--demo','hi'], opts)).stdout, /离线演示/)

  // Inject only the HTTP boundary. The bundled CLI, SDK and local tools run normally.
  const stub = join(root, 'mock.mjs')
  await writeFile(stub, `
    globalThis.fetch = async (url, options) => {
      const { messages } = JSON.parse(options.body)
      const first = messages.length === 1
      const result = messages.at(-1).content[0]
      const events = first ? [
        {type:'content_block_start', content_block:{type:'tool_use',id:'read1',name:'Read',input:{path:'demo.txt'}}},
        {type:'content_block_stop'},
      ] : [{type:'content_block_delta',delta:{type:'text_delta',text:result.content}}]
      events.push({type:'message_delta',delta:{stop_reason:first?'tool_use':'end_turn'}},{type:'message_stop'})
      return new Response(events.map(e => 'event: '+e.type+'\\ndata: '+JSON.stringify(e)+'\\n\\n').join(''))
    }
  `)
  const reply = await run(process.execPath, ['--import',stub,cli,'--no-save','read'], opts)
  assert.match(reply.stdout, /demo.txt:1: fixture-173/)
  assert.deepEqual(await readdir(bin), ['smiley'])
  assert.deepEqual((await readdir(cwd)).sort(), ['.env.local', 'demo.txt'])
})

test('独立版按启动目录检索，禁用记忆时不传入原文或提供保存工具', async t => {
  const root = await mkdtemp(join(tmpdir(), 'smiley-switches-'))
  t.after(() => rm(root, {recursive:true, force:true}))
  const cli = join(root, 'smiley')
  await copyFile('artifacts/smiley', cli)
  const scope = createHash('sha256').update(await realpath(root) + '\0deepseek-flash').digest('hex')
  const dir = join(root, '.smiley', 'memory', scope)
  await mkdir(dir, {recursive:true})
  await writeFile(join(dir,'012345abcdef.md'), '签收代号是 TEST1729')
  const stub = join(root, 'mock.mjs')
  await writeFile(stub, `
    import os from 'node:os'
    import { syncBuiltinESMExports } from 'node:module'
    os.homedir = () => process.cwd()
    syncBuiltinESMExports()
    globalThis.fetch = async (_, opts) => {
      const {messages,tools} = JSON.parse(opts.body)
      if (tools.some(t => t.name === 'Remember')) throw Error('单次模式不能写记忆')
      const text = messages[0].content.includes('TEST1729') ? 'hit' : 'miss'
      const events = [
        {type:'content_block_delta',delta:{type:'text_delta',text}},
        {type:'message_delta',delta:{stop_reason:'end_turn'}},{type:'message_stop'}
      ]
      return new Response(events.map(e => 'event: '+e.type+'\\ndata: '+JSON.stringify(e)+'\\n\\n').join(''))
    }
  `)
  const opts = { cwd:root, env:{PATH:process.env.PATH,DEEPSEEK_API_KEY:'mock'}, timeout:10000 }
  const ask = (...args) => run(process.execPath, ['--import',stub,cli,...args,'签收代号'], opts)
  assert.equal((await ask('--no-save')).stdout.trim(),'miss')
  assert.deepEqual(await readdir(join(root,'.smiley')),['memory'])
  assert.equal((await ask('--no-memory')).stdout.trim(),'miss')
  assert.equal((await ask()).stdout.trim(),'hit')
  await assert.rejects(ask('--no-memory','--semantic'), /需要启用记忆/)
  await assert.rejects(ask('/remember'), /交互模式/)
})

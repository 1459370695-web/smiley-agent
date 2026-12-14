import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { copyFile, mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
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

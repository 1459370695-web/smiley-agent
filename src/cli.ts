#!/usr/bin/env node
import { standalone, version } from './runtime.js'
import { parseArgs } from 'node:util'
import { Context } from './core/context.js'
import { Log } from './core/log.js'
import { MemoryStore } from './memory/store.js'
import { Tools } from './tools/registry.js'
import { lstat } from 'node:fs/promises'
import { Session } from './core/session.js'
import { demo } from './models/demo.js'

async function main() {
  const { values, positionals } = parseArgs({
    options: {
      'no-save': { type: 'boolean' },
      'no-memory': { type: 'boolean' },
      semantic: { type: 'boolean' },
      resume: { type: 'boolean' },
      demo: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' },
    },
    allowPositionals: true,
  })
  if (values.version) return console.log(version)
  if (values.help) {
    console.log('Smiley Agent v' + version)
    console.log('用法  smiley [--demo] [--resume | --no-save] [--no-memory | --semantic] [问题]')
    console.log('不带问题进入交互模式。--demo 使用离线演示，不调用模型。')
    console.log('--resume 恢复最近会话，--no-save 禁用历史和项目记忆。')
    console.log('--no-memory 单独关闭记忆。--semantic 会额外发送问题和最多 32 条记忆片段给所选模型。')
    console.log('默认使用 deepseek-flash，可通过环境变量或 ~/.smiley/config.env 设置 DEEPSEEK_API_KEY。')
    if (!standalone) console.log('开发版还支持 .env.local。')
    return
  }
  const prompt = positionals.join(' ').trim()
  if (/^\/(remember|memory|forget)(\s|$)/.test(prompt)) throw Error('请在交互模式下使用记忆命令。')
  const disabled = values['no-save'] || values['no-memory']
  if (values.semantic && (disabled || values.demo)) throw Error('--semantic 需要启用记忆并连接模型。')
  const model = values.demo ? demo : (await import('./config.js')).configuredModel()
  const tools = new Tools()
  const hasRules = await lstat('HARNESS.md').catch(error => {
    if (error.code !== 'ENOENT') throw error
  })
  const rules = hasRules ? await tools.workspace.read('HARNESS.md') : ''
  if (rules.length > 8000) throw Error('HARNESS.md 超过 8000 字符，请精简。')
  const context = new Context(rules, Number(process.env.SMILEY_CONTEXT_BUDGET ?? 24000))
  const log = values['no-save'] ? undefined : new Log(process.cwd(), model.name)
  const memory = disabled ? undefined : new MemoryStore(process.cwd(), model.name)
  const session = new Session(model, tools, context, log, memory, values.semantic)
  if (values.resume) console.error(session.command('/resume'))
  if (prompt) {
    session.onTool = (call, result) => {
      if (result) console.error('[' + call.name + '] ' + (result.is_error ? '失败' : '完成'))
    }
    const controller = new AbortController()
    process.once('SIGINT', () => controller.abort())
    if (values.demo) console.error('Smiley Agent · ' + demo.name)
    for await (const chunk of session.ask(prompt, controller.signal)) process.stdout.write(chunk)
    process.stdout.write('\n')
    return
  }
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new Error('交互模式需要终端，请将问题作为命令行参数传入。')
  }
  const { chat } = await import('./tui.js')
  await chat(session, version)
}

main().catch(error => {
  console.error('Smiley Agent · ' + error.message)
  process.exitCode = 1
})

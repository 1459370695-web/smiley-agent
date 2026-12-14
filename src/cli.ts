#!/usr/bin/env node
import { createRequire } from 'node:module'
import { parseArgs } from 'node:util'
import { Session } from './core/session.js'
import { demo } from './models/demo.js'

const { version } = createRequire(import.meta.url)('../package.json')

async function main() {
  const { values, positionals } = parseArgs({
    options: {
      demo: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' },
    },
    allowPositionals: true,
  })
  if (values.version) return console.log(version)
  if (values.help) {
    console.log('Smiley Agent v' + version)
    console.log('用法  smiley [--demo] [问题]')
    console.log('不带问题进入交互模式。--demo 使用离线演示，不调用模型。')
    console.log('默认使用 deepseek-flash，请在环境或 .env.local 中设置 DEEPSEEK_API_KEY。')
    return
  }
  const prompt = positionals.join(' ').trim()
  const session = new Session(values.demo ? demo : (await import('./config.js')).configuredModel())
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

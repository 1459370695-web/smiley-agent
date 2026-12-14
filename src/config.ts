import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { parseEnv } from 'node:util'
import { messagesModel } from './models/messages.js'
import { standalone } from './runtime.js'

function readConfig(file: string) {
  try {
    return parseEnv(readFileSync(file, 'utf8'))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {}
    throw new Error('无法读取 ' + file + '，请检查文件格式和权限。')
  }
}

export function configuredModel() {
  const local = standalone ? {} : readConfig('.env.local')
  const user = readConfig(join(homedir(), '.smiley', 'config.env'))
  const setting = (key: string) =>
    process.env[key]?.trim() || local[key]?.trim() || user[key]?.trim()
  const name = setting('SMILEY_MODEL') || 'deepseek-flash'
  const deepseek = name.startsWith('deepseek-')
  if (!deepseek && !name.startsWith('claude-')) {
    throw new Error('SMILEY_MODEL 应以 deepseek- 或 claude- 开头。')
  }
  const variable = deepseek ? 'DEEPSEEK_API_KEY' : 'ANTHROPIC_API_KEY'
  const key = setting(variable)
  if (!key) throw new Error('请在环境或 ~/.smiley/config.env 中设置 ' + variable + '，或使用 --demo 离线体验。')
  return messagesModel(name, key, deepseek ? 'https://api.deepseek.com/anthropic' : 'https://api.anthropic.com')
}

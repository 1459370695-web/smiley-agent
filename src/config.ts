import { readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'
import { messagesModel } from './models/messages.js'

function localConfig() {
  try {
    return parseEnv(readFileSync('.env.local', 'utf8'))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {}
    throw new Error('无法读取 .env.local，请检查文件格式和权限。')
  }
}

export function configuredModel() {
  const local = localConfig()
  const setting = (key: string) => (process.env[key] ?? local[key])?.trim()
  const name = setting('SMILEY_MODEL') || 'deepseek-flash'
  const deepseek = name.startsWith('deepseek-')
  if (!deepseek && !name.startsWith('claude-')) {
    throw new Error('SMILEY_MODEL 应以 deepseek- 或 claude- 开头。')
  }
  const variable = deepseek ? 'DEEPSEEK_API_KEY' : 'ANTHROPIC_API_KEY'
  const key = setting(variable)
  if (!key) throw new Error('请设置 ' + variable + '，或使用 --demo 离线体验。')
  return messagesModel(name, key, deepseek ? 'https://api.deepseek.com/anthropic' : 'https://api.anthropic.com')
}

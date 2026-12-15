import { retrieve } from '../dist/memory/retrieval.js'
import { configuredModel } from '../dist/config.js'

// Fixed synthetic inputs only. Never read project memories, transcripts or files.
const notes = [
  '回归测试命令为 pnpm test:cli。',
  '发布流程需要在 main 合并后打带 v 前缀的标签。',
  '账单金额存储为整数分，开票时才换算成元。',
  '本地缓存使用 Redis，过期时间 300 秒。',
  '前端组件采用 React，按钮默认左对齐。',
  '生产环境的数据库迁移安排在周日凌晨。',
  '导出 CSV 使用 UTF-8 编码，带 BOM。',
  '日志文件必须脱敏，不保留手机号。',
].map((text,i) => ({id:'n'+i,text}))

const cases = [
  ['回归测试命令是什么？','n0'],
  ['Redis 有多久过期？','n3'],
  ['导出 CSV 的编码要求','n6'],
  ['数据库迁移安排在哪天？','n5'],
  ['发版时版本号前面要加哪个字母？','n1'],
  ['How do we store money?','n2'],
  ['Which UI library should I use?','n4'],
  ['Should we print phone numbers in the diagnostics?','n7'],
  ['怎么做红烧肉？',null],
  ['What time is the next train?',null],
]
const live = process.argv.includes('--live')
const model = live ? configuredModel() : null
if (model && !model.name.startsWith('deepseek-')) throw Error('在线评测仅支持 DeepSeek')
const fields = live ? ['local','semantic','hits'] : ['local']
const counts = Object.fromEntries(fields.map(k => [k,{top1:0,top3:0,empty:0}]))
let fallbacks = 0
for (const [query,id] of cases) {
  const result = await retrieve(query,notes,AbortSignal.timeout(15000),model?.selectMemory)
  if (result.mode === 'fallback') fallbacks++
  for (const key of fields) {
    const found = result[key]
    if (id === null) counts[key].empty += Number(found.length === 0)
    else {
      counts[key].top1 += Number(found[0]?.id === id)
      counts[key].top3 += Number(found.some(x=>x.id === id))
    }
  }
  console.log(query, id, fields.map(k=>result[k].map(n=>n.id).join(',') || '-').join(' / '))
}
console.log(model?.name ?? 'offline', {relevant:8,unrelated:2,fallbacks,counts})
if (fallbacks) process.exitCode = 1

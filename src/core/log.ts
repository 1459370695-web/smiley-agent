import { createHash, randomUUID } from 'node:crypto'
import { appendFileSync, mkdirSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { z } from 'zod'
import type { Message } from './session.js'

const pair = z.tuple([
  z.object({role:z.literal('user'),content:z.string()}),
  z.object({role:z.literal('assistant'),content:z.string()}),
])
const record = z.discriminatedUnion('kind', [
  z.object({kind:z.literal('turn'), pair}),
  z.object({kind:z.literal('checkpoint'), summary:z.string(), pairs:z.array(pair)}),
])

export class Log {
  readonly dir: string
  id: string = randomUUID()

  constructor(root: string, model: string, base = join(homedir(), '.smiley', 'sessions')) {
    const scope = createHash('sha256').update(realpathSync(root) + '\0' + model).digest('hex')
    this.dir = join(base, scope)
    mkdirSync(this.dir, { recursive: true, mode: 0o700 })
  }

  list() {
    return readdirSync(this.dir, {withFileTypes:true})
      .filter(f => f.isFile() && /^[a-f0-9-]{36}\.jsonl$/.test(f.name))
      .map(f => ({id:f.name.slice(0,-6), time:statSync(join(this.dir,f.name)).mtimeMs}))
      .sort((a,b) => b.time - a.time)
  }

  load(prefix = '') {
    const all = this.list()
    const matches = prefix ? all.filter(f => f.id.startsWith(prefix)) : all.slice(0,1)
    if (matches.length !== 1) throw Error('会话不存在或前缀不唯一，请查看 /sessions。')
    const file = join(this.dir, matches[0]!.id + '.jsonl')
    const raw = readFileSync(file, 'utf8')
    const lines = raw.split('\n')
    const incomplete = lines.pop()
    let summary = ''
    const history: Message[] = []
    for (const line of lines) {
      let entry
      try { entry = record.parse(JSON.parse(line)) }
      catch { throw Error('会话文件损坏，未恢复。') }
      if (entry.kind === 'turn') history.push(...entry.pair)
      else {
        history.length = 0
        history.push(...entry.pairs.flat())
        summary = entry.summary
      }
    }
    if (!history.length) throw Error('没有完整的会话记录。')
    return {history, summary, incomplete: Boolean(incomplete)}
  }

  append(entry: unknown) {
    appendFileSync(join(this.dir, this.id + '.jsonl'), JSON.stringify(entry) + '\n', {mode:0o600})
  }

  checkpoint(summary: string, history: Message[]) {
    const pairs = []
    for (let i=0; i<history.length; i+=2) pairs.push(history.slice(i,i+2))
    this.append({kind:'checkpoint',summary,pairs})
  }

  fork() {
    this.id = randomUUID()
  }
}

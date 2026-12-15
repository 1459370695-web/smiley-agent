import { createHash, randomBytes } from 'node:crypto'
import { closeSync, constants, fstatSync, mkdirSync, openSync, readFileSync, readdirSync, realpathSync, unlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

export type Note = { id: string; text: string }
const limit = 100
const sensitive = /(?:\b(?:sk-|gh[pousr]_|github_pat_)[\w-]{12,}|-----BEGIN .*PRIVATE KEY|(?:api[_ -]?key|password|token|密钥|密码)\s*[:=：]\s*\S+|bearer\s+\S{8,})/i

function validate(text: string) {
  if (!text || text.length > 1200 || /[\x00-\x09\x0b-\x1f\x7f-\x9f]/.test(text)) {
    throw Error('请提供 1 到 1200 个字符的记忆。')
  }
  if (sensitive.test(text)) throw Error('内容疑似包含凭据，请移除后再保存。')
}

export class MemoryStore {
  readonly dir: string
  constructor(root: string, model: string, base = join(homedir(), '.smiley', 'memory')) {
    const scope = createHash('sha256').update(realpathSync(root) + '\0' + model).digest('hex')
    this.dir = join(base, scope)
    mkdirSync(this.dir, { recursive: true, mode: 0o700 })
  }

  private files() {
    return readdirSync(this.dir, {withFileTypes:true})
      .filter(f => f.isFile() && /^[a-f0-9]{12}\.md$/.test(f.name))
      .map(f => f.name)
  }

  list(): Note[] {
    const notes: (Note & {mtime:number})[] = []
    for (const file of this.files().slice(0,limit)) {
      let fd
      try {
        fd = openSync(join(this.dir, file), constants.O_RDONLY | constants.O_NOFOLLOW)
        const stat = fstatSync(fd)
        if (!stat.isFile() || stat.nlink !== 1 || stat.size > 5000) continue
        const text = readFileSync(fd, 'utf8').trim()
        validate(text)
        notes.push({id:file.slice(0,-3), text, mtime:stat.mtimeMs})
      } catch {
        // A missing, unreadable or invalid note must not block unrelated conversations.
        continue
      } finally {
        if (fd !== undefined) closeSync(fd)
      }
    }
    return notes.sort((a,b) => b.mtime-a.mtime || a.id.localeCompare(b.id))
      .map(({id,text}) => ({id,text}))
  }

  save(raw: string) {
    const text = raw.trim()
    validate(text)
    const duplicate = this.list().find(note => note.text === text)
    if (duplicate) return '已有相同记忆 ' + duplicate.id
    if (this.files().length >= limit) throw Error('已达 100 条上限，请先用 /forget 删除旧记忆。')
    const id = randomBytes(6).toString('hex')
    writeFileSync(join(this.dir, id + '.md'), text + '\n', {flag:'wx',mode:0o600})
    return '已记住 ' + id
  }

  forget(prefix: string) {
    if (!/^[a-f0-9]{4,12}$/.test(prefix)) throw Error('请输入至少 4 位的记忆 ID。')
    const files = this.files().filter(name => name.startsWith(prefix))
    if (files.length !== 1) throw Error('记忆不存在或前缀不唯一。')
    unlinkSync(join(this.dir,files[0]!))
    return '已删除记忆 ' + files[0]!.slice(0,-3)
  }
}

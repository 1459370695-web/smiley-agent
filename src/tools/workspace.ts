import { lstat, open, realpath, readdir } from 'node:fs/promises'
import { constants } from 'node:fs'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'

const excluded = /^\.|^(node_modules|dist|coverage|credentials(\..*)?|id_rsa|id_ed25519)$|\.(pem|key|p12|pfx)$/i
export const maxBytes = 512 * 1024

export class Workspace {
  constructor(readonly root: string) {}

  async locate(path: string, create = false) {
    if (isAbsolute(path) || /[\x00-\x1f]/.test(path) || path.split(sep).includes('..')) throw Error('路径越界')
    const root = await realpath(this.root)
    const target = resolve(root, path)
    const local = relative(root, target)
    let current = root
    for (const part of local.split(sep).filter(Boolean)) {
      if (excluded.test(part)) throw Error('路径受保护')
      current = join(current, part)
      const info = await lstat(current).catch(e => {
        if (create && current === target && e.code === 'ENOENT') return null
        throw Error('找不到路径')
      })
      if (info && !(info.isDirectory() || (info.isFile() && info.nlink === 1))) {
        throw Error('不允许链接或特殊文件')
      }
    }
    return target
  }

  async read(path: string) {
    const file = await open(await this.locate(path), constants.O_RDONLY | constants.O_NOFOLLOW)
    try {
      const info = await file.stat()
      if (!info.isFile() || info.nlink !== 1 || info.size > maxBytes) throw Error('需要不超过 512 KiB 的普通文件')
      const data = await file.readFile()
      if (data.includes(0)) throw Error('不能读取二进制文件')
      return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(data)
    } finally {
      await file.close()
    }
  }

  async *walk(dir: string, recursive: boolean, signal: AbortSignal): AsyncGenerator<string> {
    const queue = [dir]
    let visited = 0
    for (const parent of queue) {
      signal.throwIfAborted()
      const entries = await readdir(await this.locate(parent), { withFileTypes: true })
      for (const entry of entries) {
        if (excluded.test(entry.name) || /[\x00-\x1f]/.test(entry.name)) continue
        if (++visited > 5000) return
        const path = join(parent, entry.name)
        if (entry.isDirectory()) {
          if (recursive) queue.push(path)
          else yield path + '/'
        } else if (entry.isFile()) yield path
      }
    }
  }
}

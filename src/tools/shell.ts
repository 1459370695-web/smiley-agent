import { spawn } from 'node:child_process'
import { realpath } from 'node:fs/promises'
import { dirname } from 'node:path'

const profile = String.raw`(version 1)
(allow default)
(deny network*)
(deny file-write*)
(allow file-write* (subpath (param "ROOT")) (literal "/dev/null"))
(deny file-read-data (require-all (require-not (subpath (param "ROOT"))) (require-not (subpath (param "NODE"))) (vnode-type REGULAR-FILE) (require-any (subpath "/Users") (subpath "/private/var/folders") (subpath "/private/tmp"))))
(deny file-read-data file-write* (require-all (require-not (subpath (param "NODE"))) (regex #"/[.][^/]+(/|$)")))
(allow file-read* (subpath (param "NODE")))
`

export async function shell(root: string, command: string, signal: AbortSignal, timeout = 30000) {
  if (process.platform !== 'darwin') throw Error('Shell 需要 macOS 沙箱')
  const cwd = await realpath(root)
  const node = dirname(await realpath(process.execPath))
  signal.throwIfAborted()
  return new Promise<string>((resolve, reject) => {
    const child = spawn('/usr/bin/sandbox-exec', [
      '-D', 'ROOT=' + cwd, '-D', 'NODE=' + node, '-p', profile, '/bin/sh', '-c', command,
    ], {
      cwd, detached: true, stdio: ['ignore', 'pipe', 'pipe'],
      env: { PATH: dirname(process.execPath) + ':/usr/bin:/bin:/opt/homebrew/bin', LANG:'en_US.UTF-8' },
    })
    let output = ''
    let timedOut = false
    const stop = () => {
      if (child.pid) {
        try { process.kill(-child.pid, 'SIGKILL') } catch { /* already exited */ }
      }
    }
    const timer = setTimeout(() => { timedOut = true; stop() }, timeout)
    signal.addEventListener('abort', stop, { once: true })
    for (const pipe of [child.stdout, child.stderr]) {
      pipe.setEncoding('utf8')
      pipe.on('data', chunk => {
        if (output.length < 11000) output += chunk.slice(0, 11000 - output.length)
      })
    }
    child.on('error', () => reject(Error('无法启动 macOS 沙箱')))
    child.on('close', (code, termination) => {
      clearTimeout(timer)
      signal.removeEventListener('abort', stop)
      if (signal.aborted) return reject(signal.reason)
      if (timedOut) return reject(Error('命令超时，已终止'))
      const report = 'exit ' + (code ?? termination) + '\n' + output + (output.length >= 11000 ? '\n[输出截断]' : '')
      if (code === 0) resolve(report)
      else reject(Error(report))
    })
  })
}

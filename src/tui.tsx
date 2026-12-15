import { useEffect, useRef, useState } from 'react'
import { Box, Static, Text, render, useApp, useInput } from 'ink'
import TextInput from 'ink-text-input'
import { addActions } from './tools/actions.js'
import type { Session } from './core/session.js'

type Line = { label: string; text: string; color: string }

function Chat({ session, version }: { session: Session; version: string }) {
  const { exit } = useApp()
  const [preview, setPreview] = useState('')
  const decide = useRef<((ok: boolean) => void) | null>(null)
  useEffect(() => {
    addActions(session.tools, (description, signal) => new Promise(resolve => {
      const cancel = () => decide.current?.(false)
      decide.current = ok => {
        signal.removeEventListener('abort', cancel)
        decide.current = null
        setPreview('')
        resolve(ok)
      }
      signal.addEventListener('abort', cancel, { once: true })
      setPreview(description.replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g,
        s => JSON.stringify(s).slice(1, -1) === s ? '�' : JSON.stringify(s).slice(1, -1)))
    }), session.memory)
  }, [session])
  const [input, setInput] = useState('')
  const [reply, setReply] = useState<string | null>(null)
  const active = useRef<AbortController | null>(null)
  const [lines, setLines] = useState<Line[]>([
    { label: '☺', color: 'yellow', text: 'Smiley Agent  v' + version + '  ·  ' + session.model.name },
    { label: ' ', color: 'gray', text: '/help 查看命令 · Ctrl+C 中止或退出' },
  ])
  function append(label: string, text: string, color: string) {
    setLines(old => [...old, { label, text, color }])
  }

  useInput((value, key) => {
    if (decide.current && !key.ctrl) {
      if (value === 'y') decide.current(true)
      else if (key.return || key.escape || value === 'n') decide.current(false)
      return
    }
    if (!key.ctrl || !['c', 'd'].includes(value)) return
    if (active.current) active.current.abort()
    else exit()
  })

  async function submit(raw: string) {
    if (active.current) return
    setInput('')
    const prompt = raw.trim()
    if (!prompt) return
    if (prompt === '/exit') return exit()
    if (prompt === '/help') {
      append('?', [
        '/context      上下文用量与上次引用的记忆 ID',
        ...(session.memory ? [
          '/remember 内容  保存项目记忆',
          '/memory [词]    列表或搜索，输入完整 ID 查看原文',
          '/forget ID      删除记忆，至少输入 4 位 ID',
        ] : []),
        '/compact      压缩较早的对话',
        '/sessions     查看历史会话',
        '/resume [ID]  恢复最近或指定会话',
        '/clear        开始新会话',
        '/exit         退出',
      ].join('\n'), 'gray')
      return
    }
    if (prompt.startsWith('/')) {
      try {
        const result = session.command(prompt)
        if (result) {
          append('↻', result, 'gray')
          return
        }
      } catch (error) {
        append('!', error instanceof Error ? error.message : '命令失败', 'yellow')
        return
      }
    }
    const controller = new AbortController()
    session.onTool = (call, result) => {
      if (result) append('↳', call.name + (result.is_error ? ' 失败' : ' 完成'), 'cyan')
    }
    active.current = controller
    append('❯', prompt, 'cyan')
    setReply('')
    let answer = ''
    try {
      for await (const chunk of session.ask(prompt, controller.signal)) {
        answer += chunk
        setReply(answer)
      }
      append('●', answer, 'green')
    } catch (error) {
      const message = controller.signal.aborted ? '已取消。' :
        error instanceof Error ? error.message : '请求失败。'
      append('!', message + '本轮未计入上下文，已执行的操作不会回滚。', 'yellow')
    } finally {
      active.current = null
      setReply(null)
    }
  }

  return <>
    <Static items={lines}>
      {(line, key) => <Text key={key}><Text color={line.color}>{line.label} </Text>{line.text}</Text>}
    </Static>
    {preview ? <Box flexDirection="column">
      <Text>{preview}</Text>
      <Text color="yellow">仅允许这一次？ y 允许 · n 或回车拒绝</Text>
    </Box> : reply === null
      ? <Box><Text color="cyan">❯ </Text><TextInput value={input} onChange={setInput} onSubmit={submit} /></Box>
      : <Text><Text color="green">● </Text>{reply || '等待回复…'}</Text>}
  </>
}

export async function chat(session: Session, version: string) {
  await render(<Chat session={session} version={version} />, { exitOnCtrlC: false }).waitUntilExit()
}

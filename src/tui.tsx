import { useRef, useState } from 'react'
import { Box, Static, Text, render, useApp, useInput } from 'ink'
import TextInput from 'ink-text-input'
import type { Session } from './core/session.js'

type Line = { label: string; text: string; color: string }

function Chat({ session, version }: { session: Session; version: string }) {
  const { exit } = useApp()
  const [input, setInput] = useState('')
  const [reply, setReply] = useState<string | null>(null)
  const active = useRef<AbortController | null>(null)
  const [lines, setLines] = useState<Line[]>([
    { label: '☺', color: 'yellow', text: 'Smiley Agent  v' + version + '  ·  ' + session.model.name },
    { label: ' ', color: 'gray', text: '/clear 清空上下文   /exit 退出   Ctrl+C 中止回复' },
  ])
  function append(label: string, text: string, color: string) {
    setLines(old => [...old, { label, text, color }])
  }

  useInput((value, key) => {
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
    if (prompt === '/clear') {
      session.clear()
      append('↻', '已清空对话上下文。', 'gray')
      return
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
      append('!', message + '本轮未计入上下文。', 'yellow')
    } finally {
      active.current = null
      setReply(null)
    }
  }

  return <>
    <Static items={lines}>
      {(line, key) => <Text key={key}><Text color={line.color}>{line.label} </Text>{line.text}</Text>}
    </Static>
    {reply === null
      ? <Box><Text color="cyan">❯ </Text><TextInput value={input} onChange={setInput} onSubmit={submit} /></Box>
      : <Text><Text color="green">● </Text>{reply || '等待回复…'}</Text>}
  </>
}

export async function chat(session: Session, version: string) {
  await render(<Chat session={session} version={version} />, { exitOnCtrlC: false }).waitUntilExit()
}

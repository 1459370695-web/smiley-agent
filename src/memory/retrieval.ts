import type { Note } from './store.js'

const stop = new Set('这个 那个 需要 项目 怎么 如何 什么 使用 我们 一下 请问 哪个 怎么样 这个 的是 可以 应该 the and for this what how to do is in a we'.split(' '))

function tokens(input: string) {
  const terms: string[] = []
  const words = input.normalize('NFKC').match(/\p{Script=Han}+|(?:(?!\p{Script=Han})[\p{L}\d])+/gu) ?? []
  for (const word of words) {
    const chars = [...word]
    if (/\p{Script=Han}/u.test(word)) {
      for (let i=1; i<chars.length; i++) terms.push(chars[i-1]! + chars[i]!)
    } else {
      const parts = word.split(/(?<=[a-z])(?=[A-Z])/)
      if (parts.length > 1) terms.push(word.toLowerCase())
      terms.push(...parts.map(p => p.toLowerCase()))
    }
  }
  return terms.filter(t => !stop.has(t))
}

// BM25 over the bounded Markdown collection. No persistent index to invalidate.
export function lexical(query: string, notes: Note[]) {
  const terms = new Set(tokens(query))
  if (!terms.size || !notes.length) return []
  const df = new Map<string, number>()
  const docs = notes.map(note => {
    const words = tokens(note.text)
    const counts = new Map<string, number>()
    for (const token of words) {
      if (terms.has(token)) counts.set(token, (counts.get(token) ?? 0) + 1)
    }
    for (const token of counts.keys()) df.set(token, (df.get(token) ?? 0) + 1)
    return {note, counts, length:words.length}
  })
  const mean = docs.reduce((sum,d) => sum+d.length,0)/docs.length || 1
  const scored = docs.map(({note,counts,length}) => {
    let score = 0
    for (const [term, freq] of counts) {
      const idf = Math.log((docs.length + 1)/(df.get(term)! + 0.5))
      score += idf * freq * 2.2 / (freq + 1.2*(0.25 + 0.75*length/mean))
    }
    return {note,score}
  })
  return scored.filter(d => d.score > 0).sort((a,b) => b.score-a.score).map(d => d.note)
}

export type Selector = (query: string, candidates: Note[], signal: AbortSignal) => Promise<string[]>

export async function retrieve(query: string, notes: Note[], signal: AbortSignal, select?: Selector) {
  signal.throwIfAborted()
  const ranked = lexical(query, notes)
  const local = ranked.slice(0,3)
  if (!select || !notes.length) return {local, semantic:[], hits:local, mode:'local'}
  // Keep lexical candidates and leave room for paraphrases without any shared words.
  const candidates = [...new Set([...local,...notes])].slice(0,32)
    .map(({id,text}) => ({id,text:text.slice(0,120)}))
  try {
    const timeout = AbortSignal.any([signal, AbortSignal.timeout(5000)])
    const ids = await select(query.slice(0,600), candidates, timeout)
    timeout.throwIfAborted()
    const valid = new Set(candidates.map(c => c.id))
    if (!Array.isArray(ids) || ids.length > 3 || ids.some(id => !valid.has(id))) throw Error('无效记忆 ID')
    const semantic = Array.from(new Set(ids), id => notes.find(n => n.id === id)!)
    const hits = [...new Set([...semantic,...local])].slice(0,3)
    return {local,semantic,hits,mode:'hybrid'}
  } catch {
    signal.throwIfAborted()
    return {local,semantic:[],hits:local,mode:'fallback'}
  }
}

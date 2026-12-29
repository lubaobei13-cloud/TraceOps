export type Incident = {
  id: string
  title: string
  service: string
  priority: string
  query: string
  metric: string
  unit: string
  threshold: number
  points: number[]
  logs: string
}
export type Doc = { id: string; name: string; sample: boolean; count: number }
export type Chunk = { id: number; body: string; section: string }
export type Hit = Chunk & {
  doc: string
  name: string
  cosine: number
  lexical: number | null
  dense: number | null
  matches: string[]
}
export type Run = {
  id: string
  question: string
  observations?: string[]
  status: string
  hits: Hit[]
  answer: string
  trace: { name: string; detail: string }[]
  engine: string
  sample: string
  priority: string
  ticket?: number
  doc: string
  previous?: string
}
export type Ticket = {
  number: number
  title: string
  priority: string
  status: string
  run: string
  created: string
}
export type RecordItem = {
  id: string
  question: string
  state: string
  created: string
}
export type Health = { generator: string; encoder: string }
export const statuses: Record<string, string> = {
  answered: '已回答',
  pending: '待确认',
  created: '已建单',
  insufficient: '证据不足',
  dismissed: '已取消',
  open: '处理中',
  resolved: '已解决',
}
export const engines: Record<string, string> = {
  llm: '模型生成',
  extractive: '原文摘录',
  fallback: '已回退至原文',
  abstain: '证据不足',
}
export const numberLabel = (n: number) => 'INC-' + String(n).padStart(4, '0')
export const localTime = (s: string) =>
  new Date(s.replace(' ', 'T') + 'Z').toLocaleString('zh-CN', { hour12: false })
export async function api<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch('/api/' + url, options)
  if (!response.ok) {
    const data = await response.json().catch(() => ({}))
    throw Error(
      typeof data.detail === 'string'
        ? data.detail
        : '请求失败，请检查输入或服务状态（' + response.status + '）',
    )
  }
  return response.json()
}
export function send<T>(url: string, body: unknown, method = 'POST') {
  return api<T>(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

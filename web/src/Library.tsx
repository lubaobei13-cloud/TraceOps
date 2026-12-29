import { useRef, useState } from 'react'
import {
  ArrowRight,
  BookOpen,
  FileText,
  LoaderCircle,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import { api, type Chunk, type Doc, type Hit } from './types'

export default function Library({
  docs,
  refresh,
  ask,
  notify,
}: {
  docs: Doc[]
  refresh: () => Promise<void>
  ask: (id: string) => void
  notify: (s: string) => void
}) {
  const [busy, working] = useState(false)
  const [query, write] = useState('')
  const [method, choose] = useState('hybrid')
  const [hits, display] = useState<Hit[] | null>(null)
  const [preview, show] = useState<{ name: string; chunks: Chunk[] } | null>(
    null,
  )
  const file = useRef<HTMLInputElement>(null)
  async function action(fn: () => Promise<void>) {
    working(true)
    try {
      await fn()
    } catch (e) {
      notify((e as Error).message)
    } finally {
      working(false)
    }
  }
  async function upload(f: File) {
    const body = new FormData()
    body.append('file', f)
    const res = await api<{ duplicate: boolean; count: number }>('documents', {
      method: 'POST',
      body,
    })
    await refresh()
    display(null)
    notify(
      res.duplicate
        ? '内容已经存在，无需重复上传'
        : '已入库 ' + res.count + ' 个片段',
    )
  }
  async function remove(d: Doc) {
    if (
      !confirm(
        '删除「' + d.name + '」及其索引？历史报告和检查点将保留原文快照。',
      )
    )
      return
    await api('documents/' + d.id, { method: 'DELETE' })
    display(null)
    await refresh()
  }
  return (
    <>
      <div className="titleBar">
        <div>
          <h1>知识库</h1>
          <p className="dim">
            {docs.length} 份文档 · {docs.reduce((v, d) => v + d.count, 0)}{' '}
            个片段
          </p>
        </div>
        <input
          type="file"
          hidden
          ref={file}
          accept=".pdf,.md,.txt"
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) action(() => upload(f))
            e.target.value = ''
          }}
        />
        <button
          className="primary"
          disabled={busy}
          onClick={() => file.current?.click()}
        >
          {busy ? <LoaderCircle className="spin" /> : <Upload />}上传文档
        </button>
      </div>
      <div className="panel library">
        <div className="row spread">
          <h3>
            <Search />
            检索调试
          </h3>
          <small className="dim">
            支持 Markdown、TXT 和文本 PDF，单份不超过 5 MB
          </small>
        </div>
        <form
          className="row search"
          onSubmit={(e) => {
            e.preventDefault()
            action(async () =>
              display(
                await api(
                  'search?mode=' + method + '&q=' + encodeURIComponent(query),
                ),
              ),
            )
          }}
        >
          <input
            value={query}
            placeholder="搜索关键词、错误码或故障现象"
            maxLength={600}
            onChange={(e) => {
              write(e.target.value)
              display(null)
            }}
          />
          <select
            value={method}
            onChange={(e) => {
              choose(e.target.value)
              display(null)
            }}
          >
            <option value="hybrid">混合检索</option>
            <option value="bm25">BM25</option>
            <option value="dense">BGE 向量</option>
          </select>
          <button className="secondary" disabled={busy || !query.trim()}>
            检索
          </button>
        </form>
        {hits && (
          <>
            <button className="textLink" onClick={() => display(null)}>
              收起 {hits.length} 条结果 <X />
            </button>
            {hits.map((h, i) => (
              <div className="block" key={h.id}>
                <b>
                  {i + 1}. {h.section}
                </b>
                <p>{h.body}</p>
                <div className="tiny dim">
                  {h.name} · BM25 排名 {h.lexical ?? '—'} · 向量排名{' '}
                  {h.dense ?? '—'} · 余弦 {h.cosine}
                </div>
              </div>
            ))}
          </>
        )}
      </div>
      <div className="panel list">
        {docs.map((d) => (
          <div key={d.id} className="listRow">
            <FileText className="accent" />
            <button
              className="grow"
              onClick={() =>
                action(async () =>
                  show({
                    name: d.name,
                    chunks: await api('documents/' + d.id),
                  }),
                )
              }
            >
              {d.name}
              <span className="sub">
                {d.sample ? '内置样例' : '本地上传'} · {d.count} 个片段
              </span>
            </button>
            {!d.sample && (
              <button
                aria-label={'删除 ' + d.name}
                className="icon"
                onClick={() => action(() => remove(d))}
              >
                <Trash2 />
              </button>
            )}
            <button className="textLink" onClick={() => ask(d.id)}>
              提问
              <ArrowRight />
            </button>
          </div>
        ))}
      </div>
      {preview && (
        <div className="overlay" onClick={() => show(null)}>
          <div
            className="panel modal"
            role="dialog"
            aria-modal="true"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="row spread">
              <h3>
                <BookOpen />
                {preview.name}
              </h3>
              <button
                className="icon"
                aria-label="关闭"
                onClick={() => show(null)}
              >
                <X />
              </button>
            </div>
            {preview.chunks.map((c) => (
              <div className="block" key={c.id}>
                <b>{c.section}</b>
                <p>{c.body}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  )
}

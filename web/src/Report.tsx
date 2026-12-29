import { useState } from 'react'
import {
  ArrowUp,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  Download,
  FileText,
  GitBranch,
  LoaderCircle,
  Sparkles,
  Ticket,
} from 'lucide-react'
import { engines, numberLabel, statuses, type Run } from './types'

function exportMarkdown(run: Run) {
  const content = [
    '# ' + run.question,
    '',
    '状态：' + statuses[run.status],
    run.ticket ? numberLabel(run.ticket) : '',
    '## 现场观察',
    ...(run.observations || []),
    '',
    '## 排查建议',
    run.answer,
    '',
    '## 证据快照',
    ...run.hits.map(
      (h, i) =>
        '[' +
        (i + 1) +
        '] ' +
        h.name +
        ' · ' +
        h.section +
        '\n\n> ' +
        h.body.replaceAll('\n', '\n> '),
    ),
    '',
    '## 执行记录',
    ...run.trace.map((t) => '- ' + t.name + ' · ' + t.detail),
  ].join('\n\n')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(
    new Blob([content], { type: 'text/markdown;charset=utf-8' }),
  )
  a.download = 'TraceOps-' + run.id.slice(0, 8) + '.md'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 500)
}

export default function Report({
  run,
  review,
  follow,
  busy,
}: {
  run: Run
  review: (choice: boolean) => void
  follow: (q: string) => void
  busy: boolean
}) {
  const [selected, select] = useState(0)
  const [input, write] = useState('')
  const hit = run.hits[selected]
  function show(idx: number) {
    select(idx)
    if (innerWidth < 900)
      document.getElementById('sources')?.scrollIntoView({ behavior: 'smooth' })
  }
  return (
    <>
      <div className="titleBar">
        <div>
          <h1>分析报告</h1>
          <p className="dim">{run.question}</p>
        </div>
        <button className="secondary" onClick={() => exportMarkdown(run)}>
          <Download />
          导出 Markdown
        </button>
      </div>
      <section className="reports">
        <div className="stack">
          <div className="panel report">
            <div className="row spread">
              <h3>
                <Sparkles className="accent" />
                排查建议
              </h3>
              <small className="badge">{engines[run.engine]}</small>
            </div>
            {run.previous && (
              <p className="tiny dim">追问自「{run.previous}」</p>
            )}
            {run.observations?.length ? (
              <div className="observations">
                {run.observations.map((s, i) => (
                  <div key={i}>{s}</div>
                ))}
              </div>
            ) : null}
            <div className="answer">
              {run.answer.split(/(\[\d+\])/g).map((part, i) =>
                /^\[\d+\]$/.test(part) &&
                run.hits[Number(part.slice(1, -1)) - 1] ? (
                  <button
                    key={i}
                    className="cite"
                    onClick={() => show(Number(part.slice(1, -1)) - 1)}
                  >
                    {part}
                  </button>
                ) : (
                  part
                ),
              )}
            </div>
            {run.status === 'pending' ? (
              <div className="review">
                <h3>
                  <Ticket />
                  创建 {run.priority} 工单
                </h3>
                <p className="dim">
                  确认后保存到本地工单中心，不会操作线上服务。
                </p>
                <div className="row">
                  <button
                    className="primary"
                    disabled={busy}
                    onClick={() => review(true)}
                  >
                    <Check />
                    确认建单
                  </button>
                  <button
                    className="secondary"
                    disabled={busy}
                    onClick={() => review(false)}
                  >
                    取消建单
                  </button>
                </div>
              </div>
            ) : (
              <div className="resultState">
                <CheckCircle2 />
                {statuses[run.status]} {run.ticket && numberLabel(run.ticket)}
              </div>
            )}
          </div>
          <form
            className="panel follow"
            onSubmit={(e) => {
              e.preventDefault()
              if (input.trim().length > 1) follow(input.trim())
            }}
          >
            <input
              placeholder="结合上一问题继续查阅知识库…"
              value={input}
              onChange={(e) => write(e.target.value)}
              maxLength={600}
            />
            <button
              className="primary"
              disabled={busy || input.trim().length < 2}
              aria-label="发送追问"
            >
              {busy ? <LoaderCircle className="spin" /> : <ArrowUp />}
            </button>
          </form>
        </div>
        <div className="stack">
          <div className="panel sources" id="sources">
            <h3>
              <BookOpen />
              引用证据 <span className="dim">{run.hits.length}</span>
            </h3>
            {run.hits.map((h, i) => (
              <button
                className={'hit ' + (selected === i ? 'chosen' : '')}
                onClick={() => show(i)}
                key={i}
              >
                <FileText />
                <span>
                  [{i + 1}] {h.section}
                </span>
              </button>
            ))}
            {hit ? (
              <>
                <div className="tiny dim">{hit.name}</div>
                <p className="excerpt">{hit.body}</p>
                <div className="tiny dim">
                  BM25 排名 {hit.lexical ?? '—'} · 向量排名 {hit.dense ?? '—'} ·
                  余弦 {hit.cosine.toFixed(3)}
                </div>
              </>
            ) : (
              <p className="dim">暂无匹配的来源</p>
            )}
          </div>
          <details className="panel trace" open>
            <summary>
              <GitBranch />
              执行轨迹 <ChevronDown />
            </summary>
            {run.trace.map((s, i) => (
              <div key={i} className="step">
                <CheckCircle2 />
                <div>
                  {s.name}
                  <div className="dim tiny">{s.detail}</div>
                </div>
              </div>
            ))}
          </details>
        </div>
      </section>
    </>
  )
}

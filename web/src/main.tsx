import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowLeft,
  ArrowUpRight,
  BookOpen,
  Boxes,
  Braces,
  Check,
  ChevronRight,
  CircleHelp,
  Clock3,
  Database,
  FileClock,
  Files,
  LayoutDashboard,
  LoaderCircle,
  Menu,
  MessageSquareText,
  Network,
  Plus,
  Send,
  Server,
  Sparkles,
  Ticket,
  X,
  Zap,
} from 'lucide-react'
import {
  api,
  send,
  localTime,
  numberLabel,
  statuses,
  type Incident,
  type Doc,
  type Run,
  type Health,
  type RecordItem,
  type Ticket as WorkItem,
} from './types'
import { Chart, Telemetry } from './Telemetry'
import Library from './Library'
import Report from './Report'
import './style.css'

const nav = [
  ['排查工作台', LayoutDashboard],
  ['知识问答', MessageSquareText],
  ['知识库', BookOpen],
  ['工单中心', Ticket],
  ['历史记录', FileClock],
] as const
const prompts = [
  '灰度发布在什么条件下回退？',
  '怎么处理 Redis 缓存雪崩？',
  '复盘报告需要写哪些内容？',
]
function App() {
  const [page, go] = useState(0)
  const [menu, toggle] = useState(false)
  const [health, connect] = useState<Health>()
  const [cases, loadCases] = useState<Incident[]>([])
  const [idx, pick] = useState(0)
  const [docs, loadDocs] = useState<Doc[]>([])
  const [tickets, loadTickets] = useState<WorkItem[]>([])
  const [history, loadHistory] = useState<RecordItem[]>([])
  const [report, show] = useState<Run>()
  const [busy, working] = useState(false)
  const [question, write] = useState('')
  const [doc, scope] = useState('')
  const [logs, paste] = useState('')
  const [priority, level] = useState('P2')
  const [note, toast] = useState('')
  const timer = useRef(0)
  function notify(s: string) {
    toast(s)
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => toast(''), 4500)
  }
  const current = cases[idx]
  const open = tickets.filter((t) => t.status === 'open').length
  async function refresh() {
    const [d, t, h] = await Promise.all([
      api<Doc[]>('documents'),
      api<WorkItem[]>('tickets'),
      api<RecordItem[]>('runs'),
    ])
    loadDocs(d)
    loadTickets(t)
    loadHistory(h)
  }
  async function start() {
    try {
      const [c, info] = await Promise.all([
        api<Incident[]>('cases'),
        api<Health>('health'),
        refresh(),
      ])
      loadCases(c)
      write(c[0].query)
      connect(info)
    } catch {
      notify('未能连接服务，请检查后端后刷新')
    }
  }
  useEffect(() => {
    start()
  }, [])
  function select(i: number) {
    pick(i)
    write(cases[i]?.query ?? '')
    paste('')
    level('P2')
  }
  function navigate(n: number, id = '') {
    if (busy) return
    go(n)
    show(undefined)
    toggle(false)
    scope(id)
    if (n === 0) select(0)
    else write('')
    window.scrollTo(0, 0)
  }
  async function action(fn: () => Promise<unknown>) {
    working(true)
    try {
      await fn()
      await refresh()
    } catch (e) {
      notify((e as Error).message)
    } finally {
      working(false)
    }
  }
  function view(item: Run) {
    show(item)
    toggle(false)
    window.scrollTo(0, 0)
  }
  function run(follow?: string) {
    const analysis = page === 0 && !follow
    const input = follow || question.trim()
    if (input.length < 2 || busy || (analysis && !current && !logs.trim()))
      return
    action(async () =>
      view(
        await send<Run>('runs', {
          question: input,
          doc: follow ? report?.doc : doc,
          parent: follow ? report?.id : undefined,
          sample: analysis ? current?.id : undefined,
          logs: analysis && !current ? logs : undefined,
          priority,
        }),
      ),
    )
  }
  function review(approve: boolean) {
    action(async () =>
      show(await send<Run>('runs/' + report!.id + '/review', { approve })),
    )
  }
  function openReport(id: string) {
    action(async () => view(await api<Run>('runs/' + id)))
  }
  const disabled =
    busy ||
    question.trim().length < 2 ||
    (page === 0 && !current && !logs.trim())
  return (
    <div className="app">
      {menu && <div className="scrim" onClick={() => toggle(false)} />}
      <aside className={menu ? 'expanded' : ''}>
        <div className="brand">
          <img src="/mark.svg" />
          TraceOps
        </div>
        <div className="groupTitle">工作空间</div>
        {nav.map(([name, Icon], i) => (
          <button
            key={i}
            className={'nav ' + (page === i ? 'active' : '')}
            onClick={() => navigate(i)}
            disabled={busy}
          >
            <Icon />
            {name}
            {i === 3 && open > 0 && <span className="count">{open}</span>}
          </button>
        ))}
        <div className="recent">
          <div className="groupTitle">最近分析</div>
          {history.slice(0, 4).map((h) => (
            <button
              className="recentItem"
              key={h.id}
              disabled={busy}
              onClick={() => openReport(h.id)}
            >
              <Clock3 />
              <span>{h.question}</span>
            </button>
          ))}
          {!history.length && <div className="muted">还没有分析记录</div>}
        </div>
        <div className="sideFoot">
          <div className="row">
            <Server />
            <b>推理配置</b>
          </div>
          <div className="tiny">BGE-small-zh · ONNX</div>
          <div className="tiny">
            {health?.generator === 'extractive'
              ? '本地原文摘录'
              : health?.generator}
          </div>
        </div>
      </aside>
      <main>
        <header>
          <button
            className="icon mobile"
            aria-label="菜单"
            onClick={() => toggle(true)}
          >
            <Menu />
          </button>
          <span className="crumb">
            工作空间 <ChevronRight />
          </span>
          {report ? (
            <button onClick={() => show(undefined)} className="textLink">
              <ArrowLeft />
              返回{nav[page][0]}
            </button>
          ) : (
            <b>{nav[page][0]}</b>
          )}
          <div className="row actions">
            <span className={'status ' + (health ? 'ok' : '')}>
              {health ? '服务在线' : '连接中'}
            </span>
            <a href="/docs" target="_blank" rel="noreferrer">
              <Braces />
              API 文档
              <ArrowUpRight size={14} />
            </a>
          </div>
        </header>
        <div className="workspace">
          {!health ? (
            <div className="empty">
              <LoaderCircle className="spin" />
              正在连接本地工作空间
              <button className="secondary" onClick={start}>
                重试
              </button>
            </div>
          ) : report ? (
            <Report
              key={report.id}
              run={report}
              follow={run}
              busy={busy}
              review={review}
            />
          ) : page === 2 ? (
            <Library
              docs={docs}
              refresh={refresh}
              notify={notify}
              ask={(id) => navigate(1, id)}
            />
          ) : page <= 1 ? (
            <div className={page === 1 ? 'qa' : ''}>
              <div className="titleBar">
                <div>
                  <h1>{page === 0 ? '故障排查' : '知识问答'}</h1>
                  <p className="dim">
                    {page === 0
                      ? '选择一个演示现场，或粘贴日志，结合知识库定位问题。'
                      : '基于文档提问，查看原文和检索依据。'}
                  </p>
                </div>
                {page === 0 && (
                  <button
                    className="secondary"
                    disabled={busy}
                    onClick={() => select(current ? -1 : 0)}
                  >
                    {current ? <Plus /> : <ArrowLeft />}
                    {current ? '自定义日志' : '返回演示'}
                  </button>
                )}
              </div>
              {page === 0 && current && (
                <>
                  <div className="cases">
                    {cases.map((c, i) => {
                      const Icon = [Network, Boxes, Database][i]
                      return (
                        <button
                          key={c.id}
                          disabled={busy}
                          aria-pressed={idx === i}
                          className={'case ' + (idx === i ? 'chosen' : '')}
                          onClick={() => select(i)}
                        >
                          <div className="row">
                            <span className={'caseIcon c' + i}>
                              <Icon />
                            </span>
                            <strong>{c.title}</strong>
                            <span className={'priority ' + c.priority}>
                              {c.priority}
                            </span>
                          </div>
                          <div className="row spread">
                            <code>{c.service}</code>
                            <Chart item={c} mini />
                          </div>
                        </button>
                      )
                    })}
                  </div>
                  <div className="sectionHead">
                    <h2>现场快照</h2>
                    <span className="sample">演示数据</span>
                    <span className="dim tiny">最近 24 分钟</span>
                  </div>
                  <Telemetry item={current} />
                </>
              )}
              {page === 0 && !current && (
                <div className="panel custom">
                  <div className="row spread">
                    <h3>
                      <Files />
                      现场日志
                    </h3>
                    <select
                      aria-label="工单优先级"
                      value={priority}
                      onChange={(e) => level(e.target.value)}
                    >
                      <option>P1</option>
                      <option>P2</option>
                      <option>P3</option>
                    </select>
                  </div>
                  <textarea
                    maxLength={12000}
                    placeholder="粘贴脱敏日志，如 ERROR POOL_TIMEOUT wait=3000ms"
                    value={logs}
                    onChange={(e) => paste(e.target.value)}
                  />
                  <div className="tiny dim">
                    仅粘贴已脱敏内容。日志将写入本地检查点。{logs.length} /
                    12000
                  </div>
                </div>
              )}
              <div className="panel composer">
                <div className="row spread">
                  <h3>
                    <Sparkles className="accent" />
                    {page === 0 ? '排查助手' : '向知识库提问'}
                  </h3>
                  <label className="scope">
                    <BookOpen />
                    <select
                      aria-label="检索范围"
                      value={doc}
                      onChange={(e) => scope(e.target.value)}
                    >
                      <option value="">
                        全部知识库 · {docs.length} 份文档
                      </option>
                      {docs.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <textarea
                  aria-label="问题"
                  maxLength={600}
                  placeholder="描述故障现象或输入问题…"
                  value={question}
                  onChange={(e) => write(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.ctrlKey && e.key === 'Enter') run()
                  }}
                />
                <div className="row spread">
                  <span className="hint">
                    <Zap />
                    混合检索 <i /> {page === 0 ? '日志分析' : '引用溯源'}
                  </span>
                  <div className="row">
                    <kbd>Ctrl + Enter</kbd>
                    <button
                      className="primary"
                      disabled={disabled}
                      onClick={() => run()}
                    >
                      {busy ? <LoaderCircle className="spin" /> : <Send />}
                      {busy
                        ? '正在分析…'
                        : page === 0
                          ? '开始排查'
                          : '发送问题'}
                    </button>
                  </div>
                </div>
              </div>
              {page === 1 && (
                <div className="promptList">
                  <h3>
                    <CircleHelp />
                    试试这些问题
                  </h3>
                  {prompts.map((q) => (
                    <button key={q} onClick={() => write(q)}>
                      {q}
                      <ArrowUpRight />
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <>
              <div className="titleBar">
                <div>
                  <h1>{nav[page][0]}</h1>
                  <p className="dim">
                    {page === 3
                      ? '共 ' +
                        tickets.length +
                        ' 张本地工单，' +
                        open +
                        ' 张处理中。'
                      : '查看最近 100 条分析记录，继续待确认的审批。'}
                  </p>
                </div>
                <button className="secondary" onClick={() => navigate(0)}>
                  <Plus />
                  新建排查
                </button>
              </div>
              <div className="panel list">
                {page === 3
                  ? tickets.map((t) => (
                      <div className="listRow" key={t.number}>
                        <span className={'priority ' + t.priority}>
                          {t.priority}
                        </span>
                        <button
                          className="grow"
                          onClick={() => openReport(t.run)}
                        >
                          {t.title}
                          <span className="sub">
                            {numberLabel(t.number)} · {localTime(t.created)}
                          </span>
                        </button>
                        <span className="badge">{statuses[t.status]}</span>
                        <button
                          className="textLink"
                          disabled={busy}
                          onClick={() =>
                            action(() =>
                              send(
                                'tickets/' + t.number,
                                {
                                  status:
                                    t.status === 'open' ? 'resolved' : 'open',
                                },
                                'PATCH',
                              ),
                            )
                          }
                        >
                          {t.status === 'open' ? (
                            <>
                              <Check />
                              解决
                            </>
                          ) : (
                            '重开'
                          )}
                        </button>
                      </div>
                    ))
                  : history.map((h) => (
                      <button
                        className="listRow"
                        key={h.id}
                        disabled={busy}
                        onClick={() => openReport(h.id)}
                      >
                        <FileClock className="accent" />
                        <span className="grow">
                          {h.question}
                          <span className="sub">{localTime(h.created)}</span>
                        </span>
                        <span className="badge">{statuses[h.state]}</span>
                        <ChevronRight />
                      </button>
                    ))}
                {!(page === 3 ? tickets : history).length && (
                  <div className="empty">
                    <Files />
                    {page === 3
                      ? '确认建单后，工单会出现在这里'
                      : '还没有分析记录'}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </main>
      {note && (
        <div className="toast" role="status">
          {note}
          <button
            className="icon"
            aria-label="关闭提示"
            onClick={() => toast('')}
          >
            <X />
          </button>
        </div>
      )}
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<App />)

import { Activity, Terminal, Clipboard, Check, AlertCircle } from 'lucide-react'
import { useState } from 'react'
import type { Incident } from './types'

export function Chart({
  item,
  mini = false,
}: {
  item: Incident
  mini?: boolean
}) {
  const width = mini ? 100 : 480,
    height = mini ? 34 : 126
  const lo = mini ? Math.min(...item.points) * 0.82 : 0
  const hi = Math.max(...item.points) * 1.12
  const y = (v: number) => height - ((v - lo) / (hi - lo)) * height
  const coords = item.points.map((v, i) => [
    (i * width) / (item.points.length - 1),
    y(v),
  ])
  const line = coords
    .map(([x, y], i) => (i ? 'L' : 'M') + x + ',' + y)
    .join(' ')
  const uid = 'fill-' + (mini ? 'm' : 'c') + item.id
  const color = mini
    ? { payment: '#e16a4a', queue: '#9877dd', cache: '#4187cf' }[item.id]
    : '#098d78'
  return (
    <svg
      className={mini ? 'mini' : 'chart'}
      viewBox={mini ? '0 0 100 36' : '-4 -4 494 160'}
      preserveAspectRatio="none"
      aria-label={item.metric + '趋势'}
      role="img"
    >
      <defs>
        <linearGradient id={uid} x1="0" y1="0" x2="0" y2="1">
          <stop stopColor={color} stopOpacity=".21" />
          <stop stopColor={color} offset="1" stopOpacity=".005" />
        </linearGradient>
      </defs>
      {!mini &&
        [0, 1, 2, 3, 4].map((i) => (
          <line
            key={i}
            x1={0}
            x2={width}
            y1={(i * height) / 4}
            y2={(i * height) / 4}
            stroke="#e9edf1"
            strokeDasharray="4 3"
          />
        ))}
      <path d={line + ' V' + height + ' H0 Z'} fill={'url(#' + uid + ')'} />
      <path
        d={line}
        fill="none"
        stroke={color}
        strokeWidth={mini ? 1.8 : 2.5}
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
      {!mini && (
        <>
          <line
            x1="0"
            y1={y(item.threshold)}
            x2={width}
            y2={y(item.threshold)}
            stroke="#e68b57"
            strokeDasharray="5 4"
          />
          <text x="1" y={y(item.threshold) - 6} fill="#c66c38">
            阈值 {item.threshold}
          </text>
          {coords.map(([x, y], i) => (
            <circle
              key={i}
              cx={x}
              cy={y}
              r={i === 23 ? 4 : 5}
              className={i !== 23 ? 'dot' : ''}
              fill={color}
              stroke="white"
              strokeWidth="1.5"
            >
              <title>
                {'14:' +
                  String(i).padStart(2, '0') +
                  ' · ' +
                  item.points[i] +
                  item.unit}
              </title>
            </circle>
          ))}
          {[0, 6, 12, 18, 23].map((i) => (
            <text
              key={i}
              x={coords[i][0]}
              y={149}
              textAnchor={i === 0 ? 'start' : i === 23 ? 'end' : 'middle'}
              fill="#798793"
            >
              14:{String(i).padStart(2, '0')}
            </text>
          ))}
        </>
      )}
    </svg>
  )
}
export function Telemetry({ item }: { item: Incident }) {
  const [copied, setCopied] = useState(false)
  const latest = item.points.at(-1)!
  return (
    <section className="telemetry">
      <div className="panel metric">
        <div className="row spread">
          <h3>
            <Activity />
            {item.metric}
          </h3>
          <span className="dim tiny">14:00 – 14:23</span>
        </div>
        <div className="row value">
          <strong>{latest.toLocaleString('en-US')}</strong>
          {item.unit}
          {latest > item.threshold && (
            <span className="alarm">
              <AlertCircle size={13} /> 超出阈值
            </span>
          )}
        </div>
        <Chart item={item} />
      </div>
      <div className="panel logs">
        <div className="row spread">
          <h3>
            <Terminal />
            现场日志
          </h3>
          <button
            aria-label="复制日志"
            className="icon"
            onClick={async () => {
              await navigator.clipboard.writeText(item.logs)
              setCopied(true)
              setTimeout(() => setCopied(false), 1300)
            }}
          >
            {copied ? <Check /> : <Clipboard />}
          </button>
        </div>
        <div className="console">
          {item.logs.split('\n').map((line, i) => {
            const [time, level, ...rest] = line.split(' ')
            return (
              <div className="logLine" key={i}>
                <span>{time}</span>
                <b className={level}>{level}</b>
                <div>{rest.join(' ')}</div>
              </div>
            )
          })}
        </div>
      </div>
    </section>
  )
}

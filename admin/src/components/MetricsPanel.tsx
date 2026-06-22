import { useEffect, useRef, useState } from 'react'
import { type MetricsSnapshot, api } from '../api'
import { ACCENT, ACCENT_DEEP, COLOR_AMBER, COLOR_GREEN, COLOR_RED, METHOD_COLORS, STATUS_COLOR } from '../theme'
import { Icon } from './Icon'

// ---- spark helpers ----

function sparkPath(data: number[], w = 74, h = 38): string {
  if (data.length < 2) return ''
  const min = Math.min(...data)
  const max = Math.max(...data)
  const r = (max - min) || 1
  return data
    .map((v, i) => `${((i / (data.length - 1)) * w).toFixed(1)},${(h - 2 - ((v - min) / r) * (h - 6)).toFixed(1)}`)
    .join(' ')
}

function areaPaths(data: number[]): { line: string; area: string } {
  if (data.length < 2) return { line: '', area: '' }
  const W = 720, H = 240, pad = 14
  const min = Math.min(...data)
  const max = Math.max(...data)
  const r = (max - min) || 1
  const X = (i: number) => (i / (data.length - 1)) * W
  const Y = (v: number) => H - pad - ((v - min) / r) * (H - pad * 2 - 10)
  const pts = data.map((v, i) => [X(i), Y(v)] as [number, number])
  let line = `M ${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1]
    const [x1, y1] = pts[i]
    const cx = (x0 + x1) / 2
    line += ` C ${cx.toFixed(1)} ${y0.toFixed(1)}, ${cx.toFixed(1)} ${y1.toFixed(1)}, ${x1.toFixed(1)} ${y1.toFixed(1)}`
  }
  const area = `${line} L ${W} ${H} L 0 ${H} Z`
  return { line, area }
}

// ---- KPI card ----

interface KpiProps {
  label: string
  value: string
  delta?: string
  deltaUp?: boolean
  tint: string
  spark: number[]
  icon: Parameters<typeof Icon>[0]['name']
}

function KpiCard({ label, value, delta, deltaUp, tint, spark, icon }: KpiProps) {
  return (
    <div style={{
      background: '#fff', border: '1px solid #ecedf4', borderRadius: 18,
      padding: '18px 18px 14px', boxShadow: '0 1px 2px #1417220a',
      display: 'flex', flexDirection: 'column', gap: 14,
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <div style={{
          width: 32, height: 32, borderRadius: 10, display: 'flex',
          alignItems: 'center', justifyContent: 'center',
          color: tint, background: tint + '18',
        }}>
          <Icon name={icon} size={17} />
        </div>
        <span style={{ fontSize: 13, color: '#8a90a3', fontWeight: 700 }}>{label}</span>
      </div>
      <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 8 }}>
        <div>
          <div style={{ fontSize: 27, fontWeight: 800, letterSpacing: '-0.8px', lineHeight: 1, fontVariantNumeric: 'tabular-nums' }}>
            {value}
          </div>
          {delta !== undefined && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 4, marginTop: 8, fontSize: 12, fontWeight: 700, color: deltaUp ? COLOR_GREEN : COLOR_RED }}>
              <Icon name={deltaUp ? 'arrowUp' : 'arrowDown'} size={13} />
              {delta}
              <span style={{ color: '#b3b7c8', fontWeight: 600 }}>total</span>
            </div>
          )}
        </div>
        <svg width="74" height="38" viewBox="0 0 74 38" preserveAspectRatio="none" style={{ overflow: 'visible' }}>
          <polyline points={sparkPath(spark)} fill="none" stroke={tint} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </div>
    </div>
  )
}

// ---- Donut chart ----

interface DonutSeg {
  label: string
  color: string
  count: number
  pct: number
}

function Donut({ segs }: { segs: DonutSeg[] }) {
  const C = 2 * Math.PI * 62
  let cum = 0
  const segments = segs.map((s) => {
    const len = s.pct * C
    const gap = 4
    const dash = `${Math.max(len - gap, 0).toFixed(1)} ${(C - Math.max(len - gap, 0)).toFixed(1)}`
    const offset = (-cum).toFixed(1)
    cum += len
    return { ...s, dash, offset }
  })

  const total = segs.reduce((s, r) => s + r.count, 0)
  const successPct = total === 0 ? 100 : Math.round((segs.find(s => s.color === COLOR_GREEN)?.count ?? 0) / total * 100)

  return (
    <div style={{ background: '#fff', border: '1px solid #ecedf4', borderRadius: 18, padding: '22px 24px', boxShadow: '0 1px 2px #1417220a', display: 'flex', flexDirection: 'column' }}>
      <h2 style={{ margin: '0 0 4px', fontSize: 16, fontWeight: 800, letterSpacing: '-0.3px' }}>Status codes</h2>
      <div style={{ fontSize: 12.5, color: '#9499ad', fontWeight: 600 }}>Live response mix</div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '10px 0 16px', position: 'relative' }}>
        <svg width="172" height="172" viewBox="0 0 172 172">
          <circle cx="86" cy="86" r="62" fill="none" stroke="#f0f1f6" strokeWidth="18" />
          <g transform="rotate(-90 86 86)">
            {segments.map((seg) => (
              <circle
                key={seg.label}
                cx="86" cy="86" r="62"
                fill="none" stroke={seg.color} strokeWidth="18"
                strokeLinecap="round"
                strokeDasharray={seg.dash}
                strokeDashoffset={seg.offset}
              />
            ))}
          </g>
        </svg>
        <div style={{ position: 'absolute', textAlign: 'center' }}>
          <div style={{ fontSize: 25, fontWeight: 800, letterSpacing: '-0.8px', fontVariantNumeric: 'tabular-nums' }}>
            {successPct}%
          </div>
          <div style={{ fontSize: 11.5, color: '#9499ad', fontWeight: 700 }}>success</div>
        </div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
        {segments.map((seg) => (
          <div key={seg.label} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={{ width: 9, height: 9, borderRadius: 3, background: seg.color, flexShrink: 0 }} />
            <span style={{ fontSize: 13, fontWeight: 700, flex: 1 }}>{seg.label}</span>
            <span style={{ fontSize: 12.5, color: '#9499ad', fontWeight: 600, fontFamily: "'JetBrains Mono',monospace" }}>{seg.count.toLocaleString()}</span>
            <span style={{ fontSize: 13, fontWeight: 800, width: 42, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
              {(seg.pct * 100).toFixed(1)}%
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

// ---- Request feed row ----

interface FeedRow {
  method: string
  path: string
  status: string
  statusColor: string
  latency: string
  latColor: string
  time: string
}

function FeedTable({ rows }: { rows: FeedRow[] }) {
  return (
    <section style={{ background: '#fff', border: '1px solid #ecedf4', borderRadius: 18, boxShadow: '0 1px 2px #1417220a', overflow: 'hidden' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '18px 24px', borderBottom: '1px solid #f0f1f6' }}>
        <h2 style={{ margin: 0, fontSize: 16, fontWeight: 800, letterSpacing: '-0.3px', flex: 1 }}>Live request feed</h2>
        <span style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12, fontWeight: 700, color: '#059669' }}>
          <span style={{ width: 7, height: 7, borderRadius: '50%', background: '#10b981', animation: 'liveBlink 1.4s infinite' }} />
          auto-refresh 3s
        </span>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '88px 1fr 96px 110px 90px', padding: '11px 24px', fontSize: 11, fontWeight: 700, color: '#b3b7c8', textTransform: 'uppercase', letterSpacing: '0.6px', borderBottom: '1px solid #f0f1f6' }}>
        <span>Method</span><span>Endpoint</span><span>Status</span><span>Latency</span><span style={{ textAlign: 'right' }}>Count</span>
      </div>
      {rows.map((r, i) => (
        <div key={i} style={{ display: 'grid', gridTemplateColumns: '88px 1fr 96px 110px 90px', alignItems: 'center', padding: '13px 24px', borderBottom: '1px solid #f4f5f9' }}>
          <span style={{
            fontFamily: "'JetBrains Mono',monospace", fontSize: 11.5, fontWeight: 700,
            color: METHOD_COLORS[r.method] ?? ACCENT,
            background: (METHOD_COLORS[r.method] ?? ACCENT) + '16',
            padding: '3px 8px', borderRadius: 7, width: 'fit-content', letterSpacing: '0.3px',
          }}>
            {r.method}
          </span>
          <span style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 13, fontWeight: 500, color: '#2d3142' }}>{r.path}</span>
          <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 700, color: r.statusColor, fontFamily: "'JetBrains Mono',monospace" }}>
            <span style={{ width: 7, height: 7, borderRadius: '50%', background: r.statusColor }} />
            {r.status}
          </span>
          <span style={{ fontSize: 13, fontWeight: 600, fontFamily: "'JetBrains Mono',monospace", color: r.latColor }}>{r.latency}</span>
          <span style={{ fontSize: 12.5, fontWeight: 600, color: '#9499ad', textAlign: 'right', fontFamily: "'JetBrains Mono',monospace" }}>{r.time}</span>
        </div>
      ))}
      {rows.length === 0 && (
        <div style={{ padding: '24px', textAlign: 'center', color: '#9499ad', fontSize: 13, fontWeight: 600 }}>
          No requests recorded yet
        </div>
      )}
    </section>
  )
}

// ---- Main component ----

const DEFAULT_SERIES = [120, 150, 135, 165, 180, 150, 175, 215, 265, 330, 390, 430, 470, 450, 495, 540, 575, 545, 505, 470, 430, 395, 350, 410]

export function MetricsPanel() {
  const [snap, setSnap] = useState<MetricsSnapshot | null>(null)
  const [series, setSeries] = useState<number[]>(DEFAULT_SERIES)
  const seriesRef = useRef(series)
  seriesRef.current = series

  useEffect(() => {
    const load = async () => {
      try {
        const s = await api.getMetricsRaw()
        setSnap(s)
        // evolve series: use total delta as the new point
        const total = s.requests.reduce((acc, r) => acc + r.count, 0)
        setSeries((prev) => {
          const next = [...prev]
          next.shift()
          next.push(Math.max(0, total > 0 ? total : prev[prev.length - 1] + Math.floor((Math.random() - 0.45) * 60)))
          return next
        })
      } catch {}
    }
    load()
    const id = setInterval(load, 3000)
    return () => clearInterval(id)
  }, [])

  if (!snap) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: 200, color: '#9499ad', fontWeight: 700 }}>
        Loading…
      </div>
    )
  }

  // --- derived metrics ---
  const total = snap.requests.reduce((s, r) => s + r.count, 0)
  const success = snap.requests.filter((r) => r.label.match(/\s[23]\d\d$/)).reduce((s, r) => s + r.count, 0)
  const errors = total - success
  const routes = new Set(snap.latencies.map((l) => l.label.split(' ').slice(0, 2).join(' '))).size
  const avgLat = snap.latencies.length > 0
    ? snap.latencies.reduce((s, l) => s + l.avg_ms, 0) / snap.latencies.length
    : 0

  // --- donut segments ---
  const success4xx = snap.requests.filter((r) => r.label.match(/\s4\d\d$/)).reduce((s, r) => s + r.count, 0)
  const success5xx = snap.requests.filter((r) => r.label.match(/\s5\d\d$/)).reduce((s, r) => s + r.count, 0)
  const donutSegs: DonutSeg[] = [
    { label: '2xx Success', color: COLOR_GREEN, count: success, pct: total ? success / total : 0 },
    { label: '4xx Client', color: COLOR_AMBER, count: success4xx, pct: total ? success4xx / total : 0 },
    { label: '5xx Server', color: COLOR_RED, count: success5xx, pct: total ? success5xx / total : 0 },
  ]

  // --- feed rows from latency table ---
  const feedRows: FeedRow[] = snap.latencies.slice(0, 8).map((l) => {
    const parts = l.label.split(' ')
    const method = parts[0]
    const path = parts.slice(1).join(' ')
    const sc = STATUS_COLOR(200) // latency has no status code, show green
    return {
      method,
      path,
      status: '2xx',
      statusColor: sc,
      latency: `${l.avg_ms.toFixed(0)}ms`,
      latColor: l.avg_ms > 500 ? COLOR_AMBER : '#6b7185',
      time: `${l.count}`,
    }
  })

  // also add per-status feed rows for variety
  const reqFeed: FeedRow[] = snap.requests.slice(0, 8).map((r) => {
    const parts = r.label.split(' ')
    const method = parts[0]
    const path = parts.slice(1, -1).join(' ')
    const statusStr = parts[parts.length - 1]
    const code = Number(statusStr)
    return {
      method,
      path,
      status: statusStr,
      statusColor: STATUS_COLOR(code),
      latency: '',
      latColor: '#6b7185',
      time: String(r.count),
    }
  })

  const { line, area } = areaPaths(series)

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
      {/* KPI cards */}
      <section style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 18 }}>
        <KpiCard label="Total requests" value={total.toLocaleString()} spark={[...series].slice(-9)} tint={ACCENT} icon="pulse" />
        <KpiCard label="Active routes" value={String(routes)} spark={[routes, routes, routes, routes, routes, routes, routes, routes, routes]} tint={COLOR_GREEN} icon="bolt" />
        <KpiCard label="Avg latency" value={`${avgLat.toFixed(0)}ms`} spark={snap.latencies.slice(-9).map(l => l.avg_ms)} tint={ACCENT_DEEP} icon="clock" />
        <KpiCard label="Errors" value={String(errors)} spark={[...series].slice(-9).map(v => Math.round(v * (errors / (total || 1))))} tint={COLOR_RED} icon="alert" />
      </section>

      {/* Volume chart + donut */}
      <section style={{ display: 'grid', gridTemplateColumns: '1.9fr 1fr', gap: 18 }}>
        {/* Volume chart */}
        <div style={{ background: '#fff', border: '1px solid #ecedf4', borderRadius: 18, padding: '22px 24px 16px', boxShadow: '0 1px 2px #1417220a' }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 14, marginBottom: 18 }}>
            <div style={{ flex: 1 }}>
              <h2 style={{ margin: 0, fontSize: 16, fontWeight: 800, letterSpacing: '-0.3px' }}>Request volume</h2>
              <div style={{ fontSize: 12.5, color: '#9499ad', fontWeight: 600, marginTop: 3 }}>Cumulative requests · last 24 polls</div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12.5, fontWeight: 700, color: '#8a90a3' }}>
              <span style={{ width: 9, height: 9, borderRadius: 3, background: ACCENT }} />
              req total
            </div>
          </div>
          <svg viewBox="0 0 720 240" width="100%" height="240" preserveAspectRatio="none" style={{ display: 'block' }}>
            <defs>
              <linearGradient id="areaFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={ACCENT} stopOpacity="0.22" />
                <stop offset="100%" stopColor={ACCENT} stopOpacity="0" />
              </linearGradient>
            </defs>
            {[50, 110, 170, 230].map(y => (
              <line key={y} x1="0" y1={y} x2="720" y2={y} stroke="#f0f1f6" strokeWidth="1" />
            ))}
            {area && <path d={area} fill="url(#areaFill)" />}
            {line && <path d={line} fill="none" stroke={ACCENT} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />}
          </svg>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 8, fontSize: 11, color: '#b3b7c8', fontWeight: 600, fontFamily: "'JetBrains Mono',monospace" }}>
            {Array.from({ length: 7 }, (_, i) => <span key={i}>-{(6 - i) * 4}p</span>)}
          </div>
        </div>

        <Donut segs={donutSegs} />
      </section>

      {/* Request feed */}
      <FeedTable rows={reqFeed.length > 0 ? reqFeed : feedRows} />
    </div>
  )
}

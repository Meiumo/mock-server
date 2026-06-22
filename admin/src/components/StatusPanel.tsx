import { useEffect, useState } from 'react'
import { type SystemStatus, api } from '../api'
import { CB_COLOR, COLOR_GREEN, COLOR_RED } from '../theme'

interface RowProps {
  label: string
  ok: boolean
  message: string
  detail?: string
}

function StatusRow({ label, ok, message, detail }: RowProps) {
  return (
    <div style={{
      display: 'grid',
      gridTemplateColumns: '140px 1fr auto',
      alignItems: 'center',
      padding: '14px 24px',
      borderBottom: '1px solid #f4f5f9',
      gap: 12,
    }}>
      <span style={{ fontSize: 13.5, fontWeight: 700, color: '#2d3142' }}>{label}</span>
      <span style={{ fontSize: 13, color: '#6b7185', fontFamily: "'JetBrains Mono', monospace" }}>
        {message}
        {detail && <span style={{ color: '#b3b7c8', marginLeft: 8 }}>{detail}</span>}
      </span>
      <span style={{
        fontSize: 12, fontWeight: 700,
        color: ok ? COLOR_GREEN : COLOR_RED,
        background: (ok ? COLOR_GREEN : COLOR_RED) + '18',
        padding: '4px 10px', borderRadius: 7, whiteSpace: 'nowrap',
      }}>
        {ok ? 'UP' : 'DOWN'}
      </span>
    </div>
  )
}

function SectionHeader({ title }: { title: string }) {
  return (
    <div style={{
      padding: '11px 24px',
      fontSize: 11, fontWeight: 700, color: '#b3b7c8',
      textTransform: 'uppercase', letterSpacing: '0.6px',
      borderBottom: '1px solid #f0f1f6',
      background: '#fafbfc',
    }}>
      {title}
    </div>
  )
}

export function StatusPanel() {
  const [status, setStatus] = useState<SystemStatus | null>(null)
  const [lastPoll, setLastPoll] = useState<Date | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = async () => {
    try {
      const s = await api.getStatus()
      setStatus(s)
      setLastPoll(new Date())
      setError(null)
    } catch (e) {
      setError(String(e))
    }
  }

  useEffect(() => {
    load()
    const id = setInterval(load, 10000)
    return () => clearInterval(id)
  }, [])

  const allOk = status ? status.server.ok && status.redis.ok && status.kafka.ok : false
  const cbColor = status ? CB_COLOR[status.chaos.circuit_breaker] ?? COLOR_GREEN : '#9499ad'

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>

      {/* Summary banner */}
      <div style={{
        background: allOk ? COLOR_GREEN + '10' : COLOR_RED + '10',
        border: `1px solid ${allOk ? COLOR_GREEN : COLOR_RED}33`,
        borderRadius: 16, padding: '16px 24px',
        display: 'flex', alignItems: 'center', gap: 12,
      }}>
        <span style={{
          width: 10, height: 10, borderRadius: '50%', flexShrink: 0,
          background: allOk ? COLOR_GREEN : COLOR_RED,
          boxShadow: `0 0 0 3px ${(allOk ? COLOR_GREEN : COLOR_RED)}22`,
          animation: 'dashPulse 2s infinite',
        }} />
        <span style={{ fontSize: 14, fontWeight: 800, color: allOk ? '#059669' : '#e11d48' }}>
          {status === null ? 'Checking…' : allOk ? 'All systems operational' : 'Degraded - one or more components unreachable'}
        </span>
        {lastPoll && (
          <span style={{ marginLeft: 'auto', fontSize: 12, color: '#9499ad', fontFamily: "'JetBrains Mono', monospace" }}>
            polled {lastPoll.toLocaleTimeString()}
          </span>
        )}
      </div>

      {error && (
        <div style={{ background: '#fff0f0', border: '1px solid #f43f5e33', borderRadius: 12, padding: '12px 16px', fontSize: 13, color: '#f43f5e', fontWeight: 600 }}>
          {error}
        </div>
      )}

      {/* Components */}
      <section style={{ background: '#fff', border: '1px solid #ecedf4', borderRadius: 18, boxShadow: '0 1px 2px #1417220a', overflow: 'hidden' }}>
        <div style={{ padding: '18px 24px', borderBottom: '1px solid #f0f1f6' }}>
          <h2 style={{ margin: 0, fontSize: 16, fontWeight: 800, letterSpacing: '-0.3px' }}>Components</h2>
        </div>

        <SectionHeader title="Core" />
        {status ? (
          <StatusRow label="Server" ok={status.server.ok} message={status.server.message} />
        ) : (
          <StatusRow label="Server" ok={false} message="checking…" />
        )}

        <SectionHeader title="Infrastructure" />
        {status ? (
          <>
            <StatusRow label="Redis" ok={status.redis.ok} message={status.redis.message} />
            <StatusRow label="Kafka" ok={status.kafka.ok} message={status.kafka.message} />
          </>
        ) : (
          <>
            <StatusRow label="Redis" ok={false} message="checking…" />
            <StatusRow label="Kafka" ok={false} message="checking…" />
          </>
        )}
      </section>

      {/* Chaos state */}
      <section style={{ background: '#fff', border: '1px solid #ecedf4', borderRadius: 18, boxShadow: '0 1px 2px #1417220a', overflow: 'hidden' }}>
        <div style={{ padding: '18px 24px', borderBottom: '1px solid #f0f1f6' }}>
          <h2 style={{ margin: 0, fontSize: 16, fontWeight: 800, letterSpacing: '-0.3px' }}>Chaos state</h2>
          <div style={{ fontSize: 12.5, color: '#9499ad', fontWeight: 600, marginTop: 3 }}>current runtime configuration</div>
        </div>

        {status ? (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 0 }}>
            {[
              { label: 'Circuit breaker', value: status.chaos.circuit_breaker, color: cbColor },
              { label: 'Flaky rate', value: `${(status.chaos.flaky_rate * 100).toFixed(0)}%`, color: status.chaos.flaky_rate > 0.5 ? COLOR_RED : status.chaos.flaky_rate > 0 ? '#f59e0b' : COLOR_GREEN },
              { label: 'Latency multiplier', value: `${status.chaos.latency_multiplier.toFixed(1)}x`, color: status.chaos.latency_multiplier > 2 ? COLOR_RED : status.chaos.latency_multiplier > 1 ? '#f59e0b' : COLOR_GREEN },
              { label: 'Slow range', value: `${status.chaos.slow_min_ms}ms - ${status.chaos.slow_max_ms}ms`, color: '#6b7185' },
              { label: 'Redis', value: status.chaos.redis_down ? 'forced DOWN' : 'normal', color: status.chaos.redis_down ? COLOR_RED : COLOR_GREEN },
              { label: 'Kafka', value: status.chaos.kafka_down ? 'forced DOWN' : 'normal', color: status.chaos.kafka_down ? COLOR_RED : COLOR_GREEN },
            ].map((item) => (
              <div key={item.label} style={{ padding: '18px 24px', borderBottom: '1px solid #f4f5f9', borderRight: '1px solid #f4f5f9' }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: '#9499ad', textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: 8 }}>
                  {item.label}
                </div>
                <div style={{ fontSize: 16, fontWeight: 800, color: item.color, fontFamily: "'JetBrains Mono', monospace" }}>
                  {item.value}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div style={{ padding: 24, textAlign: 'center', color: '#9499ad', fontSize: 13 }}>Loading…</div>
        )}
      </section>

    </div>
  )
}

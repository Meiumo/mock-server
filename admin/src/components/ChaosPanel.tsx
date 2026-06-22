import { useEffect, useRef, useState } from 'react'
import { type ChaosState, api } from '../api'
import { ACCENT, ACCENT_DEEP, CB_COLOR } from '../theme'
import { Icon } from './Icon'

function sliderBg(pct: number) {
  return `linear-gradient(90deg, ${ACCENT} 0%, ${ACCENT} ${pct}%, #e9eaf2 ${pct}%, #e9eaf2 100%)`
}

interface RangeProps extends React.InputHTMLAttributes<HTMLInputElement> {
  fillPct: number
}

function RangeInput({ fillPct, ...rest }: RangeProps) {
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (ref.current) {
      ref.current.style.setProperty('--acc', ACCENT)
      ref.current.style.background = sliderBg(fillPct)
    }
  }, [fillPct])
  return <input ref={ref} type="range" className="crange" {...rest} />
}

interface ToggleProps {
  label: string
  checked: boolean
  onChange: (v: boolean) => void
}

function Toggle({ label, checked, onChange }: ToggleProps) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
        <span style={{
          width: 8, height: 8, borderRadius: '50%',
          background: checked ? '#f43f5e' : '#10b981',
        }} />
        <span style={{ fontSize: 13.5, fontWeight: 700 }}>{label}</span>
      </div>
      <button
        onClick={() => onChange(!checked)}
        style={{
          position: 'relative',
          display: 'inline-flex',
          alignItems: 'center',
          width: 74,
          height: 24,
          borderRadius: 999,
          cursor: 'pointer',
          background: checked ? '#f43f5e' : '#d6dae6',
          transition: 'background .18s ease',
          border: 'none',
          padding: 0,
          flexShrink: 0,
        }}
      >
        <span style={{
          position: 'absolute',
          top: 3,
          left: checked ? 'calc(100% - 21px)' : 3,
          width: 18, height: 18,
          borderRadius: '50%',
          background: '#fff',
          boxShadow: '0 1px 3px rgba(20,23,34,.3)',
          transition: 'left .18s ease',
        }} />
        <span style={{
          position: 'absolute',
          [checked ? 'left' : 'right']: 9,
          fontSize: 10,
          fontWeight: 800,
          letterSpacing: '0.4px',
          color: '#fff',
        }}>
          {checked ? 'DOWN' : 'UP'}
        </span>
      </button>
    </div>
  )
}

const CB_OPTIONS = [
  { id: 'closed' as const, label: 'closed', color: '#10b981' },
  { id: 'half-open' as const, label: 'half-open', color: '#f59e0b' },
  { id: 'open' as const, label: 'open', color: '#f43f5e' },
]

export function ChaosPanel() {
  const [state, setState] = useState<ChaosState | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // local slider values while dragging (avoids latency feedback loop)
  const [localFlaky, setLocalFlaky] = useState(100)
  const [localLatency, setLocalLatency] = useState(1)
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const load = async () => {
    try {
      const s = await api.getChaos()
      setState(s)
      setLocalFlaky(Math.round(s.flaky_rate * 100))
      setLocalLatency(s.latency_multiplier)
    } catch (e) {
      setError(String(e))
    }
  }

  useEffect(() => { load() }, [])

  const apply = async (patch: Partial<ChaosState>) => {
    setBusy(true)
    setError(null)
    try {
      const next = await api.setChaos(patch)
      setState(next)
    } catch (e) {
      setError(String(e))
    } finally {
      setBusy(false)
    }
  }

  const debounceApply = (patch: Partial<ChaosState>) => {
    if (saveTimer.current) clearTimeout(saveTimer.current)
    saveTimer.current = setTimeout(() => apply(patch), 400)
  }

  const reset = async () => {
    setBusy(true)
    try {
      const next = await api.resetChaos()
      setState(next)
      setLocalFlaky(Math.round(next.flaky_rate * 100))
      setLocalLatency(next.latency_multiplier)
    } catch (e) {
      setError(String(e))
    } finally {
      setBusy(false)
    }
  }

  if (!state) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: 200, color: '#9499ad', fontWeight: 700 }}>
        Loading…
      </div>
    )
  }

  const cbColor = CB_COLOR[state.circuit_breaker]

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {error && (
        <div style={{ background: '#fff0f0', border: '1px solid #f43f5e33', borderRadius: 12, padding: '12px 16px', fontSize: 13, color: '#f43f5e', fontWeight: 600 }}>
          {error}
        </div>
      )}

      <section style={{
        background: '#fff', border: '1px solid #ecedf4', borderRadius: 18,
        boxShadow: '0 1px 2px #1417220a', padding: '26px 28px',
      }}>
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 24 }}>
          <Icon name="bolt" size={18} style={{ color: ACCENT }} />
          <h2 style={{ margin: 0, fontSize: 16, fontWeight: 800, letterSpacing: '-0.3px' }}>Fault injection</h2>
          <span style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 11.5, color: '#9499ad', fontWeight: 600 }}>
            applies to all mocked routes
          </span>
          <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 7 }}>
            {/* CB badge */}
            <div style={{
              fontFamily: "'JetBrains Mono',monospace", fontSize: 12, fontWeight: 700,
              color: cbColor, background: cbColor + '18', border: `1px solid ${cbColor}3a`,
              padding: '7px 12px', borderRadius: 9,
            }}>
              CB: {state.circuit_breaker}
            </div>
            {/* Reset */}
            <button
              onClick={reset}
              disabled={busy}
              style={{
                display: 'flex', alignItems: 'center', gap: 7,
                background: '#fff', border: '1px solid #ecedf4', color: '#6b7185',
                fontWeight: 700, fontSize: 13, padding: '9px 14px', borderRadius: 11,
                cursor: busy ? 'not-allowed' : 'pointer', fontFamily: 'inherit',
              }}
            >
              <Icon name="reset" size={14} />
              Reset all
            </button>
          </div>
        </div>

        {/* Sliders row */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 30 }}>
          {/* Flaky rate */}
          <div>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 16 }}>
              <span style={{ fontSize: 13.5, fontWeight: 700 }}>Flaky rate</span>
              <span style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 11.5, color: '#9499ad' }}>/api/v1/flaky</span>
              <span style={{ marginLeft: 'auto', fontSize: 15, fontWeight: 800, color: ACCENT_DEEP, fontVariantNumeric: 'tabular-nums' }}>
                {localFlaky}%
              </span>
            </div>
            <RangeInput
              min={0} max={100} step={1}
              value={localFlaky}
              fillPct={localFlaky}
              onChange={(e) => {
                const v = Number(e.target.value)
                setLocalFlaky(v)
                debounceApply({ flaky_rate: v / 100 })
              }}
            />
            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 9, fontSize: 11, color: '#b3b7c8', fontWeight: 600, fontFamily: "'JetBrains Mono',monospace" }}>
              <span>0</span><span>50%</span><span>100%</span>
            </div>
          </div>

          {/* Latency multiplier */}
          <div>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 16 }}>
              <span style={{ fontSize: 13.5, fontWeight: 700 }}>Latency multiplier</span>
              <span style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 11.5, color: '#9499ad' }}>all delays</span>
              <span style={{ marginLeft: 'auto', fontSize: 15, fontWeight: 800, color: ACCENT_DEEP, fontVariantNumeric: 'tabular-nums' }}>
                {localLatency.toFixed(1)}×
              </span>
            </div>
            <RangeInput
              min={0} max={5} step={0.1}
              value={localLatency}
              fillPct={(localLatency / 5) * 100}
              onChange={(e) => {
                const v = Number(e.target.value)
                setLocalLatency(v)
                debounceApply({ latency_multiplier: v })
              }}
            />
            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 9, fontSize: 11, color: '#b3b7c8', fontWeight: 600, fontFamily: "'JetBrains Mono',monospace" }}>
              <span>0×</span><span>1×</span><span>2×</span><span>5×</span>
            </div>
          </div>

          {/* Slow range */}
          <div>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 16 }}>
              <span style={{ fontSize: 13.5, fontWeight: 700 }}>Slow range</span>
              <span style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 11.5, color: '#9499ad' }}>/api/v1/slow · ms</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              {(['slow_min_ms', 'slow_max_ms'] as const).map((field, i) => (
                <div key={field} style={{ display: 'flex', flex: 1 }}>
                  {i === 1 && <span style={{ color: '#c2c5d4', fontWeight: 700, alignSelf: 'center', margin: '0 4px' }}>&ndash;</span>}
                  <div style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 8, background: '#f6f7fb', border: '1px solid #e6e8f1', borderRadius: 11, padding: '9px 12px' }}>
                    <span style={{ fontSize: 11, fontWeight: 800, color: '#9499ad', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                      {i === 0 ? 'min' : 'max'}
                    </span>
                    <input
                      type="number"
                      defaultValue={i === 0 ? state.slow_min_ms : state.slow_max_ms}
                      key={`${field}-${i === 0 ? state.slow_min_ms : state.slow_max_ms}`}
                      style={{
                        fontFamily: "'JetBrains Mono',monospace", fontSize: 14, fontWeight: 600,
                        color: '#14172a', border: 'none', outline: 'none', background: 'transparent',
                        width: '100%', appearance: 'textfield',
                      }}
                      onBlur={(e) => apply({ [field]: Number(e.target.value) } as Partial<ChaosState>)}
                    />
                  </div>
                </div>
              ))}
            </div>
            <div style={{ marginTop: 9, fontSize: 11, color: '#b3b7c8', fontWeight: 600 }}>injected delay window</div>
          </div>
        </div>

        <div style={{ height: 1, background: '#f0f1f6', margin: '26px 0' }} />

        {/* Toggles + CB segmented */}
        <div style={{ display: 'grid', gridTemplateColumns: 'auto auto 1fr', gap: 26, alignItems: 'start' }}>
          <Toggle
            label="Redis down"
            checked={state.redis_down}
            onChange={(v) => apply({ redis_down: v })}
          />
          <Toggle
            label="Kafka down"
            checked={state.kafka_down}
            onChange={(v) => apply({ kafka_down: v })}
          />

          {/* Circuit breaker */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
              <span style={{ fontSize: 13.5, fontWeight: 700 }}>Circuit breaker</span>
              <span style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 11.5, color: '#9499ad' }}>/api/v1/orders</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', background: '#f6f7fb', border: '1px solid #e6e8f1', borderRadius: 11, padding: 3, gap: 2 }}>
                {CB_OPTIONS.map((o) => {
                  const on = state.circuit_breaker === o.id
                  return (
                    <button
                      key={o.id}
                      onClick={() => apply({ circuit_breaker: o.id })}
                      style={{
                        fontSize: 12, fontWeight: 700, padding: '6px 13px', borderRadius: 8,
                        cursor: 'pointer', fontFamily: "'JetBrains Mono',monospace",
                        color: on ? '#fff' : '#8a90a3',
                        background: on ? o.color : 'transparent',
                        border: 'none',
                      }}
                    >
                      {o.label}
                    </button>
                  )
                })}
              </div>
              <span style={{ fontSize: 12, color: '#9499ad', fontWeight: 600 }}>auto half-open after 30s</span>
            </div>
          </div>
        </div>
      </section>
    </div>
  )
}

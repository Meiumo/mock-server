import { useEffect, useState } from 'react'
import { ChaosPanel } from './components/ChaosPanel'
import { DataPanel } from './components/DataPanel'
import { MetricsPanel } from './components/MetricsPanel'
import { StatusPanel } from './components/StatusPanel'
import { Sidebar, type TabId } from './components/Sidebar'
import { api } from './api'
import { CB_COLOR } from './theme'
import './styles/global.css'

const TAB_META: Record<TabId, { title: string; sub: string }> = {
  chaos: { title: 'Chaos', sub: 'Inject faults, latency & service outages' },
  metrics: { title: 'Metrics', sub: 'Live activity across all mocked routes' },
  data: { title: 'Data', sub: 'Seeded in-memory collections' },
  status: { title: 'Status', sub: 'Live health of all system components' },
}

export default function App() {
  const [tab, setTab] = useState<TabId>('chaos')
  const [running, setRunning] = useState(false)
  const [cbState, setCbState] = useState<string>('closed')

  // Poll health + chaos state for topbar info
  useEffect(() => {
    const poll = async () => {
      try {
        await api.getHealth()
        setRunning(true)
        const chaos = await api.getChaos()
        setCbState(chaos.circuit_breaker)
      } catch {
        setRunning(false)
      }
    }
    poll()
    const id = setInterval(poll, 15000)
    return () => clearInterval(id)
  }, [])

  const meta = TAB_META[tab]
  const cbColor = CB_COLOR[cbState] ?? '#f59e0b'

  return (
    <div style={{ display: 'flex', minHeight: '100vh', background: '#f6f7fb', color: '#14172a' }}>
      <Sidebar tab={tab} onTab={setTab} running={running} />

      <main style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
        {/* Topbar */}
        <header style={{
          display: 'flex', alignItems: 'center', gap: 18, padding: '20px 32px',
          borderBottom: '1px solid #ecedf4', background: '#ffffffcc',
          backdropFilter: 'blur(8px)', position: 'sticky', top: 0, zIndex: 5,
        }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <h1 style={{ margin: 0, fontSize: 21, fontWeight: 800, letterSpacing: '-0.5px' }}>{meta.title}</h1>
            <div style={{ fontSize: 12.5, color: '#9499ad', fontWeight: 600, marginTop: 2 }}>{meta.sub}</div>
          </div>

          {tab === 'metrics' && (
            <div style={{
              display: 'flex', alignItems: 'center', gap: 9,
              background: '#10b9811a', border: '1px solid #10b98133',
              color: '#059669', fontWeight: 800, fontSize: 12.5,
              padding: '9px 15px', borderRadius: 999, letterSpacing: '0.2px',
            }}>
              <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#10b981', animation: 'liveBlink 1.4s infinite' }} />
              LIVE
            </div>
          )}

          {tab === 'chaos' && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 11 }}>
              <div style={{
                fontFamily: "'JetBrains Mono',monospace", fontSize: 12, fontWeight: 700,
                color: cbColor, background: cbColor + '18', border: `1px solid ${cbColor}3a`,
                padding: '7px 12px', borderRadius: 9,
              }}>
                CB: {cbState}
              </div>
            </div>
          )}
        </header>

        {/* Content */}
        <div style={{ flex: 1, padding: '26px 32px 40px', display: 'flex', flexDirection: 'column', gap: 18 }}>
          {tab === 'chaos' && <ChaosPanel />}
          {tab === 'metrics' && <MetricsPanel />}
          {tab === 'data' && <DataPanel />}
          {tab === 'status' && <StatusPanel />}
        </div>
      </main>
    </div>
  )
}

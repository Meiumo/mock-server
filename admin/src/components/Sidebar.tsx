import { ACCENT, ACCENT_DEEP, ACCENT_SOFT } from '../theme'
import { Icon } from './Icon'

export type TabId = 'chaos' | 'metrics' | 'data' | 'status'

const NAV: { id: TabId; label: string; icon: Parameters<typeof Icon>[0]['name'] }[] = [
  { id: 'chaos', label: 'Chaos', icon: 'flame' },
  { id: 'metrics', label: 'Metrics', icon: 'metrics' },
  { id: 'data', label: 'Data', icon: 'data' },
  { id: 'status', label: 'Status', icon: 'pulse' },
]

interface SidebarProps {
  tab: TabId
  onTab: (t: TabId) => void
  running: boolean
}

export function Sidebar({ tab, onTab, running }: SidebarProps) {
  return (
    <aside style={{
      width: 248,
      flexShrink: 0,
      background: '#fff',
      borderRight: '1px solid #ecedf4',
      display: 'flex',
      flexDirection: 'column',
      padding: '22px 16px',
      position: 'sticky',
      top: 0,
      height: '100vh',
    }}>
      {/* Logo */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 11, padding: '6px 8px 22px' }}>
        <div style={{
          width: 34,
          height: 34,
          borderRadius: 10,
          background: `linear-gradient(135deg, ${ACCENT}, ${ACCENT_DEEP})`,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          boxShadow: `0 6px 16px -4px ${ACCENT}66`,
        }}>
          <Icon name="package" size={18} />
        </div>
        <div style={{ lineHeight: 1.1 }}>
          <div style={{ fontSize: 15, fontWeight: 800, letterSpacing: '-0.3px' }}>Mockbird</div>
          <div style={{ fontSize: 11, color: '#9499ad', fontWeight: 600 }}>mock-server</div>
        </div>
      </div>

      {/* Nav */}
      <nav style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
        {NAV.map((n) => {
          const active = tab === n.id
          return (
            <button
              key={n.id}
              onClick={() => onTab(n.id)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 11,
                padding: '10px 12px',
                borderRadius: 11,
                fontSize: 13.5,
                fontWeight: 700,
                cursor: 'pointer',
                color: active ? ACCENT_DEEP : '#6b7185',
                background: active ? ACCENT_SOFT : 'transparent',
                border: 'none',
                width: '100%',
                textAlign: 'left',
                fontFamily: 'inherit',
              }}
            >
              <Icon name={n.icon} size={19} style={{ color: active ? ACCENT_DEEP : '#6b7185' }} />
              {n.label}
            </button>
          )
        })}
      </nav>

      {/* Server status */}
      <div style={{
        marginTop: 'auto',
        padding: 14,
        borderRadius: 14,
        background: '#f6f7fb',
        border: '1px solid #ecedf4',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, fontWeight: 700 }}>
          <span style={{
            width: 8,
            height: 8,
            borderRadius: '50%',
            background: running ? '#10b981' : '#f43f5e',
            boxShadow: running ? '0 0 0 3px #10b98122' : '0 0 0 3px #f43f5e22',
            animation: 'dashPulse 2s infinite',
            flexShrink: 0,
          }} />
          {running ? 'Server running' : 'Server offline'}
        </div>
        <div style={{ fontSize: 11.5, color: '#9499ad', marginTop: 6, fontFamily: "'JetBrains Mono', monospace" }}>
          localhost:8080 · mock-server
        </div>
      </div>
    </aside>
  )
}

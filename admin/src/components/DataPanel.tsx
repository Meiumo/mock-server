import { useEffect, useState } from 'react'
import { type Order, type User, api } from '../api'
import { ACCENT, COLOR_AMBER, COLOR_BLUE, COLOR_GREEN, COLOR_RED } from '../theme'

const STATUS_TINT: Record<string, string> = {
  pending: COLOR_AMBER,
  processing: COLOR_BLUE,
  shipped: ACCENT,
  delivered: COLOR_GREEN,
  cancelled: COLOR_RED,
}

interface CollectionBarProps {
  name: string
  glyph: string
  tint: string
  records: number
  seeded: string
  cache?: string
  onReload: () => void
}

function CollectionBar({ name, glyph, tint, records, seeded, cache, onReload }: CollectionBarProps) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 110px 160px 100px', alignItems: 'center', padding: '14px 24px', borderBottom: '1px solid #f4f5f9' }}>
      <span style={{ display: 'flex', alignItems: 'center', gap: 11 }}>
        <span style={{
          width: 30, height: 30, borderRadius: 9,
          background: tint + '18', color: tint,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          fontFamily: "'JetBrains Mono',monospace", fontWeight: 800, fontSize: 13,
          flexShrink: 0,
        }}>
          {glyph}
        </span>
        <span style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 13.5, fontWeight: 600, color: '#2d3142' }}>{name}</span>
        {cache && (
          <span style={{
            fontSize: 11, fontWeight: 700, padding: '2px 7px', borderRadius: 6,
            background: cache === 'HIT' ? '#10b98118' : '#f6f7fb',
            color: cache === 'HIT' ? COLOR_GREEN : '#9499ad',
          }}>
            {cache === 'HIT' ? 'cached' : 'miss'}
          </span>
        )}
      </span>
      <span style={{ fontSize: 13.5, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
        {records.toLocaleString()}
      </span>
      <span style={{ fontSize: 12.5, color: '#9499ad', fontWeight: 600 }}>{seeded}</span>
      <span style={{ textAlign: 'right' }}>
        <button
          onClick={onReload}
          style={{
            fontSize: 12.5, fontWeight: 700, color: tint, cursor: 'pointer',
            background: 'transparent', border: 'none', fontFamily: 'inherit', padding: 0,
          }}
        >
          Reload
        </button>
      </span>
    </div>
  )
}

// ---- simple table ----

function Row({ cells }: { cells: React.ReactNode[] }) {
  return (
    <tr>
      {cells.map((c, i) => (
        <td key={i} style={{ padding: '10px 14px', fontSize: 13, borderBottom: '1px solid #f4f5f9', color: '#2d3142' }}>{c}</td>
      ))}
    </tr>
  )
}

function Head({ cols }: { cols: string[] }) {
  return (
    <thead>
      <tr>
        {cols.map((c) => (
          <th key={c} style={{ padding: '10px 14px', fontSize: 11, fontWeight: 700, color: '#b3b7c8', textTransform: 'uppercase', letterSpacing: '0.6px', textAlign: 'left', borderBottom: '1px solid #f0f1f6' }}>
            {c}
          </th>
        ))}
      </tr>
    </thead>
  )
}

function Code({ children }: { children: React.ReactNode }) {
  return (
    <span style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 12, background: '#f6f7fb', borderRadius: 6, padding: '2px 6px' }}>
      {children}
    </span>
  )
}

function StatusBadge({ status }: { status: string }) {
  const tint = STATUS_TINT[status] ?? '#9499ad'
  return (
    <span style={{ fontSize: 12, fontWeight: 700, color: tint, background: tint + '18', padding: '3px 9px', borderRadius: 7 }}>
      {status}
    </span>
  )
}

export function DataPanel() {
  const [users, setUsers] = useState<User[]>([])
  const [orders, setOrders] = useState<Order[]>([])
  const [ordersCache, setOrdersCache] = useState<string>('MISS')
  const [usersAt, setUsersAt] = useState<string>('never')
  const [ordersAt, setOrdersAt] = useState<string>('never')

  const loadUsers = async () => {
    try {
      const u = await api.getUsers()
      setUsers(u)
      setUsersAt('just now')
    } catch {}
  }

  const loadOrders = async () => {
    try {
      const { orders: o, cache } = await api.getOrders()
      setOrders(o)
      setOrdersCache(cache)
      setOrdersAt('just now')
    } catch {}
  }

  useEffect(() => {
    loadUsers()
    loadOrders()
    const id = setInterval(() => { loadUsers(); loadOrders() }, 5000)
    return () => clearInterval(id)
  }, [])

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {/* Collections summary */}
      <section style={{ background: '#fff', border: '1px solid #ecedf4', borderRadius: 18, boxShadow: '0 1px 2px #1417220a', overflow: 'hidden' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '18px 24px', borderBottom: '1px solid #f0f1f6' }}>
          <h2 style={{ margin: 0, fontSize: 16, fontWeight: 800, letterSpacing: '-0.3px', flex: 1 }}>Seed collections</h2>
          <span style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 12, color: '#9499ad', fontWeight: 600 }}>in-memory store</span>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 110px 160px 100px', padding: '11px 24px', fontSize: 11, fontWeight: 700, color: '#b3b7c8', textTransform: 'uppercase', letterSpacing: '0.6px', borderBottom: '1px solid #f0f1f6' }}>
          <span>Collection</span><span>Records</span><span>Last loaded</span><span style={{ textAlign: 'right' }}>Action</span>
        </div>
        <CollectionBar name="users" glyph="U" tint={ACCENT} records={users.length} seeded={usersAt} onReload={loadUsers} />
        <CollectionBar name="orders" glyph="O" tint={COLOR_BLUE} records={orders.length} seeded={ordersAt} cache={ordersCache} onReload={loadOrders} />
      </section>

      {/* Users table */}
      <section style={{ background: '#fff', border: '1px solid #ecedf4', borderRadius: 18, boxShadow: '0 1px 2px #1417220a', overflow: 'hidden' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '18px 24px', borderBottom: '1px solid #f0f1f6' }}>
          <h2 style={{ margin: 0, fontSize: 16, fontWeight: 800, letterSpacing: '-0.3px', flex: 1 }}>
            Users
            <span style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 12, color: '#9499ad', fontWeight: 600, marginLeft: 10 }}>({users.length})</span>
          </h2>
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <Head cols={['ID', 'Name', 'Email', 'Created']} />
            <tbody>
              {users.slice(0, 15).map((u) => (
                <Row key={u.id} cells={[
                  <Code>{u.id}</Code>,
                  <span style={{ fontWeight: 600 }}>{u.name}</span>,
                  <span style={{ color: '#6b7185' }}>{u.email}</span>,
                  <span style={{ color: '#9499ad', fontFamily: "'JetBrains Mono',monospace", fontSize: 12 }}>
                    {new Date(u.created_at).toLocaleString()}
                  </span>,
                ]} />
              ))}
              {users.length === 0 && (
                <tr><td colSpan={4} style={{ padding: 24, textAlign: 'center', color: '#9499ad', fontSize: 13 }}>No users</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Orders table */}
      <section style={{ background: '#fff', border: '1px solid #ecedf4', borderRadius: 18, boxShadow: '0 1px 2px #1417220a', overflow: 'hidden' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '18px 24px', borderBottom: '1px solid #f0f1f6' }}>
          <h2 style={{ margin: 0, fontSize: 16, fontWeight: 800, letterSpacing: '-0.3px', flex: 1 }}>
            Orders
            <span style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 12, color: '#9499ad', fontWeight: 600, marginLeft: 10 }}>({orders.length})</span>
          </h2>
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <Head cols={['ID', 'User', 'Item', 'Amount', 'Status', 'Created']} />
            <tbody>
              {orders.slice(0, 15).map((o) => (
                <Row key={o.id} cells={[
                  <Code>{o.id}</Code>,
                  <Code>{o.user_id}</Code>,
                  <span style={{ fontWeight: 600 }}>{o.item}</span>,
                  <span style={{ fontFamily: "'JetBrains Mono',monospace", fontWeight: 700 }}>${o.amount.toFixed(2)}</span>,
                  <StatusBadge status={o.status} />,
                  <span style={{ color: '#9499ad', fontFamily: "'JetBrains Mono',monospace", fontSize: 12 }}>
                    {new Date(o.created_at).toLocaleString()}
                  </span>,
                ]} />
              ))}
              {orders.length === 0 && (
                <tr><td colSpan={6} style={{ padding: 24, textAlign: 'center', color: '#9499ad', fontSize: 13 }}>No orders</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}

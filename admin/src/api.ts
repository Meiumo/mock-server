// In dev, Vite proxy forwards /api, /admin, /metrics, /health, /ready to :8080.
// In production build pointed at a different host, set VITE_API_URL.
const BASE = import.meta.env.VITE_API_URL ?? ''

export interface ChaosState {
  flaky_rate: number
  slow_min_ms: number
  slow_max_ms: number
  latency_multiplier: number
  redis_down: boolean
  kafka_down: boolean
  circuit_breaker: 'open' | 'half-open' | 'closed'
}

export interface MetricsSnapshot {
  raw: string
  requests: { label: string; count: number }[]
  latencies: { label: string; avg_ms: number; count: number }[]
}

export interface ComponentStatus {
  ok: boolean
  message: string
}

export interface SystemStatus {
  server: ComponentStatus
  redis: ComponentStatus
  kafka: ComponentStatus
  chaos: ChaosState
}

export interface MetricsSummary {
  total: number
  success: number
  errors: number
  avg_latency_ms: number
  routes: number
}

export interface User {
  id: string
  name: string
  email: string
  created_at: string
}

export interface Order {
  id: string
  user_id: string
  item: string
  amount: number
  status: string
  created_at: string
}

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(BASE + path, {
    headers: { 'Content-Type': 'application/json' },
    ...init,
  })
  if (!res.ok) {
    const text = await res.text()
    throw new Error(`${res.status} ${path}: ${text}`)
  }
  return res.json() as Promise<T>
}

export const api = {
  getStatus: () => req<SystemStatus>('/admin/status'),
  getChaos: () => req<ChaosState>('/admin/chaos'),
  setChaos: (patch: Partial<ChaosState> & { cb_open_seconds?: number }) =>
    req<ChaosState>('/admin/chaos', { method: 'POST', body: JSON.stringify(patch) }),
  resetChaos: () => req<ChaosState>('/admin/chaos/reset', { method: 'POST' }),

  getHealth: () => req<{ status: string }>('/health'),
  getReady: () =>
    fetch(BASE + '/ready').then(async (r) => {
      const body = await r.json()
      return { ok: r.ok, ...body }
    }),

  getMetricsRaw: async (): Promise<MetricsSnapshot> => {
    const res = await fetch(BASE + '/metrics')
    const raw = await res.text()

    const requests: MetricsSnapshot['requests'] = []
    const latencies: MetricsSnapshot['latencies'] = []

    for (const line of raw.split('\n')) {
      const rTotal = line.match(/^mock_requests_total\{labels="(.+)"\}\s+(\d+)/)
      if (rTotal) requests.push({ label: rTotal[1], count: Number(rTotal[2]) })

      const rAvg = line.match(/^mock_request_duration_ms_avg\{labels="(.+)"\}\s+([\d.]+)/)
      const rCnt = line.match(/^mock_request_duration_ms_count\{labels="(.+)"\}\s+(\d+)/)
      if (rAvg) {
        const existing = latencies.find((l) => l.label === rAvg[1])
        if (existing) existing.avg_ms = Number(rAvg[2])
        else latencies.push({ label: rAvg[1], avg_ms: Number(rAvg[2]), count: 0 })
      }
      if (rCnt) {
        const existing = latencies.find((l) => l.label === rCnt[1])
        if (existing) existing.count = Number(rCnt[2])
        else latencies.push({ label: rCnt[1], avg_ms: 0, count: Number(rCnt[2]) })
      }
    }

    return { raw, requests, latencies }
  },

  /** Derived summary from /metrics text. Used by KPI cards. */
  getMetricsSummary: async (): Promise<MetricsSummary> => {
    const snap = await api.getMetricsRaw()
    const total = snap.requests.reduce((s, r) => s + r.count, 0)
    const success = snap.requests
      .filter((r) => r.label.match(/\s[23]\d\d$/))
      .reduce((s, r) => s + r.count, 0)
    const errors = total - success
    const routes = new Set(snap.latencies.map((l) => l.label.split(' ').slice(0, 2).join(' '))).size
    const avgAll = snap.latencies.length > 0
      ? snap.latencies.reduce((s, l) => s + l.avg_ms, 0) / snap.latencies.length
      : 0
    return { total, success, errors, avg_latency_ms: avgAll, routes }
  },

  getUsers: () => req<User[]>('/api/v1/users'),
  getOrders: () =>
    fetch(BASE + '/api/v1/orders').then(async (r) => {
      const body: Order[] = await r.json()
      const cache = r.headers.get('X-Cache') ?? 'MISS'
      return { orders: body, cache }
    }),
}

export const ACCENT = '#6366f1'
export const ACCENT_DEEP = '#4f46e5'
export const ACCENT_SOFT = '#eef0ff'

export const COLOR_GREEN = '#10b981'
export const COLOR_BLUE = '#0ea5e9'
export const COLOR_AMBER = '#f59e0b'
export const COLOR_RED = '#f43f5e'

export const METHOD_COLORS: Record<string, string> = {
  GET: COLOR_GREEN,
  POST: ACCENT,
  PUT: COLOR_BLUE,
  DELETE: COLOR_RED,
  PATCH: COLOR_AMBER,
}

export const STATUS_COLOR = (code: number) => {
  if (code < 300) return COLOR_GREEN
  if (code < 400) return COLOR_BLUE
  if (code < 500) return COLOR_AMBER
  return COLOR_RED
}

export const CB_COLOR: Record<string, string> = {
  closed: COLOR_GREEN,
  'half-open': COLOR_AMBER,
  open: COLOR_RED,
}

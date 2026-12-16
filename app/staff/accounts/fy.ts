/** Financial-year arithmetic. A year is named by the calendar year it starts in. */

export const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]

const SHORT = MONTH_NAMES.map((m) => m.slice(0, 3))

export const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

export const todayIso = () => iso(new Date())

/** The start year of the financial year that `day` falls in. */
export function fyOf(startMonth: number, day = new Date()) {
  return day.getMonth() + 1 >= startMonth ? day.getFullYear() : day.getFullYear() - 1
}

export type Fy = {
  year: number
  /** first day, inclusive */
  from: string
  /** last day, inclusive */
  to: string
  /** the first day of each of the twelve months, in order */
  months: string[]
  label: string
}

export function fyRange(year: number, startMonth: number): Fy {
  const months = Array.from({ length: 12 }, (_, i) => iso(new Date(year, startMonth - 1 + i, 1)))
  const last = new Date(year + 1, startMonth - 1, 0)
  return {
    year,
    from: months[0],
    to: iso(last),
    months,
    label:
      startMonth === 1
        ? String(year)
        : `${SHORT[startMonth - 1]} ${year} – ${SHORT[last.getMonth()]} ${last.getFullYear()}`,
  }
}

/** "Apr 26" for the first day of a month. */
export const monthShort = (first: string) => {
  const [y, m] = first.split('-').map(Number)
  return `${SHORT[m - 1]} ${String(y).slice(2)}`
}

export const shortDate = (s: string) =>
  new Date(s + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

/** £1,234.50, or £1,234 when there are no pence. Negative amounts in brackets, as accounts show them. */
export function money(pence: number, brackets = false) {
  const abs = Math.abs(pence)
  const s = `£${(abs / 100).toLocaleString('en-GB', {
    minimumFractionDigits: abs % 100 ? 2 : 0,
    maximumFractionDigits: 2,
  })}`
  if (pence >= 0) return s
  return brackets ? `(${s})` : `−${s}`
}

/** "12.50", "£1,200", "7" -> pence, or null if it is not a sensible amount. */
export function parsePounds(input: string): number | null {
  const s = input.replace(/[£,\s]/g, '')
  const m = /^(\d{1,7})(?:\.(\d{1,2}))?$/.exec(s)
  if (!m) return null
  const pence = Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'))
  return pence > 0 ? pence : null
}

export const penceToInput = (p: number) => (p / 100).toFixed(2).replace(/\.00$/, '')

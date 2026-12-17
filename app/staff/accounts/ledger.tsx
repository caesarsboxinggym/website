'use client'

import { useMemo, useState } from 'react'
import { downloadCsv } from '@/lib/csv'
import type { Category, Entry, Kind } from './actions'
import { type Fy, money, monthShort, shortDate, todayIso } from './fy'
import { openReceipt } from './receipts'
import { CategoriesSheet, EntrySheet, type Editing } from './sheets'

/** Gym takings from the payments table, keyed by the first day of the month. */
export type Takings = Record<string, { total: number; cash: number; card: number }>

type Line = { key: string; name: string; note?: string; months: number[]; total: number; archived?: boolean }

const TAKINGS_NAME = 'Gym takings (sessions & passes)'

const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0)
const addUp = (lines: Line[]) => lines[0]?.months.map((_, i) => sum(lines.map((l) => l.months[i]))) ?? []

export function Ledger({
  startMonth,
  currentYear,
  fy,
  categories,
  entries,
  takings,
  onYear,
}: {
  startMonth: number
  currentYear: number
  fy: Fy
  categories: Category[]
  entries: Entry[]
  takings: Takings
  onYear: (year: number | null) => void
}) {
  const [byMonth, setByMonth] = useState(false)
  const [filter, setFilter] = useState<'all' | Kind | string>('all')
  const [editing, setEditing] = useState<Editing | null>(null)
  const [managing, setManaging] = useState(false)
  const [toast, setToast] = useState<string | null>(null)

  function flash(msg: string) {
    setToast(msg)
    setTimeout(() => setToast(null), 5000)
  }

  const catById = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories])

  // ---------- the income statement ----------

  const statement = useMemo(() => {
    const monthIndex = new Map(fy.months.map((m, i) => [m.slice(0, 7), i]))
    const perCat = new Map<string, number[]>()
    for (const e of entries) {
      const i = monthIndex.get(e.entry_date.slice(0, 7))
      if (i === undefined) continue
      const row = perCat.get(e.category_id) ?? Array(12).fill(0)
      row[i] += e.amount_pence
      perCat.set(e.category_id, row)
    }

    const lines = (kind: Kind): Line[] =>
      categories
        .filter((c) => c.kind === kind && (!c.archived || perCat.has(c.id)))
        .map((c) => {
          const months = perCat.get(c.id) ?? Array(12).fill(0)
          return { key: c.id, name: c.name, months, total: sum(months), archived: c.archived }
        })

    const takingMonths = fy.months.map((m) => takings[m]?.total ?? 0)
    const income: Line[] = [
      {
        key: 'takings',
        name: TAKINGS_NAME,
        note: 'From payments recorded on the Balances tab',
        months: takingMonths,
        total: sum(takingMonths),
      },
      ...lines('income'),
    ]
    const expenses = lines('expense')

    const incomeMonths = addUp(income)
    const expenseMonths = expenses.length ? addUp(expenses) : Array(12).fill(0)
    const profitMonths = incomeMonths.map((v, i) => v - expenseMonths[i])

    const totalIncome = sum(incomeMonths)
    const totalExpenses = sum(expenseMonths)
    const profit = totalIncome - totalExpenses

    return {
      income,
      expenses,
      incomeMonths,
      expenseMonths,
      profitMonths,
      totalIncome,
      totalExpenses,
      profit,
      margin: totalIncome ? profit / totalIncome : null,
    }
  }, [categories, entries, takings, fy.months])

  const s = statement
  const pct = (v: number | null) => (v === null ? '—' : `${(v * 100).toFixed(1)}%`)

  function exportStatement() {
    const header = ['', ...(byMonth ? fy.months.map(monthShort) : []), 'Total (£)']
    const pounds = (p: number) => (p / 100).toFixed(2)
    const line = (name: string, months: number[], total: number) => [
      name,
      ...(byMonth ? months.map(pounds) : []),
      pounds(total),
    ]
    const gap = [''] as string[]
    downloadCsv(`caesars-income-statement-${fy.from}-to-${fy.to}.csv`, header, [
      ['Income'],
      ...s.income.map((l) => line(l.name, l.months, l.total)),
      line('Total income', s.incomeMonths, s.totalIncome),
      gap,
      ['Expenses'],
      ...s.expenses.map((l) => line(l.name, l.months, l.total)),
      line('Total expenses', s.expenseMonths, s.totalExpenses),
      gap,
      line('Profit / (loss)', s.profitMonths, s.profit),
      ['Profit / (loss) %', ...(byMonth ? fy.months.map(() => '') : []), pct(s.margin)],
    ])
  }

  // ---------- transactions ----------

  const shown = entries.filter((e) => {
    if (filter === 'all') return true
    if (filter === 'income' || filter === 'expense') return catById.get(e.category_id)?.kind === filter
    return e.category_id === filter
  })

  function exportEntries() {
    downloadCsv(
      `caesars-transactions-${fy.from}-to-${fy.to}.csv`,
      ['Date', 'Type', 'Category', 'Amount (£)', 'Description', 'Reference', 'Receipt photo', 'Document link'],
      [...shown].reverse().map((e) => {
        const c = catById.get(e.category_id)
        const signed = c?.kind === 'expense' ? -e.amount_pence : e.amount_pence
        return [
          e.entry_date,
          c?.kind === 'expense' ? 'Expense' : 'Income',
          c?.name ?? '',
          (signed / 100).toFixed(2),
          e.description ?? '',
          e.reference ?? '',
          e.receipt_path ? 'Yes' : '',
          e.document_url ?? '',
        ]
      })
    )
  }

  function add(kind: Kind) {
    const active = categories.filter((c) => c.kind === kind && !c.archived)
    // Default the date into the year on screen, so an entry for last year lands in last year.
    const today = todayIso()
    const date = today >= fy.from && today <= fy.to ? today : fy.to
    setEditing({
      kind,
      entry: {
        id: null,
        entry_date: date,
        category_id: active[0]?.id ?? '',
        amount_pence: 0,
        description: null,
        reference: null,
        document_url: null,
        receipt_path: null,
      },
    })
  }

  const isCurrent = fy.year === currentYear

  const cols = byMonth ? 14 : 2
  const cells = (months: number[], total: number, cls = '') => (
    <>
      {byMonth &&
        months.map((v, i) => (
          <td key={i} className={`num ${cls} ${v < 0 ? 'neg' : ''} ${v === 0 ? 'zero' : ''}`}>
            {v === 0 ? '–' : money(v, true)}
          </td>
        ))}
      <td className={`num ${cls} ${total < 0 ? 'neg' : ''}`}>{money(total, true)}</td>
    </>
  )

  return (
    <section className="pane on">
      <div className="pane-head">
        <h2 className="pane-title">Accounts</h2>
        <p className="pane-sub">
          Income, expenses and profit for the financial year. Session and pass money comes in from
          the payments taken at the gym; everything else is entered here.
        </p>
      </div>

      <div className="week-nav acct-nav">
        <button className="btn-out btn-out-light" type="button" onClick={() => onYear(fy.year - 1)} aria-label="Previous year">
          ‹ Prev
        </button>
        <div className="acct-year">
          <b>{fy.label}</b>
          <small>{isCurrent ? 'This financial year' : 'Financial year'}</small>
        </div>
        <button className="btn-out btn-out-light" type="button" onClick={() => onYear(fy.year + 1)} aria-label="Next year">
          Next ›
        </button>
        {!isCurrent && (
          <button className="btn-add" type="button" onClick={() => onYear(null)}>
            This year
          </button>
        )}
        <button className="btn-add acct-manage" type="button" onClick={() => setManaging(true)}>
          Categories &amp; settings
        </button>
      </div>

      <div className="totals">
        <div className="tot">
          <span className="tot-k">Income</span>
          <span className="tot-v">{money(s.totalIncome)}</span>
        </div>
        <div className="tot">
          <span className="tot-k">Expenses</span>
          <span className="tot-v">{money(s.totalExpenses)}</span>
        </div>
        <div className={s.profit < 0 ? 'tot tot-oxide' : 'tot tot-patina'}>
          <span className="tot-k">{s.profit < 0 ? 'Loss' : 'Profit'}</span>
          <span className="tot-v">{money(s.profit, true)}</span>
        </div>
        <div className="tot">
          <span className="tot-k">Margin</span>
          <span className="tot-v">{pct(s.margin)}</span>
        </div>
      </div>

      {/* ---------- income statement ---------- */}

      <div className="acct-head">
        <p className="queue-head">Income statement</p>
        <div className="pay-presets" role="group" aria-label="Columns">
          <button
            type="button"
            className={byMonth ? 'btn-add' : 'btn-add on'}
            aria-pressed={!byMonth}
            onClick={() => setByMonth(false)}
          >
            Year
          </button>
          <button
            type="button"
            className={byMonth ? 'btn-add on' : 'btn-add'}
            aria-pressed={byMonth}
            onClick={() => setByMonth(true)}
          >
            By month
          </button>
        </div>
      </div>

      <div className="table-wrap">
        <table className={byMonth ? 'acct-table acct-wide' : 'acct-table'}>
          <thead>
            <tr>
              <th></th>
              {byMonth && fy.months.map((m) => <th key={m} className="num">{monthShort(m)}</th>)}
              <th className="num">{byMonth ? 'Total' : 'Amount'}</th>
            </tr>
          </thead>
          <tbody>
            <tr className="acct-sect">
              <td colSpan={cols}>Income</td>
            </tr>
            {s.income.map((l) => (
              <tr key={l.key} className={l.total === 0 ? 'acct-quiet' : undefined}>
                <td className="acct-line">
                  {l.name}
                  {l.archived && <span className="chip">Archived</span>}
                  {l.note && <small>{l.note}</small>}
                </td>
                {cells(l.months, l.total)}
              </tr>
            ))}
            <tr className="acct-total">
              <td>Total income</td>
              {cells(s.incomeMonths, s.totalIncome)}
            </tr>

            <tr className="acct-sect">
              <td colSpan={cols}>Expenses</td>
            </tr>
            {s.expenses.map((l) => (
              <tr key={l.key} className={l.total === 0 ? 'acct-quiet' : undefined}>
                <td className="acct-line">
                  {l.name}
                  {l.archived && <span className="chip">Archived</span>}
                </td>
                {cells(l.months, l.total)}
              </tr>
            ))}
            <tr className="acct-total">
              <td>Total expenses</td>
              {cells(s.expenseMonths, s.totalExpenses)}
            </tr>
          </tbody>
          <tfoot>
            <tr className="acct-profit">
              <td>Profit / (loss)</td>
              {cells(s.profitMonths, s.profit)}
            </tr>
            <tr>
              <td>Profit / (loss) %</td>
              {byMonth &&
                s.profitMonths.map((p, i) => (
                  <td key={i} className="num">
                    {s.incomeMonths[i] ? pct(p / s.incomeMonths[i]) : '—'}
                  </td>
                ))}
              <td className="num">{pct(s.margin)}</td>
            </tr>
          </tfoot>
        </table>
      </div>

      <div className="export-row">
        <button className="btn-add" type="button" onClick={exportStatement}>
          Download statement
        </button>
        <p className="pane-sub">
          {byMonth ? 'Month by month' : 'Year totals'}, as a spreadsheet file.
        </p>
      </div>

      {/* ---------- transactions ---------- */}

      <div className="acct-head acct-head-tx">
        <p className="queue-head">
          Transactions <span>{entries.length}</span>
        </p>
        <div className="acct-add">
          <button className="btn-add" type="button" onClick={() => add('income')}>
            + Money in
          </button>
          <button className="btn-add" type="button" onClick={() => add('expense')}>
            + Money out
          </button>
        </div>
      </div>

      <p className="pane-sub acct-hint">
        Bills paid and any income that did not come through the gym&rsquo;s session payments, such
        as sponsorship or a fundraiser. Do not enter session or pass money here: it is already
        counted from the payments taken at the door.
      </p>

      {entries.length > 0 && (
        <div className="field field-light acct-filter">
          <label htmlFor="acct-filter">Show</label>
          <select id="acct-filter" value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="all">Everything</option>
            <option value="income">Money in</option>
            <option value="expense">Money out</option>
            <optgroup label="Income categories">
              {categories
                .filter((c) => c.kind === 'income')
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </optgroup>
            <optgroup label="Expense categories">
              {categories
                .filter((c) => c.kind === 'expense')
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </optgroup>
          </select>
        </div>
      )}

      {entries.length === 0 ? (
        <div className="locked">
          <h3>Nothing entered for {fy.label}</h3>
          <p>Add each bill as you pay it, with a link to the receipt if you have one.</p>
        </div>
      ) : shown.length === 0 ? (
        <p className="pane-sub">Nothing in this category for {fy.label}.</p>
      ) : (
        <div className="table-wrap">
          <table className="acct-tx">
            <thead>
              <tr>
                <th>Date</th>
                <th>Category</th>
                <th>Description</th>
                <th>Ref</th>
                <th className="num">Amount</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {shown.map((e) => {
                const c = catById.get(e.category_id)
                const out = c?.kind === 'expense'
                return (
                  <tr key={e.id} onClick={() => setEditing({ kind: c?.kind ?? 'expense', entry: e })}>
                    <td className="num acct-date">{shortDate(e.entry_date)}</td>
                    <td>{c?.name ?? '—'}</td>
                    <td className="acct-desc">
                      {e.description ?? ''}
                      {e.receipt_path && (
                        <button
                          className="chip chip-link acct-chip-btn"
                          type="button"
                          onClick={async (ev) => {
                            ev.stopPropagation()
                            const err = await openReceipt(e.receipt_path!)
                            if (err) flash(err)
                          }}
                        >
                          Photo
                        </button>
                      )}
                      {e.document_url && (
                        <a
                          className="chip chip-link"
                          href={e.document_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(ev) => ev.stopPropagation()}
                        >
                          Link
                        </a>
                      )}
                    </td>
                    <td className="acct-ref">{e.reference ?? ''}</td>
                    <td className={out ? 'num neg' : 'num pos'}>
                      {out ? money(-e.amount_pence) : `+${money(e.amount_pence)}`}
                    </td>
                    <td>
                      <button
                        className="tt-edit acct-edit"
                        type="button"
                        onClick={(ev) => {
                          ev.stopPropagation()
                          setEditing({ kind: c?.kind ?? 'expense', entry: e })
                        }}
                      >
                        Edit
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {shown.length > 0 && (
        <div className="export-row">
          <button className="btn-add" type="button" onClick={exportEntries}>
            Download transactions
          </button>
          <p className="pane-sub">
            {shown.length === entries.length ? 'Every transaction' : 'The transactions shown'} in{' '}
            {fy.label}, as a spreadsheet file.
          </p>
        </div>
      )}

      {editing && (
        <EntrySheet
          key={editing.entry.id ?? `new-${editing.kind}`}
          editing={editing}
          categories={categories}
          onClose={() => setEditing(null)}
          onDone={(msg) => {
            setEditing(null)
            flash(msg)
          }}
        />
      )}

      {managing && (
        <CategoriesSheet
          categories={categories}
          startMonth={startMonth}
          onClose={() => setManaging(false)}
          onFlash={flash}
        />
      )}

      <div className={toast ? 'toast show' : 'toast'} role="status" aria-live="polite">
        {toast}
      </div>
    </section>
  )
}

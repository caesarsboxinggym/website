'use client'

import { useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { useStaff } from '@/lib/staff'
import { useData } from '@/lib/use-data'
import { PaneLoading } from '../pane-loading'
import { isMissing, type Category, type Entry } from './actions'
import { fyOf, fyRange } from './fy'
import { Ledger, type Takings } from './ledger'

/** Every entry in the year, in pages of 1,000 (the most Supabase returns at once). */
async function fetchEntries(from: string, to: string) {
  const supabase = createClient()
  const rows: Entry[] = []
  const PAGE = 1000

  for (let page = 0; ; page++) {
    const { data, error } = await supabase
      .from('ledger_entries')
      .select('id, entry_date, category_id, amount_pence, description, reference, document_url, receipt_path')
      .gte('entry_date', from)
      .lte('entry_date', to)
      .order('entry_date', { ascending: false })
      .order('created_at', { ascending: false })
      .range(page * PAGE, page * PAGE + PAGE - 1)

    if (error) return { rows: null, error }
    rows.push(...((data ?? []) as Entry[]))
    if (!data || data.length < PAGE) break
  }

  return { rows, error: null }
}

async function load(year: number | null) {
  const supabase = createClient()

  const { data: settings, error } = await supabase
    .from('ledger_settings')
    .select('year_start_month')
    .maybeSingle()

  if (error) return { ok: false as const, missing: isMissing(error), error: error.message }

  const startMonth = (settings?.year_start_month as number | undefined) ?? 4
  const fy = fyRange(year ?? fyOf(startMonth), startMonth)

  const [{ data: catRows, error: catError }, entries, { data: takingRows, error: takeError }] =
    await Promise.all([
      supabase
        .from('ledger_categories')
        .select('id, kind, name, sort, archived')
        .order('sort')
        .order('name'),
      fetchEntries(fy.from, fy.to),
      supabase
        .from('ledger_takings_by_month')
        .select('month, total_pence, cash_pence, card_pence')
        .gte('month', fy.from)
        .lte('month', fy.to),
    ])

  const failed = catError ?? entries.error ?? takeError
  if (failed) return { ok: false as const, missing: isMissing(failed), error: failed.message }

  const takings: Takings = {}
  for (const t of takingRows ?? []) {
    takings[t.month as string] = {
      total: Number(t.total_pence ?? 0),
      cash: Number(t.cash_pence ?? 0),
      card: Number(t.card_pence ?? 0),
    }
  }

  return {
    ok: true as const,
    startMonth,
    currentYear: fyOf(startMonth),
    fy,
    categories: (catRows ?? []) as Category[],
    entries: entries.rows ?? [],
    takings,
  }
}

export default function AccountsPage() {
  const staff = useStaff()

  if (staff?.role !== 'admin') {
    return (
      <section className="pane on">
        <div className="pane-head">
          <h2 className="pane-title">Accounts</h2>
        </div>
        <div className="locked">
          <h3>Admin only</h3>
          <p>The gym&rsquo;s income, expenses and profit are restricted to admin.</p>
        </div>
      </section>
    )
  }

  return <AdminAccounts />
}

function AdminAccounts() {
  // null means "whichever financial year today falls in"
  const [year, setYear] = useState<number | null>(null)
  const { data } = useData(() => load(year), String(year))

  if (!data) return <PaneLoading />

  if (!data.ok) {
    return (
      <section className="pane on">
        <div className="pane-head">
          <h2 className="pane-title">Accounts</h2>
        </div>
        <div className="locked">
          {data.missing ? (
            <>
              <h3>Not switched on yet</h3>
              <p>
                The accounts are not fully set up in the database yet. Run{' '}
                <code>supabase/migrations/0012_accounts.sql</code> and{' '}
                <code>0013_receipt_photos.sql</code> in the Supabase SQL editor (whichever has not
                been run yet), then reload this page.
              </p>
            </>
          ) : (
            <>
              <h3>Could not load the accounts</h3>
              <p>{data.error}</p>
            </>
          )}
        </div>
      </section>
    )
  }

  return <Ledger {...data} onYear={setYear} />
}

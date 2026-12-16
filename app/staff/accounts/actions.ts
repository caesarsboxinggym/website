import { createClient } from '@/lib/supabase/client'
import { refresh } from '@/lib/use-data'

export type Kind = 'income' | 'expense'

export type Category = {
  id: string
  kind: Kind
  name: string
  sort: number
  archived: boolean
}

export type Entry = {
  id: string
  entry_date: string
  category_id: string
  amount_pence: number
  description: string | null
  reference: string | null
  document_url: string | null
}

/** What the entry sheet sends; `id` is null for a new entry. */
export type EntryDraft = Omit<Entry, 'id'> & { id: string | null }

type Result = { ok: true } | { ok: false; error: string }

/** True when the accounts tables have not been created in the database yet. */
export function isMissing(error: { code?: string; message: string }) {
  return (
    error.code === '42P01' ||
    error.code === 'PGRST205' ||
    /could not find the table|does not exist/i.test(error.message)
  )
}

function fail(error: { code?: string; message: string }): Result {
  if (error.code === '23505') return { ok: false, error: 'There is already a category with that name.' }
  if (error.code === '23503') {
    return { ok: false, error: 'That category has entries against it, so it can only be archived.' }
  }
  if (isMissing(error)) {
    return { ok: false, error: 'Accounts have not been switched on in the database yet.' }
  }
  return { ok: false, error: error.message }
}

const blank = (s: string | null) => (s && s.trim() ? s.trim() : null)

export async function saveEntry(e: EntryDraft): Promise<Result> {
  const supabase = createClient()
  const row = {
    entry_date: e.entry_date,
    category_id: e.category_id,
    amount_pence: e.amount_pence,
    description: blank(e.description),
    reference: blank(e.reference),
    document_url: blank(e.document_url),
  }

  const { error } = e.id
    ? await supabase.from('ledger_entries').update(row).eq('id', e.id)
    : await supabase.from('ledger_entries').insert(row)

  if (error) return fail(error)
  refresh()
  return { ok: true }
}

export async function deleteEntry(id: string): Promise<Result> {
  const { error } = await createClient().from('ledger_entries').delete().eq('id', id)
  if (error) return fail(error)
  refresh()
  return { ok: true }
}

export async function addCategory(kind: Kind, name: string, sort: number): Promise<Result> {
  const { error } = await createClient()
    .from('ledger_categories')
    .insert({ kind, name: name.trim(), sort })
  if (error) return fail(error)
  refresh()
  return { ok: true }
}

export async function updateCategory(
  id: string,
  patch: Partial<Pick<Category, 'name' | 'archived'>>
): Promise<Result> {
  const { error } = await createClient()
    .from('ledger_categories')
    .update(patch.name !== undefined ? { ...patch, name: patch.name.trim() } : patch)
    .eq('id', id)
  if (error) return fail(error)
  refresh()
  return { ok: true }
}

export async function deleteCategory(id: string): Promise<Result> {
  const { error } = await createClient().from('ledger_categories').delete().eq('id', id)
  if (error) return fail(error)
  refresh()
  return { ok: true }
}

export async function setYearStart(month: number): Promise<Result> {
  const { error } = await createClient()
    .from('ledger_settings')
    .update({ year_start_month: month })
    .eq('id', true)
  if (error) return fail(error)
  refresh()
  return { ok: true }
}

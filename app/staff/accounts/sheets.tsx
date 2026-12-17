'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import {
  addCategory,
  deleteCategory,
  deleteEntry,
  saveEntry,
  setYearStart,
  updateCategory,
  type Category,
  type EntryDraft,
  type Kind,
  type ReceiptChange,
} from './actions'
import { openReceipt } from './receipts'
import { MONTH_NAMES, money, parsePounds, penceToInput } from './fy'

export type Editing = { kind: Kind; entry: EntryDraft }

function Sheet({
  title,
  sub,
  onClose,
  children,
}: {
  title: string
  sub?: string
  onClose: () => void
  children: React.ReactNode
}) {
  return (
    <div className="scrim open" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title}>
        <div className="sheet-head">
          <div>
            <h3>{title}</h3>
            {sub && <p className="sheet-sub">{sub}</p>}
          </div>
          <button className="btn-x" type="button" onClick={onClose} aria-label="Close">
            <svg width={13} height={13} viewBox="0 0 13 13" aria-hidden="true">
              <path d="M1 1l11 11M12 1L1 12" stroke="currentColor" strokeWidth={1.6} fill="none" />
            </svg>
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}

// =====================================================================
// One transaction
// =====================================================================

export function EntrySheet({
  editing,
  categories,
  onClose,
  onDone,
}: {
  editing: Editing
  categories: Category[]
  onClose: () => void
  onDone: (msg: string) => void
}) {
  const { entry } = editing
  const isNew = !entry.id

  const [kind, setKind] = useState<Kind>(editing.kind)
  const [date, setDate] = useState(entry.entry_date)
  const [categoryId, setCategoryId] = useState(entry.category_id)
  const [amount, setAmount] = useState(entry.amount_pence ? penceToInput(entry.amount_pence) : '')
  const [description, setDescription] = useState(entry.description ?? '')
  const [reference, setReference] = useState(entry.reference ?? '')
  const [doc, setDoc] = useState(entry.document_url ?? '')
  const [receipt, setReceipt] = useState<ReceiptChange>({ kind: 'keep' })
  const fileInput = useRef<HTMLInputElement>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  // Archived categories stay pickable only for the entry already filed under one.
  const options = categories.filter(
    (c) => c.kind === kind && (!c.archived || c.id === entry.category_id)
  )

  function switchKind(k: Kind) {
    setKind(k)
    if (categories.find((c) => c.id === categoryId)?.kind !== k) {
      setCategoryId(categories.find((c) => c.kind === k && !c.archived)?.id ?? '')
    }
  }

  function save() {
    const pence = parsePounds(amount)
    if (!date) return setError('Pick the date.')
    if (!categoryId) return setError('Pick a category. You can add one under Categories & settings.')
    if (pence === null) return setError('Enter the amount in pounds, like 45 or 12.50.')
    const link = doc.trim()
    if (link && !/^https?:\/\//i.test(link)) {
      return setError('The document link has to start with http:// or https://')
    }

    setError(null)
    start(async () => {
      const res = await saveEntry({
        id: entry.id,
        entry_date: date,
        category_id: categoryId,
        amount_pence: pence,
        description,
        reference,
        document_url: link,
        receipt_path: entry.receipt_path,
      }, receipt)
      if (!res.ok) return setError(res.error)
      const name = categories.find((c) => c.id === categoryId)?.name ?? ''
      onDone(`${isNew ? 'Added' : 'Saved'}: ${money(pence)} ${kind === 'expense' ? 'out' : 'in'}, ${name}.`)
    })
  }

  function remove() {
    if (!entry.id) return
    const id = entry.id
    start(async () => {
      const res = await deleteEntry(id, entry.receipt_path)
      if (!res.ok) return setError(res.error)
      onDone('Deleted.')
    })
  }

  return (
    <Sheet
      title={isNew ? (kind === 'expense' ? 'Money out' : 'Money in') : 'Edit transaction'}
      sub={kind === 'expense' ? 'A bill or cost the gym paid' : 'Income outside session payments'}
      onClose={onClose}
    >
      <div className="pay-presets" role="group" aria-label="Type">
        <button
          type="button"
          className={kind === 'expense' ? 'btn-add on' : 'btn-add'}
          aria-pressed={kind === 'expense'}
          onClick={() => switchKind('expense')}
        >
          Money out
        </button>
        <button
          type="button"
          className={kind === 'income' ? 'btn-add on' : 'btn-add'}
          aria-pressed={kind === 'income'}
          onClick={() => switchKind('income')}
        >
          Money in
        </button>
      </div>

      <div className="pair">
        <div className="field field-light">
          <label htmlFor="le-date">Date</label>
          <input id="le-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <div className="field field-light">
          <label htmlFor="le-amount">Amount (£)</label>
          <input
            id="le-amount"
            type="text"
            inputMode="decimal"
            placeholder="0.00"
            value={amount}
            onChange={(e) => setAmount(e.target.value.replace(/[^\d.,£]/g, '').slice(0, 12))}
          />
        </div>
      </div>

      <div className="field field-light">
        <label htmlFor="le-cat">Category</label>
        <select id="le-cat" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
          {!categoryId && <option value="">Pick a category</option>}
          {options.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
              {c.archived ? ' (archived)' : ''}
            </option>
          ))}
        </select>
      </div>

      <div className="field field-light">
        <label htmlFor="le-desc">Description</label>
        <input
          id="le-desc"
          type="text"
          maxLength={200}
          placeholder={kind === 'expense' ? 'e.g. December hall hire' : 'e.g. Local business sponsorship'}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </div>

      <div className="field field-light">
        <label htmlFor="le-ref">Reference</label>
        <input
          id="le-ref"
          type="text"
          maxLength={80}
          placeholder="Invoice or receipt number"
          value={reference}
          onChange={(e) => setReference(e.target.value)}
        />
      </div>

      <ReceiptField
        saved={entry.receipt_path}
        change={receipt}
        onChange={setReceipt}
        fileInput={fileInput}
        onError={setError}
      />

      <div className="field field-light">
        <label htmlFor="le-doc">Or a link to it</label>
        <input
          id="le-doc"
          type="url"
          inputMode="url"
          placeholder="https://drive.google.com/…"
          value={doc}
          onChange={(e) => setDoc(e.target.value)}
        />
      </div>

      {error && <p className="sheet-warn">{error}</p>}

      <div className="pair">
        <button className="btn-ghost-light" type="button" onClick={onClose} disabled={pending}>
          Cancel
        </button>
        <button className="btn-record" type="button" onClick={save} disabled={pending}>
          {pending ? 'Saving…' : isNew ? 'Add' : 'Save'}
        </button>
      </div>

      {!isNew && (
        <div className="sheet-danger">
          {confirmDelete ? (
            <>
              <p className="sheet-note">Delete this transaction? This cannot be undone.</p>
              <div className="pair">
                <button className="btn-ghost-light" type="button" onClick={() => setConfirmDelete(false)} disabled={pending}>
                  Keep it
                </button>
                <button className="btn-danger" type="button" onClick={remove} disabled={pending}>
                  Delete
                </button>
              </div>
            </>
          ) : (
            <button className="btn-danger" type="button" onClick={() => setConfirmDelete(true)}>
              Delete transaction
            </button>
          )}
        </div>
      )}
    </Sheet>
  )
}

// =====================================================================
// Receipt photo
// =====================================================================

function ReceiptField({
  saved,
  change,
  onChange,
  fileInput,
  onError,
}: {
  saved: string | null
  change: ReceiptChange
  onChange: (c: ReceiptChange) => void
  fileInput: React.RefObject<HTMLInputElement | null>
  onError: (msg: string | null) => void
}) {
  const [opening, setOpening] = useState(false)
  const picked = change.kind === 'replace' ? change.file : null
  const preview = usePreview(picked)
  const hasSaved = Boolean(saved) && change.kind === 'keep'

  return (
    <div className="field field-light">
      <span className="field-label">Receipt photo</span>

      {/* No `capture`: phones then offer the camera, the photo library and files. */}
      <input
        ref={fileInput}
        type="file"
        accept="image/*,application/pdf"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (!file) return
          onError(null)
          onChange({ kind: 'replace', file })
        }}
      />

      {picked ? (
        <div className="acct-receipt">
          {preview ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={preview} alt="The receipt to be attached" />
          ) : (
            <span className="acct-receipt-file">{picked.name}</span>
          )}
          <span className="acct-receipt-note">Attached when you save</span>
          <button className="btn-add" type="button" onClick={() => fileInput.current?.click()}>
            Change
          </button>
          <button className="btn-add acct-del" type="button" onClick={() => onChange({ kind: 'keep' })}>
            Undo
          </button>
        </div>
      ) : hasSaved ? (
        <div className="acct-receipt">
          <span className="acct-receipt-file">Receipt attached</span>
          <button
            className="btn-add"
            type="button"
            disabled={opening}
            onClick={async () => {
              setOpening(true)
              const err = await openReceipt(saved!)
              setOpening(false)
              if (err) onError(err)
            }}
          >
            {opening ? 'Opening…' : 'View'}
          </button>
          <button className="btn-add" type="button" onClick={() => fileInput.current?.click()}>
            Replace
          </button>
          <button className="btn-add acct-del" type="button" onClick={() => onChange({ kind: 'remove' })}>
            Remove
          </button>
        </div>
      ) : (
        <div className="acct-receipt">
          <button className="btn-add acct-snap" type="button" onClick={() => fileInput.current?.click()}>
            + Take or choose a photo
          </button>
          {change.kind === 'remove' && (
            <>
              <span className="acct-receipt-note">Removed when you save</span>
              <button className="btn-add" type="button" onClick={() => onChange({ kind: 'keep' })}>
                Undo
              </button>
            </>
          )}
        </div>
      )}
    </div>
  )
}

/** A thumbnail URL for a picked image, freed again when it changes. */
function usePreview(file: File | null) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    if (!file || !file.type.startsWith('image/')) {
      setUrl(null)
      return
    }
    const u = URL.createObjectURL(file)
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [file])
  return url
}

// =====================================================================
// Chart of accounts and the financial year
// =====================================================================

export function CategoriesSheet({
  categories,
  startMonth,
  onClose,
  onFlash,
}: {
  categories: Category[]
  startMonth: number
  onClose: () => void
  onFlash: (msg: string) => void
}) {
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  function run(action: () => Promise<{ ok: true } | { ok: false; error: string }>, done: string) {
    setError(null)
    start(async () => {
      const res = await action()
      if (!res.ok) return setError(res.error)
      onFlash(done)
    })
  }

  return (
    <Sheet title="Categories & settings" sub="Changes save straight away" onClose={onClose}>
      <div className="field field-light">
        <label htmlFor="le-start">Financial year starts in</label>
        <select
          id="le-start"
          value={startMonth}
          disabled={pending}
          onChange={(e) =>
            run(() => setYearStart(Number(e.target.value)), `The financial year now starts in ${MONTH_NAMES[Number(e.target.value) - 1]}.`)
          }
        >
          {MONTH_NAMES.map((m, i) => (
            <option key={m} value={i + 1}>
              {m}
            </option>
          ))}
        </select>
      </div>

      {error && <p className="sheet-warn">{error}</p>}

      {(['income', 'expense'] as const).map((kind) => (
        <CategoryGroup
          key={kind}
          kind={kind}
          categories={categories.filter((c) => c.kind === kind)}
          pending={pending}
          run={run}
        />
      ))}

      <p className="sheet-note">
        A category that has transactions against it cannot be deleted. Archive it instead: it
        leaves the picker, but past years still add up. Gym takings from session payments are
        always counted and do not need a category.
      </p>

      <button className="btn-record" type="button" onClick={onClose}>
        Done
      </button>
    </Sheet>
  )
}

function CategoryGroup({
  kind,
  categories,
  pending,
  run,
}: {
  kind: Kind
  categories: Category[]
  pending: boolean
  run: (action: () => Promise<{ ok: true } | { ok: false; error: string }>, done: string) => void
}) {
  const [adding, setAdding] = useState('')
  const nextSort = Math.max(0, ...categories.map((c) => c.sort)) + 10

  return (
    <div className="sheet-group">
      <span className="sheet-label">{kind === 'income' ? 'Income categories' : 'Expense categories'}</span>

      {categories.map((c) => (
        <CategoryRow key={`${c.id}-${c.name}`} category={c} pending={pending} run={run} />
      ))}

      <form
        className="acct-cat acct-cat-new"
        onSubmit={(e) => {
          e.preventDefault()
          const name = adding.trim()
          if (!name) return
          run(() => addCategory(kind, name, nextSort), `Added ${name}.`)
          setAdding('')
        }}
      >
        <input
          type="text"
          maxLength={60}
          aria-label={`New ${kind} category`}
          placeholder={kind === 'income' ? 'New income category' : 'New expense category'}
          value={adding}
          onChange={(e) => setAdding(e.target.value)}
        />
        <button className="btn-add" type="submit" disabled={pending || !adding.trim()}>
          Add
        </button>
      </form>
    </div>
  )
}

function CategoryRow({
  category: c,
  pending,
  run,
}: {
  category: Category
  pending: boolean
  run: (action: () => Promise<{ ok: true } | { ok: false; error: string }>, done: string) => void
}) {
  const [name, setName] = useState(c.name)
  const renamed = name.trim() !== c.name && name.trim() !== ''

  return (
    <div className={c.archived ? 'acct-cat acct-cat-archived' : 'acct-cat'}>
      <input
        type="text"
        maxLength={60}
        aria-label={`Rename ${c.name}`}
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      {renamed ? (
        <button
          className="btn-add"
          type="button"
          disabled={pending}
          onClick={() => run(() => updateCategory(c.id, { name }), `Renamed to ${name.trim()}.`)}
        >
          Save
        </button>
      ) : (
        <>
          <button
            className="btn-add"
            type="button"
            disabled={pending}
            onClick={() =>
              run(
                () => updateCategory(c.id, { archived: !c.archived }),
                c.archived ? `${c.name} is back in the picker.` : `${c.name} archived.`
              )
            }
          >
            {c.archived ? 'Restore' : 'Archive'}
          </button>
          <button
            className="btn-add acct-del"
            type="button"
            disabled={pending}
            aria-label={`Delete ${c.name}`}
            onClick={() => run(() => deleteCategory(c.id), `${c.name} deleted.`)}
          >
            Delete
          </button>
        </>
      )}
    </div>
  )
}

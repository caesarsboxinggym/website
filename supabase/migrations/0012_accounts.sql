-- =====================================================================
-- Accounts: the bookkeeping spreadsheet, moved into the staff area
--
-- The spreadsheet had four working sheets. Here is where each one went:
--
--   Business Details  -> ledger_settings: the month the financial year
--                        starts. Any year can be viewed, not just one.
--   Chart of Accounts -> ledger_categories: income and expense categories,
--                        with no fixed limit on how many.
--   Transactions      -> ledger_entries: one row per bill paid or income
--                        received. Amounts are always positive; whether
--                        a row is money in or out comes from its category,
--                        so there is no "remember to type a minus" rule.
--   Income Statement  -> worked out on the page from the two tables above
--                        plus ledger_takings_by_month (below).
--
-- Money taken for sessions and passes is already recorded in payments, so
-- it flows into the income statement automatically as "Gym takings". It is
-- never typed in again here.
--
-- Admin only, all of it. Coaches have no policy on these tables, so a coach
-- session reading them gets nothing back.
-- =====================================================================

begin;

create type ledger_kind as enum ('income', 'expense');

-- ---------- settings (one row) ----------

create table ledger_settings (
  id               boolean primary key default true check (id),
  year_start_month integer not null default 4 check (year_start_month between 1 and 12),
  updated_at       timestamptz not null default now()
);

insert into ledger_settings (id) values (true);

-- ---------- chart of accounts ----------

create table ledger_categories (
  id         uuid primary key default gen_random_uuid(),
  kind       ledger_kind not null,
  name       text not null check (length(btrim(name)) between 1 and 60),
  sort       integer not null default 0,
  -- A category with entries against it cannot be deleted, only archived:
  -- it disappears from the picker but old years still add up.
  archived   boolean not null default false,
  created_at timestamptz not null default now()
);

create unique index ledger_categories_name_idx on ledger_categories (kind, lower(btrim(name)));

insert into ledger_categories (kind, name, sort) values
  ('income',  'Sponsorship',                 10),
  ('income',  'Fundraising & events',        20),
  ('income',  'Grants & donations',          30),
  ('income',  'Kit & merchandise sales',     40),
  ('income',  'Other income',                90),
  ('expense', 'Rent & hall hire',            10),
  ('expense', 'Utilities',                   20),
  ('expense', 'Insurance',                   30),
  ('expense', 'Equipment',                   40),
  ('expense', 'Coaching & wages',            50),
  ('expense', 'Affiliation & licences',      60),
  ('expense', 'First aid & safety',          70),
  ('expense', 'Cleaning & maintenance',      80),
  ('expense', 'Marketing & printing',        90),
  ('expense', 'Website & software',         100),
  ('expense', 'Card fees',                  110),
  ('expense', 'Travel & competitions',      120),
  ('expense', 'Bank charges',               130),
  ('expense', 'Other expenses',             190);

-- ---------- transactions ----------

create table ledger_entries (
  id           uuid primary key default gen_random_uuid(),
  entry_date   date not null,
  category_id  uuid not null references ledger_categories (id) on delete restrict,
  amount_pence integer not null check (amount_pence > 0),
  description  text check (description is null or length(description) <= 200),
  -- Invoice number, receipt number, cheque number: whatever ties it to paper.
  reference    text check (reference is null or length(reference) <= 80),
  -- A link to the receipt or invoice (Google Drive, Dropbox, email...).
  document_url text check (document_url is null or document_url ~* '^https?://'),
  created_by   uuid references profiles (id) on delete set null default auth.uid(),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create index ledger_entries_date_idx on ledger_entries (entry_date);
create index ledger_entries_category_idx on ledger_entries (category_id);

create or replace function ledger_touch() returns trigger
  language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger ledger_entries_touch before update on ledger_entries
  for each row execute function ledger_touch();
create trigger ledger_settings_touch before update on ledger_settings
  for each row execute function ledger_touch();

-- ---------- gym takings, by month ----------

-- Session and pass money from the payments table, grouped by the UK month
-- it was taken in. Runs as the caller, so the admin-only policy on
-- payments applies as well as the is_admin() check.
create or replace view ledger_takings_by_month
  with (security_invoker = true) as
select
  date_trunc('month', p.taken_at at time zone 'Europe/London')::date as month,
  count(*)                                                            as payments,
  sum(p.amount_pence)                                                 as total_pence,
  sum(p.amount_pence) filter (where p.method = 'cash')                as cash_pence,
  sum(p.amount_pence) filter (where p.method = 'card')                as card_pence
from payments p
where is_admin() and p.voided_at is null
group by 1;

revoke all on ledger_takings_by_month from anon;
grant select on ledger_takings_by_month to authenticated;

-- ---------- security ----------

alter table ledger_settings   enable row level security;
alter table ledger_categories enable row level security;
alter table ledger_entries    enable row level security;

create policy ledger_settings_admin on ledger_settings
  for all using (is_admin()) with check (is_admin());
create policy ledger_categories_admin on ledger_categories
  for all using (is_admin()) with check (is_admin());
create policy ledger_entries_admin on ledger_entries
  for all using (is_admin()) with check (is_admin());

revoke all on ledger_settings, ledger_categories, ledger_entries from anon;
grant select, insert, update, delete on ledger_settings, ledger_categories, ledger_entries to authenticated;

commit;

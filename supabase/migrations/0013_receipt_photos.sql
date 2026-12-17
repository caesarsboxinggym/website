-- =====================================================================
-- Receipt photos for the accounts
--
-- A photo (or PDF) of the receipt can be attached to any transaction.
-- Files live in a private storage bucket, "receipts". Only an admin can
-- upload, view or delete them; the page opens one through a link that
-- expires after a few minutes, so a copied link stops working.
--
-- Photos are shrunk in the browser before upload (about 300 KB each).
-- The 10 MB cap is for PDFs and for phones whose photos cannot be shrunk.
-- =====================================================================

begin;

alter table ledger_entries add column receipt_path text;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'receipts',
  'receipts',
  false,
  10485760,
  array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'application/pdf']
)
on conflict (id) do nothing;

create policy receipts_admin_read on storage.objects
  for select to authenticated
  using (bucket_id = 'receipts' and public.is_admin());

create policy receipts_admin_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'receipts' and public.is_admin());

create policy receipts_admin_update on storage.objects
  for update to authenticated
  using (bucket_id = 'receipts' and public.is_admin())
  with check (bucket_id = 'receipts' and public.is_admin());

create policy receipts_admin_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'receipts' and public.is_admin());

commit;

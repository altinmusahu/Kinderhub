-- Private storage bucket for child-protection attachments (concern_entries.attachments). Separate
-- from the "documents" bucket on purpose: nothing that lists, signs or exports documents can reach
-- these files. Not public; no storage policies are created, so only the server (service role)
-- reads or writes it, and the app hands out short-lived signed URLs to the Owner / leads only.
-- Limits match lib/child-protection.ts (PDF or images, 20 MB). Safe to re-run.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'child-protection', 'child-protection', false, 20971520,
  array['application/pdf', 'image/jpeg', 'image/png', 'image/heic', 'image/webp']
)
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

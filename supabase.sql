-- Jalankan SQL ini di Supabase Dashboard -> SQL Editor -> New Query
create table if not exists public.pangling_store (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

-- Opsional: aktifkan RLS (jika memakai SUPABASE_SERVICE_ROLE_KEY di server/Vercel, akses tetap diizinkan)
alter table public.pangling_store enable row level security;

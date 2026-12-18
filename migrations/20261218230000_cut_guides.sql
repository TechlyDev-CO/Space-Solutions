-- Immutable, encrypted snapshots. Only a trusted publisher may insert or revoke.
create table public.cut_guides (
  id uuid primary key default gen_random_uuid(),
  payload text not null check (length(payload) between 1 and 2000000),
  created_at timestamptz not null default now()
);
alter table public.cut_guides enable row level security;
revoke all on public.cut_guides from public, anon, authenticated;

create function public.read_cut_guide(tok uuid)
returns text language sql stable security definer set search_path = ''
as $$
  select payload from public.cut_guides where id = tok
$$;
revoke all on function public.read_cut_guide(uuid) from public;
grant execute on function public.read_cut_guide(uuid) to anon, authenticated;

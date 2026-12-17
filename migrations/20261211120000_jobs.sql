-- Parts, quotes, documents, picture jobs, and approvals for one shop.
-- The customer link is a function keyed by an unguessable token. Anon has no table grant.

create table public.parts (
  id bigint generated always as identity primary key,
  business_id bigint not null references public.businesses(id) on delete cascade,
  project_id bigint not null references public.projects(id) on delete cascade,
  label text not null,
  length_in numeric not null,
  width_in numeric not null,
  qty integer not null check (qty > 0),
  grain boolean not null default false,
  band_long integer not null default 0 check (band_long between 0 and 2),
  band_short integer not null default 0 check (band_short between 0 and 2)
);

create index parts_project_idx on public.parts (project_id);

create table public.documents (
  id bigint generated always as identity primary key,
  business_id bigint not null references public.businesses(id) on delete cascade,
  project_id bigint not null references public.projects(id) on delete cascade,
  kind text not null check (kind in ('plan', 'render', 'price')),
  title text not null
);

create index documents_project_idx on public.documents (project_id);

create table public.quotes (
  id bigint generated always as identity primary key,
  business_id bigint not null references public.businesses(id) on delete cascade,
  project_id bigint not null references public.projects(id) on delete cascade,
  token text not null unique,
  status text not null default 'sent' check (status in ('sent', 'accepted', 'declined')),
  snapshot jsonb not null,
  signer text not null default ''
);

create index quotes_project_idx on public.quotes (project_id);

create table public.picture_jobs (
  id bigint generated always as identity primary key,
  business_id bigint not null references public.businesses(id) on delete cascade,
  project_id bigint not null references public.projects(id) on delete cascade,
  status text not null check (status in ('queued', 'done')),
  picture text not null default ''
);

create index picture_jobs_project_idx on public.picture_jobs (project_id);

create table public.approvals (
  id bigint generated always as identity primary key,
  business_id bigint not null references public.businesses(id) on delete cascade,
  project_id bigint not null references public.projects(id) on delete cascade,
  action text not null,
  detail text not null,
  status text not null check (status in ('pending', 'approved', 'declined'))
);

create index approvals_project_idx on public.approvals (project_id);

alter table public.parts enable row level security;
alter table public.documents enable row level security;
alter table public.quotes enable row level security;
alter table public.picture_jobs enable row level security;
alter table public.approvals enable row level security;

create policy parts_all on public.parts for all to authenticated
  using (public.is_shop_member(business_id))
  with check (public.is_shop_member(business_id));
create policy documents_all on public.documents for all to authenticated
  using (public.is_shop_member(business_id))
  with check (public.is_shop_member(business_id));
create policy quotes_all on public.quotes for all to authenticated
  using (public.is_shop_member(business_id))
  with check (public.is_shop_member(business_id));
create policy picture_jobs_all on public.picture_jobs for all to authenticated
  using (public.is_shop_member(business_id))
  with check (public.is_shop_member(business_id));
create policy approvals_all on public.approvals for all to authenticated
  using (public.is_shop_member(business_id))
  with check (public.is_shop_member(business_id));

grant select, insert, update, delete on public.parts to authenticated;
grant select, insert, update, delete on public.documents to authenticated;
grant select, insert, update, delete on public.quotes to authenticated;
grant select, insert, update, delete on public.picture_jobs to authenticated;
grant select, insert, update, delete on public.approvals to authenticated;
grant usage, select on all sequences in schema public to authenticated;

-- Returns the customer view for one token. No costs, no other quotes.
create or replace function public.customer_quote(tok text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'status', status,
    'signer', signer,
    'snapshot', snapshot
  )
  from public.quotes
  where token = tok;
$$;

create or replace function public.respond_quote(tok text, decision text, signer text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  next_status text;
begin
  if decision not in ('accepted', 'declined') then
    raise exception 'decision must be accepted or declined';
  end if;
  if decision = 'accepted' and length(trim(signer)) = 0 then
    raise exception 'a name is required to accept';
  end if;
  next_status := decision;
  update public.quotes
    set status = next_status,
        signer = case when decision = 'accepted' then trim(signer) else signer end
    where token = tok
      and status = 'sent';
  return public.customer_quote(tok);
end;
$$;

revoke all on function public.customer_quote(text) from public;
revoke all on function public.respond_quote(text, text, text) from public;
grant execute on function public.customer_quote(text) to anon, authenticated;
grant execute on function public.respond_quote(text, text, text) to anon, authenticated;

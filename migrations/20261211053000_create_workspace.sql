-- Shop, membership, clients, and projects. Settings layers are jsonb values plus a lock list.
-- Sign-up is off. A signed-in member sees only businesses they own or belong to.

create table public.businesses (
  id bigint generated always as identity primary key,
  owner_id text not null default auth.uid() references auth."user"(id) on delete cascade,
  name text not null,
  settings jsonb not null default '{}'::jsonb,
  locks text[] not null default '{}',
  created_at timestamptz not null default now()
);

create index businesses_owner_idx on public.businesses (owner_id);

create table public.memberships (
  business_id bigint not null references public.businesses(id) on delete cascade,
  user_id text not null default auth.uid() references auth."user"(id) on delete cascade,
  role text not null check (role in ('owner', 'member')),
  primary key (business_id, user_id)
);

create index memberships_user_idx on public.memberships (user_id);

create table public.clients (
  id bigint generated always as identity primary key,
  business_id bigint not null references public.businesses(id) on delete cascade,
  name text not null,
  settings jsonb not null default '{}'::jsonb,
  locks text[] not null default '{}',
  created_at timestamptz not null default now()
);

create index clients_business_idx on public.clients (business_id);

create table public.projects (
  id bigint generated always as identity primary key,
  business_id bigint not null references public.businesses(id) on delete cascade,
  client_id bigint not null references public.clients(id) on delete cascade,
  name text not null,
  settings jsonb not null default '{}'::jsonb,
  locks text[] not null default '{}',
  created_at timestamptz not null default now()
);

create index projects_business_idx on public.projects (business_id);
create index projects_client_idx on public.projects (client_id);

alter table public.businesses enable row level security;
alter table public.memberships enable row level security;
alter table public.clients enable row level security;
alter table public.projects enable row level security;

create policy businesses_select on public.businesses for select to authenticated
  using (
    owner_id = (select auth.uid())
    or exists (
      select 1 from public.memberships
      where business_id = businesses.id and user_id = (select auth.uid())
    )
  );
create policy businesses_insert on public.businesses for insert to authenticated
  with check (owner_id = (select auth.uid()));
create policy businesses_update on public.businesses for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));
create policy businesses_delete on public.businesses for delete to authenticated
  using (owner_id = (select auth.uid()));

create policy memberships_select on public.memberships for select to authenticated
  using (
    user_id = (select auth.uid())
    or business_id in (select id from public.businesses where owner_id = (select auth.uid()))
  );
create policy memberships_insert on public.memberships for insert to authenticated
  with check (
    business_id in (select id from public.businesses where owner_id = (select auth.uid()))
  );
create policy memberships_update on public.memberships for update to authenticated
  using (business_id in (select id from public.businesses where owner_id = (select auth.uid())))
  with check (business_id in (select id from public.businesses where owner_id = (select auth.uid())));
create policy memberships_delete on public.memberships for delete to authenticated
  using (business_id in (select id from public.businesses where owner_id = (select auth.uid())));

create policy clients_select on public.clients for select to authenticated
  using (business_id in (select id from public.businesses));
create policy clients_insert on public.clients for insert to authenticated
  with check (business_id in (select id from public.businesses));
create policy clients_update on public.clients for update to authenticated
  using (business_id in (select id from public.businesses))
  with check (business_id in (select id from public.businesses));
create policy clients_delete on public.clients for delete to authenticated
  using (business_id in (select id from public.businesses));

create policy projects_select on public.projects for select to authenticated
  using (business_id in (select id from public.businesses));
create policy projects_insert on public.projects for insert to authenticated
  with check (
    business_id in (select id from public.businesses)
    and exists (
      select 1 from public.clients
      where id = client_id and business_id = projects.business_id
    )
  );
create policy projects_update on public.projects for update to authenticated
  using (business_id in (select id from public.businesses))
  with check (
    business_id in (select id from public.businesses)
    and exists (
      select 1 from public.clients
      where id = client_id and business_id = projects.business_id
    )
  );
create policy projects_delete on public.projects for delete to authenticated
  using (business_id in (select id from public.businesses));

grant select, insert, update, delete on public.businesses to authenticated;
grant select, insert, update, delete on public.memberships to authenticated;
grant select, insert, update, delete on public.clients to authenticated;
grant select, insert, update, delete on public.projects to authenticated;
grant usage, select on all sequences in schema public to authenticated;

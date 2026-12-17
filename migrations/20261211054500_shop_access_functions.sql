-- Membership checks run as the table owner so a policy on one table can read the other
-- without the two policies calling each other.

create or replace function public.owns_business(bid bigint)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.businesses
    where id = bid and owner_id = (select auth.uid())
  );
$$;

create or replace function public.is_shop_member(bid bigint)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.owns_business(bid)
    or exists (
      select 1 from public.memberships
      where business_id = bid and user_id = (select auth.uid())
    );
$$;

revoke all on function public.owns_business(bigint) from public;
revoke all on function public.is_shop_member(bigint) from public;
grant execute on function public.owns_business(bigint) to authenticated;
grant execute on function public.is_shop_member(bigint) to authenticated;

drop policy businesses_select on public.businesses;
drop policy businesses_update on public.businesses;
drop policy businesses_delete on public.businesses;
drop policy memberships_select on public.memberships;
drop policy memberships_insert on public.memberships;
drop policy memberships_update on public.memberships;
drop policy memberships_delete on public.memberships;
drop policy clients_select on public.clients;
drop policy clients_insert on public.clients;
drop policy clients_update on public.clients;
drop policy clients_delete on public.clients;
drop policy projects_select on public.projects;
drop policy projects_insert on public.projects;
drop policy projects_update on public.projects;
drop policy projects_delete on public.projects;

create policy businesses_select on public.businesses for select to authenticated
  using (public.is_shop_member(id));
create policy businesses_update on public.businesses for update to authenticated
  using (public.owns_business(id))
  with check (public.owns_business(id) and owner_id = (select auth.uid()));
create policy businesses_delete on public.businesses for delete to authenticated
  using (public.owns_business(id));

create policy memberships_select on public.memberships for select to authenticated
  using (user_id = (select auth.uid()) or public.owns_business(business_id));
create policy memberships_insert on public.memberships for insert to authenticated
  with check (public.owns_business(business_id));
create policy memberships_update on public.memberships for update to authenticated
  using (public.owns_business(business_id))
  with check (public.owns_business(business_id));
create policy memberships_delete on public.memberships for delete to authenticated
  using (public.owns_business(business_id));

create policy clients_select on public.clients for select to authenticated
  using (public.is_shop_member(business_id));
create policy clients_insert on public.clients for insert to authenticated
  with check (public.is_shop_member(business_id));
create policy clients_update on public.clients for update to authenticated
  using (public.is_shop_member(business_id))
  with check (public.is_shop_member(business_id));
create policy clients_delete on public.clients for delete to authenticated
  using (public.is_shop_member(business_id));

create policy projects_select on public.projects for select to authenticated
  using (public.is_shop_member(business_id));
create policy projects_insert on public.projects for insert to authenticated
  with check (
    public.is_shop_member(business_id)
    and exists (
      select 1 from public.clients
      where id = client_id and business_id = projects.business_id
    )
  );
create policy projects_update on public.projects for update to authenticated
  using (public.is_shop_member(business_id))
  with check (
    public.is_shop_member(business_id)
    and exists (
      select 1 from public.clients
      where id = client_id and business_id = projects.business_id
    )
  );
create policy projects_delete on public.projects for delete to authenticated
  using (public.is_shop_member(business_id));

-- An owner must see a shop in the same request that creates it (insert ... returning).
-- is_shop_member() looks the shop up in a separate query, which cannot see the row
-- being inserted, so the first shop of a new account was refused. Comparing the
-- row's own owner_id needs no lookup.
drop policy businesses_select on public.businesses;
create policy businesses_select on public.businesses for select to authenticated
  using (owner_id = (select auth.uid()) or public.is_shop_member(id));

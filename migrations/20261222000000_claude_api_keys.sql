-- Cabinet Studio API keys, for Claude apps that connect with a header instead of signing in (Claude Code, Claude
-- Desktop). A key is a connector grant like any other, with one long-lived token of kind 'key'. Revoking it, the
-- proposals it makes and the audit all work as for a signed-in connector. Only the key's hash is stored.

alter table public.mcp_tokens drop constraint mcp_tokens_kind_check;
alter table public.mcp_tokens add constraint mcp_tokens_kind_check check (kind in ('access', 'refresh', 'key'));

-- Order both OAuth and API key grants against membership removal. If deletion wins,
-- the locking read finds no row. Otherwise ai_forget_member sees the committed grant.
-- Owners can have access through businesses alone, without a memberships row.
create function public.mcp_lock_membership() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.memberships
    where business_id = new.business_id and user_id = new.user_id for key share;
  if not found then
    perform 1 from public.businesses where id = new.business_id and owner_id = new.user_id for share;
    if not found then raise exception 'not allowed'; end if;
  end if;
  return new;
end $$;
revoke all on function public.mcp_lock_membership() from public, anon, authenticated;
create trigger mcp_lock_membership before insert on public.mcp_grants
  for each row execute function public.mcp_lock_membership();

create function public.api_key_create(p_user text, p_shop bigint, p_name text, p_write boolean, p_hash text,
  p_last4 text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  client text := 'key_' || replace(gen_random_uuid()::text, '-', '');
  scope text := case when p_write then 'shop:read shop:write' else 'shop:read' end;
  g uuid;
begin
  perform public.ai_act_as(p_user);
  if not public.is_shop_member(p_shop) then raise exception 'not allowed'; end if;
  -- The limit spans all shops. Count only after any previous issuance for this person commits.
  perform pg_advisory_xact_lock(hashtextextended('studio:api-key:' || p_user, 0));
  if (select count(*) from public.mcp_grants gr where gr.user_id = p_user and gr.revoked_at is null
      and gr.client_id like 'key\_%') >= 20 then
    raise exception 'too many keys';
  end if;
  insert into public.mcp_clients (client_id, name, redirect_uris)
    values (client, coalesce(nullif(left(trim(p_name), 100), ''), 'Claude') || ' (key …' || left(p_last4, 4) || ')',
      '[]'::jsonb);
  insert into public.mcp_grants (client_id, user_id, business_id, scope) values (client, p_user, p_shop, scope)
    returning id into g;
  insert into public.mcp_tokens (token_hash, grant_id, kind, family, expires_at)
    values (p_hash, g, 'key', gen_random_uuid(), now() + interval '1 year');
  insert into public.ai_audit (business_id, user_id, kind, detail) values (p_shop, p_user, 'connector.key_created',
    jsonb_build_object('scope', scope));
  return g;
end $$;

-- Access tokens and API keys both open the MCP endpoint. Refresh tokens never do.
create or replace function public.mcp_token_grant(p_hash text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('grant', g.id, 'user', g.user_id, 'shop', g.business_id, 'scope', g.scope,
      'client', c.name)
  from public.mcp_tokens t join public.mcp_grants g on g.id = t.grant_id
    join public.mcp_clients c on c.client_id = g.client_id
  where t.token_hash = p_hash and t.kind in ('access', 'key') and t.revoked_at is null and t.expires_at > now()
    and g.revoked_at is null
$$;

-- The list in Connect to Claude: signed-in apps and API keys, with when a key stops working.
create or replace function public.my_connectors() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'client', c.name, 'shop', b.name, 'shopId', b.id,
      'scope', g.scope, 'createdAt', g.created_at, 'key', g.client_id like 'key\_%',
      'expiresAt', (select max(t.expires_at) from public.mcp_tokens t where t.grant_id = g.id and t.kind = 'key'))
      order by g.created_at desc), '[]'::jsonb)
  from public.mcp_grants g join public.mcp_clients c on c.client_id = g.client_id
    join public.businesses b on b.id = g.business_id
  where g.user_id = auth.uid() and g.revoked_at is null
$$;

revoke all on function public.api_key_create(text, bigint, text, boolean, text, text) from public, anon, authenticated;
grant execute on function public.api_key_create(text, bigint, text, boolean, text, text) to service_role;

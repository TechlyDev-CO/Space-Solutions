-- AI gateway (shop connections, usage caps, audit) and the live Claude connector (OAuth grants, proposals).
-- The server calls the ai_* and mcp_* functions as service_role, passing the person's id. Each function acts as that
-- person (auth.uid() reads request.jwt.claims) and applies the same rules as row-level security, because
-- service_role bypasses RLS and cannot switch to authenticated.

create table public.ai_shop_connections (
  business_id bigint primary key references public.businesses on delete cascade,
  provider text not null check (provider in ('anthropic','openai','google','openrouter')),
  model text not null check (length(model) between 1 and 200),
  label text not null default '',
  last4 text not null default '',
  secret jsonb not null,
  monthly_limit integer not null default 500 check (monthly_limit between 1 and 1000000),
  updated_by text references auth."user" on delete set null,
  updated_at timestamptz not null default now()
);

create table public.ai_usage (
  business_id bigint references public.businesses on delete cascade,
  month date not null,
  requests integer not null default 0,
  input_tokens bigint not null default 0,
  output_tokens bigint not null default 0,
  primary key (business_id, month)
);

create table public.ai_audit (
  id bigint generated always as identity primary key,
  business_id bigint not null references public.businesses on delete cascade,
  user_id text references auth."user" on delete set null,
  kind text not null,
  detail jsonb not null default '{}',
  at timestamptz not null default now()
);
create index ai_audit_recent on public.ai_audit (business_id, id desc);

create table public.mcp_clients (
  client_id text primary key,
  name text not null default 'Unnamed app' check (length(name) <= 200),
  redirect_uris jsonb not null,
  created_at timestamptz not null default now()
);

create table public.mcp_requests (
  id uuid primary key default gen_random_uuid(),
  client_id text not null references public.mcp_clients on delete cascade,
  redirect_uri text not null,
  challenge text not null,
  scope text not null,
  state text,
  expires_at timestamptz not null default now() + interval '10 minutes',
  used_at timestamptz
);

create table public.mcp_grants (
  id uuid primary key default gen_random_uuid(),
  client_id text not null references public.mcp_clients on delete cascade,
  user_id text not null references auth."user" on delete cascade,
  business_id bigint not null references public.businesses on delete cascade,
  scope text not null,
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);

create table public.mcp_codes (
  code_hash text primary key,
  grant_id uuid not null references public.mcp_grants on delete cascade,
  redirect_uri text not null,
  challenge text not null,
  expires_at timestamptz not null default now() + interval '5 minutes',
  used_at timestamptz
);

create table public.mcp_tokens (
  token_hash text primary key,
  grant_id uuid not null references public.mcp_grants on delete cascade,
  kind text not null check (kind in ('access','refresh')),
  family uuid not null,
  expires_at timestamptz not null,
  used_at timestamptz,
  revoked_at timestamptz
);
create index mcp_tokens_family on public.mcp_tokens (family);
create index mcp_tokens_grant on public.mcp_tokens (grant_id);

create table public.ai_proposals (
  id uuid primary key default gen_random_uuid(),
  business_id bigint not null references public.businesses on delete cascade,
  project_id bigint references public.projects on delete cascade,
  user_id text not null references auth."user" on delete cascade,
  grant_id uuid references public.mcp_grants on delete set null,
  command text not null,
  args jsonb not null default '{}',
  summary text not null default '',
  status text not null default 'pending' check (status in ('pending','approved','declined')),
  created_at timestamptz not null default now(),
  decided_at timestamptz
);
create index ai_proposals_pending on public.ai_proposals (user_id, business_id) where status = 'pending';

alter table public.ai_shop_connections enable row level security;
alter table public.ai_usage enable row level security;
alter table public.ai_audit enable row level security;
alter table public.mcp_clients enable row level security;
alter table public.mcp_requests enable row level security;
alter table public.mcp_grants enable row level security;
alter table public.mcp_codes enable row level security;
alter table public.mcp_tokens enable row level security;
alter table public.ai_proposals enable row level security;

revoke all on public.ai_shop_connections, public.ai_usage, public.ai_audit, public.mcp_clients, public.mcp_requests,
  public.mcp_grants, public.mcp_codes, public.mcp_tokens, public.ai_proposals from public, anon, authenticated;
grant select, insert, update, delete on public.ai_shop_connections, public.ai_usage, public.ai_audit,
  public.mcp_clients, public.mcp_requests, public.mcp_grants, public.mcp_codes, public.mcp_tokens,
  public.ai_proposals to service_role;
-- A person reads only their own proposals, in shops they belong to. Changes go through decide_proposal.
grant select on public.ai_proposals to authenticated;
create policy own_proposals on public.ai_proposals for select to authenticated
  using (user_id = (select auth.uid()) and public.is_shop_member(business_id));

-- Act as one person for the rest of this transaction: auth.uid() then returns p_user.
create function public.ai_act_as(p_user text) returns void language plpgsql set search_path = '' as $$
begin
  if p_user is null or p_user = '' then raise exception 'not signed in'; end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', p_user, 'role', 'authenticated')::text, true);
end $$;

create function public.ai_whoami() returns text language sql stable set search_path = '' as $$
  select auth.uid()
$$;

create function public.ai_month() returns date language sql stable set search_path = '' as $$
  select date_trunc('month', now() at time zone 'utc')::date
$$;

create function public.ai_context(p_user text, p_shop bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  member boolean;
begin
  perform public.ai_act_as(p_user);
  member := public.is_shop_member(p_shop);
  if not member then
    return jsonb_build_object('member', false, 'manager', false, 'connection', null, 'usage', null);
  end if;
  return jsonb_build_object(
    'member', true,
    'manager', public.shop_manager(p_shop),
    'connection', (select jsonb_build_object('provider', c.provider, 'model', c.model, 'label', c.label,
        'last4', c.last4, 'monthlyLimit', c.monthly_limit, 'updatedAt', c.updated_at)
      from public.ai_shop_connections c where c.business_id = p_shop),
    'usage', jsonb_build_object('month', public.ai_month(),
      'requests', coalesce((select u.requests from public.ai_usage u
        where u.business_id = p_shop and u.month = public.ai_month()), 0)));
end $$;

create function public.ai_secret(p_user text, p_shop bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform public.ai_act_as(p_user);
  if not public.is_shop_member(p_shop) then return null; end if;
  return (select jsonb_build_object('provider', c.provider, 'model', c.model, 'secret', c.secret,
      'monthlyLimit', c.monthly_limit,
      'requests', coalesce((select u.requests from public.ai_usage u
        where u.business_id = p_shop and u.month = public.ai_month()), 0))
    from public.ai_shop_connections c where c.business_id = p_shop);
end $$;

create function public.ai_set_connection(p_user text, p_shop bigint, p_provider text, p_model text, p_label text,
  p_last4 text, p_secret jsonb, p_limit integer) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.ai_act_as(p_user);
  if not public.shop_manager(p_shop) then raise exception 'not allowed'; end if;
  insert into public.ai_shop_connections as c
    (business_id, provider, model, label, last4, secret, monthly_limit, updated_by, updated_at)
  values (p_shop, p_provider, p_model, coalesce(p_label, ''), coalesce(p_last4, ''), p_secret,
    coalesce(p_limit, 500), p_user, now())
  on conflict (business_id) do update set provider = excluded.provider, model = excluded.model,
    label = excluded.label, last4 = excluded.last4, secret = excluded.secret,
    monthly_limit = excluded.monthly_limit, updated_by = excluded.updated_by, updated_at = now();
  insert into public.ai_audit (business_id, user_id, kind, detail) values (p_shop, p_user, 'connection.set',
    jsonb_build_object('provider', p_provider, 'model', p_model, 'last4', p_last4, 'monthlyLimit', p_limit));
end $$;

create function public.ai_clear_connection(p_user text, p_shop bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.ai_act_as(p_user);
  if not public.shop_manager(p_shop) then raise exception 'not allowed'; end if;
  delete from public.ai_shop_connections where business_id = p_shop;
  insert into public.ai_audit (business_id, user_id, kind) values (p_shop, p_user, 'connection.clear');
end $$;

-- Counts one finished gateway call. Run after the provider answered, so a failed call costs nothing.
create function public.ai_count(p_user text, p_shop bigint, p_input bigint, p_output bigint, p_detail jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  used integer;
  cap integer;
begin
  perform public.ai_act_as(p_user);
  if not public.is_shop_member(p_shop) then raise exception 'not allowed'; end if;
  insert into public.ai_usage as u (business_id, month, requests, input_tokens, output_tokens)
  values (p_shop, public.ai_month(), 1, greatest(coalesce(p_input, 0), 0), greatest(coalesce(p_output, 0), 0))
  on conflict (business_id, month) do update set requests = u.requests + 1,
    input_tokens = u.input_tokens + excluded.input_tokens, output_tokens = u.output_tokens + excluded.output_tokens
  returning requests into used;
  select monthly_limit into cap from public.ai_shop_connections where business_id = p_shop;
  insert into public.ai_audit (business_id, user_id, kind, detail) values (p_shop, p_user, 'chat',
    coalesce(p_detail, '{}') || jsonb_build_object('input', p_input, 'output', p_output));
  return jsonb_build_object('requests', used, 'limit', cap, 'over', cap is not null and used >= cap);
end $$;

create function public.ai_audit_list(p_user text, p_shop bigint, p_limit integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform public.ai_act_as(p_user);
  if not public.shop_manager(p_shop) then raise exception 'not allowed'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('at', a.at, 'kind', a.kind, 'detail', a.detail,
      'who', coalesce(nullif(u.name, ''), 'Someone')) order by a.id desc)
    from (select * from public.ai_audit where business_id = p_shop order by id desc
      limit least(greatest(coalesce(p_limit, 50), 1), 200)) a
    left join auth."user" u on u.id = a.user_id), '[]'::jsonb);
end $$;

-- What the connector sees: the shop's catalog and the jobs this person can open, with their pieces.
create function public.mcp_snapshot(p_user text, p_shop bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform public.ai_act_as(p_user);
  if not public.is_shop_member(p_shop) then raise exception 'not allowed'; end if;
  return jsonb_build_object(
    'shop', (select jsonb_build_object('id', b.id, 'name', b.name) from public.businesses b where b.id = p_shop),
    'catalog', coalesce((select b.catalog from public.businesses b where b.id = p_shop), '{}'::jsonb),
    'projects', coalesce((select jsonb_agg(jsonb_build_object(
        'id', p.id, 'name', p.name, 'customer', coalesce(c.name, ''),
        'parts', coalesce((select jsonb_agg(jsonb_build_object(
            'id', coalesce(x.piece_key, 'legacy-' || x.id), 'label', x.label, 'lengthIn', x.length_in,
            'widthIn', x.width_in, 'qty', x.qty, 'grain', x.grain, 'bandLong', x.band_long,
            'bandShort', x.band_short) order by x.id)
          from public.parts x where x.project_id = p.id and x.business_id = p.business_id), '[]'::jsonb))
        order by p.id)
      from public.projects p left join public.clients c on c.id = p.client_id
      where p.business_id = p_shop
        and ((p.created_by = auth.uid() and public.is_shop_member(p.business_id)) or public.project_access(p.id))),
      '[]'::jsonb));
end $$;

-- Turns a consent into a grant. The request must be live and unused, and the person a member of the shop.
create function public.mcp_grant(p_user text, p_request uuid, p_shop bigint, p_write boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  r public.mcp_requests;
  g uuid;
  granted text;
begin
  perform public.ai_act_as(p_user);
  if not public.is_shop_member(p_shop) then raise exception 'not allowed'; end if;
  update public.mcp_requests set used_at = now()
    where id = p_request and used_at is null and expires_at > now() returning * into r;
  if r.id is null then raise exception 'request expired'; end if;
  granted := case when p_write and position('shop:write' in r.scope) > 0 then 'shop:read shop:write' else 'shop:read' end;
  insert into public.mcp_grants (client_id, user_id, business_id, scope)
    values (r.client_id, p_user, p_shop, granted) returning id into g;
  insert into public.ai_audit (business_id, user_id, kind, detail) values (p_shop, p_user, 'connector.granted',
    jsonb_build_object('client', (select name from public.mcp_clients where client_id = r.client_id), 'scope', granted));
  return jsonb_build_object('grant', g, 'redirectUri', r.redirect_uri, 'challenge', r.challenge, 'state', r.state,
    'scope', granted);
end $$;

-- Rotates a refresh token. Using one twice revokes its whole family: someone else may hold a copy.
create function public.mcp_rotate(p_hash text, p_access text, p_refresh text, p_access_until timestamptz,
  p_refresh_until timestamptz) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  t public.mcp_tokens;
  g public.mcp_grants;
begin
  select * into t from public.mcp_tokens where token_hash = p_hash and kind = 'refresh' for update;
  if t.token_hash is null then return jsonb_build_object('error', 'invalid'); end if;
  if t.used_at is not null then
    update public.mcp_tokens set revoked_at = now() where family = t.family and revoked_at is null;
    return jsonb_build_object('error', 'reused');
  end if;
  select * into g from public.mcp_grants where id = t.grant_id;
  if t.revoked_at is not null or t.expires_at <= now() or g.revoked_at is not null then
    return jsonb_build_object('error', 'invalid');
  end if;
  update public.mcp_tokens set used_at = now() where token_hash = p_hash;
  insert into public.mcp_tokens (token_hash, grant_id, kind, family, expires_at) values
    (p_access, t.grant_id, 'access', t.family, p_access_until),
    (p_refresh, t.grant_id, 'refresh', t.family, p_refresh_until);
  return jsonb_build_object('grant', g.id, 'scope', g.scope);
end $$;

-- The live grant behind an access token, or null.
create function public.mcp_token_grant(p_hash text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('grant', g.id, 'user', g.user_id, 'shop', g.business_id, 'scope', g.scope,
      'client', c.name)
  from public.mcp_tokens t join public.mcp_grants g on g.id = t.grant_id
    join public.mcp_clients c on c.client_id = g.client_id
  where t.token_hash = p_hash and t.kind = 'access' and t.revoked_at is null and t.expires_at > now()
    and g.revoked_at is null
$$;

-- A change from Claude waits here until the person approves it in the app.
create function public.mcp_propose(p_grant uuid, p_project bigint, p_command text, p_args jsonb, p_summary text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  g public.mcp_grants;
  id uuid;
begin
  select * into g from public.mcp_grants where mcp_grants.id = p_grant and revoked_at is null;
  if g.id is null then raise exception 'not allowed'; end if;
  if position('shop:write' in g.scope) = 0 then raise exception 'read only'; end if;
  perform public.ai_act_as(g.user_id);
  if not public.is_shop_member(g.business_id) then raise exception 'not allowed'; end if;
  if p_project is not null and not exists (select from public.projects p
      where p.id = p_project and p.business_id = g.business_id and public.project_access(p.id)) then
    raise exception 'not allowed';
  end if;
  if (select count(*) from public.ai_proposals where user_id = g.user_id and status = 'pending') >= 50 then
    raise exception 'too many waiting';
  end if;
  insert into public.ai_proposals (business_id, project_id, user_id, grant_id, command, args, summary)
    values (g.business_id, p_project, g.user_id, g.id, p_command, coalesce(p_args, '{}'), left(coalesce(p_summary, ''), 500))
    returning ai_proposals.id into id;
  insert into public.ai_audit (business_id, user_id, kind, detail) values (g.business_id, g.user_id, 'connector.proposal',
    jsonb_build_object('command', p_command, 'project', p_project));
  return id;
end $$;

create function public.my_proposals(p_shop bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'projectId', p.project_id, 'command', p.command,
      'args', p.args, 'summary', p.summary, 'createdAt', p.created_at, 'from', coalesce(c.name, 'Claude'))
      order by p.created_at), '[]'::jsonb)
  from public.ai_proposals p left join public.mcp_grants g on g.id = p.grant_id
    left join public.mcp_clients c on c.client_id = g.client_id
  where p.user_id = auth.uid() and p.business_id = p_shop and p.status = 'pending'
    and public.is_shop_member(p_shop)
$$;

create function public.decide_proposal(p_id uuid, p_approved boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  shop bigint;
begin
  update public.ai_proposals set status = case when p_approved then 'approved' else 'declined' end, decided_at = now()
    where id = p_id and user_id = auth.uid() and status = 'pending' returning business_id into shop;
  if shop is null then return false; end if;
  insert into public.ai_audit (business_id, user_id, kind, detail) values (shop, auth.uid(),
    case when p_approved then 'proposal.approved' else 'proposal.declined' end, jsonb_build_object('proposal', p_id));
  return true;
end $$;

create function public.my_connectors() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'client', c.name, 'shop', b.name, 'shopId', b.id,
      'scope', g.scope, 'createdAt', g.created_at) order by g.created_at desc), '[]'::jsonb)
  from public.mcp_grants g join public.mcp_clients c on c.client_id = g.client_id
    join public.businesses b on b.id = g.business_id
  where g.user_id = auth.uid() and g.revoked_at is null
$$;

create function public.revoke_connector(p_grant uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  shop bigint;
begin
  update public.mcp_grants set revoked_at = now() where id = p_grant and user_id = auth.uid() and revoked_at is null
    returning business_id into shop;
  if shop is null then return false; end if;
  update public.mcp_tokens set revoked_at = now() where grant_id = p_grant and revoked_at is null;
  update public.ai_proposals set status = 'declined', decided_at = now() where grant_id = p_grant and status = 'pending';
  insert into public.ai_audit (business_id, user_id, kind, detail) values (shop, auth.uid(), 'connector.revoked',
    jsonb_build_object('grant', p_grant));
  return true;
end $$;

-- Someone who leaves a shop loses the connector grants and shop proposals tied to it.
create function public.ai_forget_member() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.mcp_grants set revoked_at = now()
    where user_id = old.user_id and business_id = old.business_id and revoked_at is null;
  update public.mcp_tokens set revoked_at = now() where revoked_at is null and grant_id in
    (select id from public.mcp_grants where user_id = old.user_id and business_id = old.business_id);
  delete from public.ai_proposals where user_id = old.user_id and business_id = old.business_id and status = 'pending';
  return old;
end $$;
create trigger ai_forget_member after delete on public.memberships
  for each row execute function public.ai_forget_member();

revoke all on function public.ai_act_as(text), public.ai_whoami(), public.ai_month(),
  public.ai_context(text, bigint), public.ai_secret(text, bigint),
  public.ai_set_connection(text, bigint, text, text, text, text, jsonb, integer),
  public.ai_clear_connection(text, bigint), public.ai_count(text, bigint, bigint, bigint, jsonb),
  public.ai_audit_list(text, bigint, integer), public.mcp_snapshot(text, bigint),
  public.mcp_grant(text, uuid, bigint, boolean),
  public.mcp_rotate(text, text, text, timestamptz, timestamptz), public.mcp_token_grant(text),
  public.mcp_propose(uuid, bigint, text, jsonb, text), public.my_proposals(bigint),
  public.decide_proposal(uuid, boolean), public.my_connectors(), public.revoke_connector(uuid),
  public.ai_forget_member()
  from public, anon, authenticated;
grant execute on function public.ai_whoami(), public.my_proposals(bigint), public.decide_proposal(uuid, boolean),
  public.my_connectors(), public.revoke_connector(uuid) to authenticated;
grant execute on function public.ai_month(), public.ai_context(text, bigint), public.ai_secret(text, bigint),
  public.ai_set_connection(text, bigint, text, text, text, text, jsonb, integer),
  public.ai_clear_connection(text, bigint), public.ai_count(text, bigint, bigint, bigint, jsonb),
  public.ai_audit_list(text, bigint, integer), public.mcp_snapshot(text, bigint),
  public.mcp_grant(text, uuid, bigint, boolean),
  public.mcp_rotate(text, text, text, timestamptz, timestamptz), public.mcp_token_grant(text),
  public.mcp_propose(uuid, bigint, text, jsonb, text) to service_role;

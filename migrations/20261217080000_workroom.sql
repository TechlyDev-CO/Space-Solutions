-- Only the functions below can access handoffs. An assignee does not join the shop.
create table public.work_items (
  id uuid primary key default gen_random_uuid(),
  project_id bigint not null references public.projects(id) on delete cascade,
  title text not null check (length(title) between 1 and 120),
  brief text not null check (length(brief) <= 1500),
  kind text not null check (kind in ('design','render','plan','build','install','other')),
  due date,
  assignee text references auth."user"(id) on delete set null,
  scene jsonb,
  created_at timestamptz not null default now(),
  state text not null default 'queued' check (state in ('queued','working','done')),
  taken_by text references auth."user"(id) on delete set null,
  ticket uuid,
  result text not null default '' check (length(result) <= 500),
  document_id bigint references public.documents(id) on delete set null
);
create index work_project on public.work_items(project_id);
create index work_assignee on public.work_items(assignee);
alter table public.work_items enable row level security;
revoke all on public.work_items from public, anon, authenticated;

-- Auth retirement must release a live claim without deleting project history.
create function public.retire_work_claim() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.state='working' and new.taken_by is null then
    new.state:='queued';
    new.ticket:=null;
  end if;
  return new;
end $$;
revoke all on function public.retire_work_claim() from public,anon,authenticated;
create trigger retire_work_claim before update of taken_by on public.work_items
  for each row execute function public.retire_work_claim();

create function public.request_work(pid bigint, task_kind text, heading text, instructions text,
  deadline date, recipient text, drawing jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare new_id uuid;
begin
  if not exists (select from public.projects p where p.id=pid and public.is_shop_member(p.business_id)) then
    raise exception 'Project unavailable';
  end if;
  if drawing is not null and (task_kind <> 'render' or octet_length(drawing::text)>512000
    or drawing->>'version' is distinct from '1' or drawing->>'units' is distinct from 'in'
    or jsonb_typeof(drawing->'panels') is distinct from 'array'
    or jsonb_array_length(drawing->'panels') not between 1 and 500) then
    raise exception 'Unsupported drawing';
  end if;
  insert into public.work_items(project_id,kind,title,brief,due,assignee,scene)
    values(pid,task_kind,btrim(heading),btrim(instructions),deadline,nullif(btrim(recipient),''),drawing)
    returning id into new_id;
  return new_id;
end $$;

-- The inbox deliberately omits drawing data, contacts, prices and other people's login IDs.
create function public.work_inbox() returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',w.id,'projectId',p.id::text,'project',p.name,'shop',b.name,'shopId',b.id::text,
    'title',w.title,'brief',w.brief,'kind',w.kind,'due',w.due,'state',w.state,
    'result',w.result,'hasScene',w.scene is not null,'member',public.is_shop_member(b.id),
    'assigned',w.assignee is not null,'forMe',coalesce(w.assignee=auth.uid(),false),
    'startedByMe',coalesce(w.taken_by=auth.uid(),false),
    'ticket',case when w.taken_by=auth.uid() then w.ticket end
  ) order by w.due nulls last,w.created_at desc),'[]'::jsonb)
  from public.work_items w join public.projects p on w.project_id=p.id
  join public.businesses b on b.id=p.business_id
  where public.is_shop_member(b.id) or w.assignee=auth.uid()
$$;

create function public.work_scene(item uuid, claim uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select w.scene from public.work_items w join public.projects p on p.id=w.project_id
  where w.id=item and w.state='working' and w.ticket=claim and w.taken_by=auth.uid()
    and (public.is_shop_member(p.business_id) or w.assignee=auth.uid())
$$;

create function public.change_work(item uuid, action text, claim uuid, note text, preview text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare w public.work_items; bid bigint; doc bigint; team boolean;
begin
  select * into w from public.work_items where id=item for update;
  if not found then raise exception 'Task unavailable'; end if;
  select business_id into bid from public.projects where id=w.project_id;
  team := public.is_shop_member(bid);
  if not team and w.assignee is distinct from auth.uid() then raise exception 'Task unavailable'; end if;
  if action='cancel' and team and w.state<>'done' then
    delete from public.work_items where id=item;
  elsif action='take' and w.state='queued' and (w.assignee is null or w.assignee=auth.uid()) then
    update public.work_items set state='working',taken_by=auth.uid(),ticket=gen_random_uuid() where id=item;
  elsif w.state='working' and w.taken_by=auth.uid() and w.ticket=claim and action='release' then
    update public.work_items set state='queued',taken_by=null,ticket=null where id=item;
  elsif w.state='working' and w.taken_by=auth.uid() and w.ticket=claim and action='finish' then
    if w.kind in ('render','plan') then
      if preview is null or length(preview) not between 100 and 400000
        or preview !~ '^data:image/jpeg;base64,/9j/[A-Za-z0-9+/]+=*$' then
        raise exception 'A JPEG preview is required';
      end if;
      insert into public.documents(business_id,project_id,kind,title,image)
        values(bid,w.project_id,w.kind,w.title,preview) returning id into doc;
    end if;
    update public.work_items set state='done',ticket=null,result=btrim(coalesce(note,'')),document_id=doc where id=item;
  else
    raise exception 'Task changed or unavailable';
  end if;
  return true;
end $$;

revoke all on function public.request_work(bigint,text,text,text,date,text,jsonb),public.work_inbox(),
  public.work_scene(uuid,uuid),public.change_work(uuid,text,uuid,text,text) from public,anon;
grant execute on function public.request_work(bigint,text,text,text,date,text,jsonb),public.work_inbox(),
  public.work_scene(uuid,uuid),public.change_work(uuid,text,uuid,text,text) to authenticated;

-- A tab can only replace or revoke the exact publication it saw. NULL means first publication.
create function public.publish_view(pid bigint, expected uuid, replacement uuid, snapshot jsonb)
returns boolean language plpgsql security invoker set search_path = '' as $$
begin
  if (replacement is null) <> (snapshot is null)
    or (replacement is not null and replacement=expected) then raise exception 'Invalid publication'; end if;
  update public.projects set view_token=replacement,presentation=snapshot
    where id=pid and view_token is not distinct from expected;
  return found;
end $$;
revoke all on function public.publish_view(bigint,uuid,uuid,jsonb) from public,anon;
grant execute on function public.publish_view(bigint,uuid,uuid,jsonb) to authenticated;

-- One opt-in discussion for each published snapshot. Replacing the token retires the discussion.
create table public.view_messages (
  id bigint generated always as identity primary key,
  project_id bigint not null references public.projects(id) on delete cascade,
  token uuid not null,
  author text not null check (length(author) between 1 and 60),
  body text not null check (length(body) between 1 and 1000),
  team boolean not null,
  sent_at timestamptz not null default now()
);
create index messages_by_view on public.view_messages(token,id);
alter table public.view_messages enable row level security;
revoke all on public.view_messages from public,anon,authenticated;

create function public.view_thread(tok uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce((select jsonb_agg(jsonb_build_object('author',author,'team',team,'body',body,'sent',sent_at)
    order by id) from public.view_messages where token=tok and project_id=p.id),'[]'::jsonb)
  from public.projects p where p.view_token=tok and p.presentation->'feedback'='true'::jsonb
$$;

create function public.reply_view(tok uuid, sender text, message text, as_team boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
declare p public.projects;
begin
  select * into p from public.projects where view_token=tok and presentation->'feedback'='true'::jsonb for update;
  if not found then raise exception 'Discussion unavailable'; end if;
  if as_team and not public.is_shop_member(p.business_id) then raise exception 'Team access required'; end if;
  if (select count(*) from public.view_messages where token=tok)>=100 then raise exception 'Discussion full'; end if;
  insert into public.view_messages(project_id,token,author,body,team)
    values(p.id,tok,case when as_team then 'Project team' else btrim(sender) end,btrim(message),as_team);
  return true;
end $$;
revoke all on function public.view_thread(uuid),public.reply_view(uuid,text,text,boolean) from public;
grant execute on function public.view_thread(uuid),public.reply_view(uuid,text,text,boolean) to anon,authenticated;

-- Only active conversations whose most recent message came from a guest need a reply.
create function public.awaiting_reply() returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id',p.id::text,'token',p.view_token,'name',p.name,'body',left(last_msg.body,140))
    order by last_msg.id desc),'[]'::jsonb)
  from public.projects p cross join lateral (
    select m.id,m.body,m.team from public.view_messages m
    where m.token=p.view_token and m.project_id=p.id order by m.id desc limit 1
  ) last_msg
  where public.is_shop_member(p.business_id) and p.presentation->'feedback'='true'::jsonb and not last_msg.team
$$;
revoke all on function public.awaiting_reply() from public,anon;
grant execute on function public.awaiting_reply() to authenticated;

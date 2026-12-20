-- Private by default. A shop owns its records. A designer who creates a job
-- keeps access while a member. Only the owner can appoint administrators.
alter table public.memberships drop constraint memberships_role_check;
alter table public.memberships add check (role in ('owner','member','admin'));
alter table public.projects
  add column created_by text default auth.uid() references auth."user"(id) on delete set null,
  add column visibility text not null default 'private' check (visibility in ('private','selected','company')),
  add column access_version bigint not null default 0;
alter table public.cut_guides add column if not exists project_id bigint unique references public.projects(id) on delete cascade;
-- An unbound legacy guide stays inaccessible. Only the trusted publisher can
-- establish its project, never a project editor changing JSON in job_details.
create table public.project_people (
  project_id bigint references public.projects on delete cascade,
  user_id text references auth."user" on delete cascade,
  can_share boolean not null default false,
  primary key(project_id,user_id)
);
create table public.access_events (
  id bigint generated always as identity primary key,
  project_id bigint not null references public.projects on delete cascade,
  actor text default auth.uid(), event text not null, resource text not null,
  happened timestamptz not null default now()
);
create index access_history on public.access_events(project_id,id desc);
alter table public.project_people enable row level security;
alter table public.access_events enable row level security;
revoke all on public.project_people,public.access_events from public,anon,authenticated;

create function public.shop_manager(bid bigint) returns boolean language sql stable security definer set search_path='' as $$
 select public.owns_business(bid) or exists(select from public.memberships m
   where m.business_id=bid and m.user_id=auth.uid() and m.role='admin')
$$;
create function public.project_access(pid bigint, capability text default 'edit')
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from public.projects p
   left join public.project_people a on a.project_id=p.id and a.user_id=auth.uid()
   where p.id=pid and (public.owns_business(p.business_id)
    or (p.visibility<>'private' and public.shop_manager(p.business_id)) or
    (public.is_shop_member(p.business_id) and (p.created_by=auth.uid() or
     (capability in ('edit','share') and (p.visibility='company' or (p.visibility='selected' and a.user_id is not null))
      and (capability='edit' or a.can_share))))))
$$;
revoke all on function public.shop_manager(bigint),public.project_access(bigint,text) from public,anon;
grant execute on function public.shop_manager(bigint),public.project_access(bigint,text) to authenticated;

-- Do not allow direct writes to authorization fields, project ownership or
-- the old publication fields. Restrict destructive parent operations too.
revoke insert,update on public.projects from authenticated;
grant insert (business_id,client_id,name,settings,locks,job_details), update(name,settings,locks,job_details)
  on public.projects to authenticated;
revoke update on public.clients from authenticated;
grant update(name,settings,locks) on public.clients to authenticated;
drop policy clients_delete on public.clients;
create policy clients_delete on public.clients for delete to authenticated using(public.owns_business(business_id));
drop policy projects_select on public.projects;
drop policy projects_update on public.projects;
drop policy projects_delete on public.projects;
create policy projects_select on public.projects for select to authenticated using
 ((created_by=auth.uid() and public.is_shop_member(business_id)) or public.project_access(id));
create policy projects_update on public.projects for update to authenticated
 using (public.project_access(id)) with check(public.project_access(id));
create policy projects_delete on public.projects for delete to authenticated using(public.project_access(id,'manage'));
do $$
declare t text;
begin
 foreach t in array array['parts','documents','quotes','picture_jobs','approvals'] loop
  execute format('drop policy %I on public.%I',t||'_all',t);
  execute format('create policy project_data on public.%I for all to authenticated
    using (public.project_access(project_id) and exists(select from public.projects p where p.id=%I.project_id and p.business_id=%I.business_id))
    with check (public.project_access(project_id) and exists(select from public.projects p where p.id=%I.project_id and p.business_id=%I.business_id))',t,t,t,t,t);
 end loop;
end $$;
-- Prevent a stale project save from overwriting or dropping a rotated guide.
create function public.preserve_saved_guide() returns trigger language plpgsql set search_path='' as $$
begin
 if current_user='authenticated' and old.job_details ? 'savedGuide' then
   new.job_details:=jsonb_set(coalesce(new.job_details,'{}'),'{savedGuide}',old.job_details->'savedGuide');
 end if;
 return new;
end $$;
create trigger preserve_saved_guide before update of job_details on public.projects
 for each row execute function public.preserve_saved_guide();

create or replace function public.read_cut_guide(tok uuid)
returns text language plpgsql security definer set search_path='' as $$
declare g public.cut_guides;
begin
 select * into g from public.cut_guides where id=tok and public.project_access(project_id);
 if not found then return null; end if;
 insert into public.access_events(project_id,event,resource) values(g.project_id,'Opened','Cut guide');
 return g.payload;
end $$;
revoke all on function public.read_cut_guide(uuid) from public,anon;
grant execute on function public.read_cut_guide(uuid) to authenticated;

create function public.forget_access() returns trigger language plpgsql security definer set search_path='' as $$
begin
 delete from public.project_people a using public.projects p where a.project_id=p.id and p.business_id=old.business_id and a.user_id=old.user_id;
 update public.projects set created_by=null,access_version=access_version+1 where business_id=old.business_id and created_by=old.user_id;
 return old;
end $$;
create trigger forget_access after delete on public.memberships for each row execute function public.forget_access();

create function public.set_project_access(pid bigint, prior bigint, audience text, people jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare p public.projects; person jsonb; uid text;
begin
 select * into p from public.projects where id=pid for update;
 if not found or not public.project_access(pid,'manage') then raise exception 'Access denied'; end if;
 if p.access_version is distinct from prior then raise exception 'Access changed, reopen this dialog'; end if;
 if audience='private' and not (public.owns_business(p.business_id) or p.created_by is not distinct from auth.uid())
 then raise exception 'Only an owner or creator can make the project private'; end if;
 if jsonb_typeof(people) is distinct from 'array' or jsonb_array_length(people)>200 then raise exception 'Invalid people'; end if;
 delete from public.project_people where project_id=pid;
 if audience<>'private' then
  for person in select * from jsonb_array_elements(people) loop
   uid:=person->>'id';
   perform 1 from public.memberships where business_id=p.business_id and user_id=uid and role='member' for share;
   if not found then raise exception 'Choose an existing designer'; end if;
   insert into public.project_people values(pid,uid,coalesce((person->>'share')::boolean,false));
  end loop;
 end if;
 update public.projects set visibility=audience,access_version=access_version+1 where id=pid;
 insert into public.access_events(project_id,event,resource) values(pid,'Changed access',audience);
end $$;
revoke all on function public.set_project_access(bigint,bigint,text,jsonb) from public,anon;
grant execute on function public.set_project_access(bigint,bigint,text,jsonb) to authenticated;

-- The workstation and the web inbox use the same project policy. Explicit
-- assignees still receive only their own task and its claimed drawing.
create or replace function public.request_work(pid bigint, task_kind text, heading text, instructions text,
  deadline date, recipient text, drawing jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare new_id uuid;
begin
  if not exists (select from public.projects p where p.id=pid and public.project_access(p.id)) then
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
create or replace function public.work_inbox() returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',w.id,'projectId',p.id::text,'project',p.name,'shop',b.name,'shopId',b.id::text,
    'title',w.title,'brief',w.brief,'kind',w.kind,'due',w.due,'state',w.state,
    'result',w.result,'hasScene',w.scene is not null,'member',public.project_access(p.id),
    'assigned',w.assignee is not null,'forMe',coalesce(w.assignee=auth.uid(),false),
    'startedByMe',coalesce(w.taken_by=auth.uid(),false),
    'ticket',case when w.taken_by=auth.uid() then w.ticket end
  ) order by w.due nulls last,w.created_at desc),'[]'::jsonb)
  from public.work_items w join public.projects p on w.project_id=p.id
  join public.businesses b on b.id=p.business_id
  where public.project_access(p.id) or w.assignee=auth.uid()
$$;

create or replace function public.work_scene(item uuid, claim uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select w.scene from public.work_items w join public.projects p on p.id=w.project_id
  where w.id=item and w.state='working' and w.ticket=claim and w.taken_by=auth.uid()
    and (public.project_access(p.id) or w.assignee=auth.uid())
$$;

create or replace function public.change_work(item uuid, action text, claim uuid, note text, preview text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare w public.work_items; bid bigint; doc bigint; team boolean;
begin
  select * into w from public.work_items where id=item for update;
  if not found then raise exception 'Task unavailable'; end if;
  select business_id into bid from public.projects where id=w.project_id;
  team := public.project_access(w.project_id);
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
  insert into public.access_events(project_id,event,resource) values(w.project_id,action,'Task');
  return true;
end $$;


-- Invitations are grants to existing accounts. Closed registration stays closed.
-- Do not expose a directory of users or send email from the database.
create function public.invite_shop_member(bid bigint, account text, member_role text)
returns void language plpgsql security definer set search_path='' as $$
declare uid text;
begin
 if not public.owns_business(bid) or member_role not in ('admin','member') then raise exception 'Access denied'; end if;
 select id into strict uid from auth."user"
 where id=btrim(account) or ("emailVerified" and lower(email)=lower(btrim(account)));
 if uid=auth.uid() then raise exception 'Already a member'; end if;
 insert into public.memberships(business_id,user_id,role) values(bid,uid,member_role);
end $$;
revoke all on function public.invite_shop_member(bigint,text,text) from public,anon;
grant execute on function public.invite_shop_member(bigint,text,text) to authenticated;

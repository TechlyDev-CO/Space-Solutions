-- A guest receives only a deliberately published snapshot. No project key,
-- customer record or internal pricing is needed to serve a guest page.
create extension if not exists pgcrypto with schema public;
create table public.resource_links(
 token uuid primary key default gen_random_uuid(),
 quote_id bigint unique references public.quotes on delete cascade,
 project_id bigint not null references public.projects on delete cascade,
 kind text not null check(kind in ('design','image','cut','quote')),
 label text not null check(length(label) between 1 and 200),
 content jsonb not null check(octet_length(content::text)<=6000000),
 password_hash text,
 downloads boolean not null, comments boolean not null,
 created_at timestamptz not null default now(), expires_at timestamptz not null,
 author text default auth.uid(), revoked_at timestamptz
);
create index active_links on public.resource_links(project_id) where revoked_at is null;
alter table public.resource_links enable row level security;
revoke all on public.resource_links from public,anon,authenticated;

-- Retire pre-access-control guest entry points, including write paths.
revoke all on function public.cabinet_view(uuid),public.customer_quote(text),public.respond_quote(text,text,text),
 public.publish_view(bigint,uuid,uuid,jsonb),public.reply_view(uuid,text,text,boolean),public.view_thread(uuid)
 from public,anon,authenticated;
revoke insert,update,delete on public.quotes from authenticated;

create function public.access_summary(pid bigint) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare p public.projects; manager boolean; publisher boolean;
begin
 select * into p from public.projects where id=pid;
 if not found or not public.project_access(pid) then raise exception 'Access denied'; end if;
 manager:=public.project_access(pid,'manage');
 publisher:=public.project_access(pid,'share');
 return jsonb_build_object('manage',manager,'canMakePrivate',public.owns_business(p.business_id) or p.created_by is not distinct from auth.uid(),'publish',publisher,'version',p.access_version,'mode',p.visibility,
 'people',case when manager then (select coalesce(jsonb_agg(jsonb_build_object(
   'id',m.user_id,'name',u.name,'role',m.role,'creator',coalesce(m.user_id=p.created_by,false),
   'included',a.user_id is not null,'share',coalesce(a.can_share,false)) order by m.user_id),'[]')
   from public.memberships m join auth."user" u on u.id=m.user_id left join public.project_people a on a.user_id=m.user_id and a.project_id=pid
   where m.business_id=p.business_id) else '[]'::jsonb end,
 'links',(select coalesce(jsonb_agg(jsonb_build_object(
   'token',case when publisher then l.token end,'kind',l.kind,'label',l.label,'expires',l.expires_at,
   'locked',l.password_hash is not null,'downloads',l.downloads,'comments',l.comments)
   order by l.created_at desc),'[]') from public.resource_links l
   where l.project_id=pid and l.revoked_at is null and l.expires_at>now()),
 'history',case when manager then (select coalesce(jsonb_agg(row_to_json(log)),'[]') from
  (select actor,event,resource,happened from public.access_events where project_id=pid order by id desc limit 50) log)
  else '[]'::jsonb end);
end $$;

create function public.share_resource(pid bigint, category text, title text, snapshot jsonb,
 lifetime integer, passphrase text, files boolean, feedback boolean)
returns uuid language plpgsql security definer set search_path='' as $$
declare result uuid; bid bigint; qid bigint;
begin
 select business_id into bid from public.projects where id=pid for update;
 if not found or not public.project_access(pid,'share') then raise exception 'Sharing unavailable'; end if;
 if lifetime not between 1 and 365 or (passphrase<>'' and (length(passphrase)<12 or octet_length(passphrase)>72))
   or jsonb_typeof(snapshot) is distinct from 'object' then raise exception 'Invalid link settings'; end if;
 if category='cut' then
   if jsonb_typeof(snapshot->'sheets') is distinct from 'array' then raise exception 'Missing sheets'; end if;
   if not files then snapshot:=snapshot-'pdf'-'excel'; end if;
 elsif category='quote' then
   if jsonb_typeof(snapshot->'quote'->'totalCents') is distinct from 'number' then raise exception 'Quote unavailable'; end if;
 end if;
   -- The internal quote reference is never a guest credential.
   if category='quote' then
     insert into public.quotes(business_id,project_id,token,snapshot) values(bid,pid,gen_random_uuid()::text,snapshot)
       returning id into qid;
   end if;
 insert into public.resource_links(quote_id,project_id,kind,label,content,password_hash,downloads,comments,expires_at)
 values(qid,pid,category,btrim(title),snapshot,case when passphrase<>'' then public.crypt(passphrase,public.gen_salt('bf',10)) end,
   files,feedback,now()+make_interval(days=>lifetime)) returning token into result;
 insert into public.access_events(project_id,event,resource) values(pid,'Shared',title);
 return result;
end $$;

create function public.change_link(pid bigint, current_token uuid, regenerate boolean)
returns uuid language plpgsql security definer set search_path='' as $$
declare l public.resource_links; replacement uuid;
begin
 perform 1 from public.projects where id=pid for update;
 if not public.project_access(pid,'share') then raise exception 'Sharing unavailable'; end if;
 select * into l from public.resource_links where project_id=pid and token=current_token
  and revoked_at is null and expires_at>now() for update;
 if not found then raise exception 'Link changed'; end if;
 if regenerate then
   replacement:=gen_random_uuid();
   update public.resource_links set token=replacement where token=current_token;
 else
   update public.resource_links set revoked_at=now(),content='{}',password_hash=null where token=current_token;
 end if;
 insert into public.access_events(project_id,event,resource) values(pid,case when regenerate then 'Replaced' else 'Revoked' end,l.label);
 return coalesce(replacement,current_token);
end $$;

-- Password, expiry and revocation apply to every guest action, including
-- comments, quote acceptance and download attachments. Team replies need
-- a signed-in project member even when the link is public.
create function public.open_resource(tok uuid, passphrase text, operation text, sender text, message text, as_team boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare l public.resource_links; q public.quotes; result jsonb;
begin
 select * into l from public.resource_links where token=tok and revoked_at is null and expires_at>clock_timestamp() for update;
 if not found or l.expires_at<=clock_timestamp() then return null; end if;
 if as_team is true then
  if not public.project_access(l.project_id,'share') then return null; end if;
 elsif l.password_hash is not null and (passphrase is null or octet_length(passphrase)>72
    or public.crypt(passphrase,l.password_hash) is distinct from l.password_hash) then
  return jsonb_build_object('locked',true);
 end if;
 if operation in ('thread','comment') and l.comments then
  if operation='comment' then
   if (select count(*) from public.view_messages where token=tok)>=100 then raise exception 'Discussion full'; end if;
   insert into public.view_messages(project_id,token,author,body,team)
    values(l.project_id,tok,case when as_team then 'Project team' else btrim(sender) end,btrim(message),as_team);
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('author',author,'team',team,'body',body,'sent',sent_at)
    order by id),'[]') from public.view_messages where token=tok and project_id=l.project_id);
 end if;
 if operation in ('accepted','declined') and l.kind='quote' then
  if operation='accepted' and coalesce(length(btrim(sender)),0) not between 1 and 120 then raise exception 'Name required'; end if;
  update public.quotes set status=operation,signer=case when operation='accepted' then btrim(sender) else '' end
   where id=l.quote_id and project_id=l.project_id and status='sent';
 elsif operation is distinct from 'open' then return null;
 end if;
 result:=jsonb_build_object('kind',l.kind,'snapshot',l.content,'downloads',l.downloads,'comments',l.comments);
 if l.kind='quote' then
   select * into q from public.quotes where project_id=l.project_id and id=l.quote_id;
   if not found then return null; end if;
   result:=result||jsonb_build_object('status',q.status,'signer',q.signer);
 end if;
 insert into public.access_events(project_id,event,resource)
 values(l.project_id,case when operation='open' then 'Opened link' else 'Quote response' end,l.label);
 return result;
end $$;

create or replace function public.awaiting_reply() returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',p.id::text,'token',l.token,'name',p.name,'body',left(last_msg.body,140))
   order by last_msg.id desc),'[]'::jsonb)
 from public.resource_links l join public.projects p on p.id=l.project_id cross join lateral (
   select m.id,m.body,m.team from public.view_messages m
   where m.token=l.token and m.project_id=p.id order by m.id desc limit 1
 ) last_msg
 where public.project_access(p.id,'share') and l.comments and not last_msg.team and l.expires_at>now() and l.revoked_at is null
$$;
revoke all on function public.access_summary(bigint),public.share_resource(bigint,text,text,jsonb,integer,text,boolean,boolean),
 public.change_link(bigint,uuid,boolean) from public,anon;
grant execute on function public.access_summary(bigint),public.share_resource(bigint,text,text,jsonb,integer,text,boolean,boolean),
 public.change_link(bigint,uuid,boolean) to authenticated;
revoke all on function public.open_resource(uuid,text,text,text,text,boolean) from public;
grant execute on function public.open_resource(uuid,text,text,text,text,boolean) to anon,authenticated;

-- One transaction closes every external address and removes designer grants.
-- Share creation locks the same project so it cannot race this change.
create function public.make_private(pid bigint, prior bigint) returns void language plpgsql
security definer set search_path='' as $$
begin
 perform public.set_project_access(pid,prior,'private','[]'::jsonb);
 with closed as (
   update public.resource_links set revoked_at=now(),content='{}',password_hash=null
    where project_id=pid and revoked_at is null returning label
 )
 insert into public.access_events(project_id,event,resource) select pid,'Revoked',label from closed;
end $$;
revoke all on function public.make_private(bigint,bigint) from public,anon;
grant execute on function public.make_private(bigint,bigint) to authenticated;

-- Use the same rule for live requests and for retiring stale workstation tickets.
create function public.user_project_access(pid bigint, account text, capability text)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from public.projects p join public.businesses b on b.id=p.business_id
   left join public.memberships m on m.business_id=p.business_id and m.user_id=account
   left join public.project_people a on a.project_id=p.id and a.user_id=account
   where p.id=pid and (b.owner_id=account or (m.user_id is not null and
     (p.created_by=account or (p.visibility<>'private' and m.role='admin') or
       (capability in ('edit','share') and (p.visibility='company' or (p.visibility='selected' and a.user_id is not null))
        and (capability='edit' or a.can_share))))))
$$;
revoke all on function public.user_project_access(bigint,text,text) from public,anon,authenticated;
create or replace function public.project_access(pid bigint, capability text default 'edit')
returns boolean language sql stable security definer set search_path='' as $$
 select public.user_project_access(pid,auth.uid(),capability)
$$;

-- Prevent a stale project save from overwriting or dropping a rotated guide.
create or replace function public.preserve_saved_guide() returns trigger language plpgsql set search_path='' as $$
begin
 if current_user='authenticated' then
   if new.job_details is not null and jsonb_typeof(new.job_details)<>'object' then raise exception 'Invalid details'; end if;
   if tg_op='UPDATE' and old.job_details ? 'savedGuide' then
     new.job_details:=jsonb_set(coalesce(new.job_details,'{}'),'{savedGuide}',old.job_details->'savedGuide');
   elsif new.job_details ? 'savedGuide' then
     raise exception 'Only a trusted publisher can attach a guide';
   end if;
 end if;
 return new;
end $$;
drop trigger preserve_saved_guide on public.projects;
create trigger preserve_saved_guide before insert or update of job_details on public.projects
 for each row execute function public.preserve_saved_guide();

-- Preserve the request and its drawing. A new claimant must obtain a fresh ticket.
-- Explicit assignments grant task access independently of project membership.
create function public.requeue_inaccessible(pid bigint, claimant text) returns void
language sql security definer set search_path='' as $$
 update public.work_items w set state='queued',taken_by=null,ticket=null
 where w.state='working' and w.assignee is null
   and (pid is null or w.project_id=pid) and (claimant is null or w.taken_by=claimant)
   and not public.user_project_access(w.project_id,w.taken_by,'edit')
$$;
create function public.refresh_work_claims() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_table_name='projects' then
   perform public.requeue_inaccessible(new.id,null);
 else
   perform public.requeue_inaccessible(null,old.user_id);
 end if;
 return null;
end $$;
revoke all on function public.requeue_inaccessible(bigint,text),public.refresh_work_claims() from public,anon,authenticated;
create trigger refresh_project_claims after update of access_version,visibility,created_by on public.projects
 for each row execute function public.refresh_work_claims();
create trigger refresh_member_claims after delete or update of role,user_id,business_id on public.memberships
 for each row execute function public.refresh_work_claims();
select public.requeue_inaccessible(null,null);

create or replace function public.change_work(item uuid, action text, claim uuid, note text, preview text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare w public.work_items; bid bigint; doc bigint; team boolean;
begin
  -- Serialize taking a task with project and membership changes before locking the task.
  if action='take' then
    perform 1 from public.projects p join public.work_items t on t.project_id=p.id where t.id=item for share of p;
    perform 1 from public.memberships m join public.projects p on p.business_id=m.business_id
      join public.work_items t on t.project_id=p.id where t.id=item and m.user_id=auth.uid() for share of m;
  end if;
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

create or replace function public.access_summary(pid bigint) returns jsonb language plpgsql stable security definer set search_path='' as $$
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
 'offers',case when publisher then (select coalesce(jsonb_agg(jsonb_build_object(
   'id',q.id::text,'name',q.snapshot#>>'{quote,projectName}') order by q.id desc),'[]')
   from public.quotes q where q.project_id=pid and q.business_id=p.business_id and q.status='sent'
   and jsonb_typeof(q.snapshot#>'{quote,totalCents}')='number'
   and not exists(select from public.resource_links l where l.quote_id=q.id and l.revoked_at is null and l.expires_at>now()))
   else '[]'::jsonb end,
 'links',(select coalesce(jsonb_agg(jsonb_build_object(
   'token',case when publisher then l.token end,'kind',l.kind,'label',l.label,'expires',l.expires_at,
   'locked',l.password_hash is not null,'downloads',l.downloads,'comments',l.comments)
   order by l.created_at desc),'[]') from public.resource_links l
   where l.project_id=pid and l.revoked_at is null and l.expires_at>now()),
 'history',case when manager then (select coalesce(jsonb_agg(row_to_json(log)),'[]') from
  (select actor,event,resource,happened from public.access_events where project_id=pid order by id desc limit 50) log)
  else '[]'::jsonb end);
end $$;

create or replace function public.share_resource(pid bigint, category text, title text, snapshot jsonb,
 lifetime integer, passphrase text, files boolean, feedback boolean)
returns uuid language plpgsql security definer set search_path='' as $$
declare result uuid; bid bigint; qid bigint; original public.quotes; saved boolean:=category='saved_cut';
begin
 select business_id into bid from public.projects where id=pid for update;
 if not found or not public.project_access(pid,'share') then raise exception 'Sharing unavailable'; end if;
 if lifetime not between 1 and 365 or (passphrase<>'' and (length(passphrase)<12 or octet_length(passphrase)>72))
   or jsonb_typeof(snapshot) is distinct from 'object' then raise exception 'Invalid link settings'; end if;
 if saved then
   if not exists(select from public.cut_guides g join public.projects p on p.id=g.project_id
      where g.project_id=pid and g.id::text=snapshot->>'guideId' and p.job_details#>>'{savedGuide,id}'=g.id::text)
   then raise exception 'Guide unavailable'; end if;
   snapshot:=snapshot->'plan';
   category:='cut';
 elsif category='existing_quote' then
   -- Lock the original offer and use only its stored terms, even after repricing.
   select * into original from public.quotes q where q.id=($4->>'quoteId')::bigint
     and q.project_id=pid and q.business_id=bid and q.status='sent' for update;
   if not found or exists(select from public.resource_links l where l.quote_id=original.id
       and l.revoked_at is null and l.expires_at>now()) then raise exception 'Quote unavailable'; end if;
   qid:=original.id;
   update public.resource_links set quote_id=null where quote_id=qid and (revoked_at is not null or expires_at<=now());
   snapshot:=original.snapshot;
   category:='quote';
 end if;
 if category='cut' then
   if jsonb_typeof(snapshot->'sheets') is distinct from 'array' then raise exception 'Missing sheets'; end if;
   if not files or not saved then snapshot:=snapshot-'pdf'-'excel'; end if;
 elsif category='quote' then
   if jsonb_typeof(snapshot->'quote'->'totalCents') is distinct from 'number' then raise exception 'Quote unavailable'; end if;
   if qid is null then
     insert into public.quotes(business_id,project_id,token,snapshot) values(bid,pid,gen_random_uuid()::text,snapshot)
       returning id into qid;
   end if;
 end if;
 insert into public.resource_links(quote_id,project_id,kind,label,content,password_hash,downloads,comments,expires_at)
 values(qid,pid,category,btrim(title),snapshot,case when passphrase<>'' then public.crypt(passphrase,public.gen_salt('bf',10)) end,
   files,feedback,now()+make_interval(days=>lifetime)) returning token into result;
 insert into public.access_events(project_id,event,resource) values(pid,'Shared',title);
 return result;
end $$;

-- Password, expiry and revocation apply to every guest action, including
-- comments, quote acceptance and download attachments. Team replies need
-- a signed-in project member even when the link is public.
create or replace function public.open_resource(tok uuid, passphrase text, operation text, sender text, message text, as_team boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare l public.resource_links; q public.quotes; result jsonb; decision_changed boolean:=false;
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
  decision_changed:=found;
 elsif operation is distinct from 'open' then return null;
 end if;
 result:=jsonb_build_object('kind',l.kind,'snapshot',l.content,'downloads',l.downloads,'comments',l.comments);
 if l.kind='quote' then
   select * into q from public.quotes where project_id=l.project_id and id=l.quote_id;
   if not found then return null; end if;
   result:=result||jsonb_build_object('status',q.status,'signer',q.signer);
 end if;
 if operation='open' or decision_changed then
   insert into public.access_events(project_id,event,resource)
   values(l.project_id,case when operation='open' then 'Opened link' else 'Quote response' end,l.label);
 end if;
 return result;
end $$;

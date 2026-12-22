-- Keep installation revisions server-owned, including for direct project edits.
-- The write ID identifies a previous save whose HTTP response may have been lost.
alter table public.projects
  add column site_revision bigint not null default 0,
  add column site_write_id uuid;

create function public.guard_installation() returns trigger language plpgsql set search_path = '' as $$
declare
  site jsonb := new.job_details->'site';
  prior jsonb;
  revision bigint := 0;
  supplied bigint := (new.job_details->>'_expectedSiteRevision')::bigint;
  request_id uuid := (new.job_details->>'_siteWriteId')::uuid;
begin
  if tg_op = 'UPDATE' then
    prior := old.job_details->'site';
    revision := old.site_revision;
  end if;
  new.job_details := new.job_details - '_expectedSiteRevision' - '_siteWriteId';
  if site is not distinct from prior then return new; end if;
  if current_user = 'authenticated' and (supplied is distinct from revision or request_id is null) then
    raise exception 'Installation changed in another session' using errcode = 'P4091';
  end if;
  if site is not null then
    if jsonb_typeof(site) <> 'object'
      or (site ? 'complete' and jsonb_typeof(site->'complete') <> 'boolean')
      or (site ? 'checked' and jsonb_typeof(site->'checked') <> 'array')
      or (site ? 'notes' and jsonb_typeof(site->'notes') <> 'array') then
      raise exception 'Invalid installation' using errcode = 'P4092';
    end if;
    if site->'complete' = 'true'::jsonb and (
      (site->'checked' @> '["pack","studs","base","upper","scribe","reveal"]'::jsonb) is not true
      or exists (select from jsonb_array_elements(site->'notes') n where n->'done' is distinct from 'true'::jsonb)
    ) then
      raise exception 'Installation checklist is incomplete' using errcode = 'P4092';
    end if;
  end if;
  new.site_revision := revision + 1;
  new.site_write_id := request_id;
  return new;
end $$;
revoke all on function public.guard_installation() from public;
create trigger guard_installation before insert or update of job_details on public.projects
  for each row execute function public.guard_installation();

drop function public.save_cabinet_parts(bigint,bigint,jsonb,jsonb,jsonb);
create function public.save_cabinet_parts(
  bid bigint, pid bigint, pieces jsonb, choices jsonb,
  expected_revision bigint default null, write_id uuid default null, prior_writes uuid[] default '{}'
) returns bigint language plpgsql security invoker set search_path = '' as $$
declare
  revision bigint;
  previous_write uuid;
begin
  select site_revision, site_write_id into revision, previous_write from public.projects
    where id=pid and business_id=bid for update;
  if not found or not public.is_shop_member(bid) then
    raise exception 'Project unavailable';
  end if;
  if choices is not null then
    -- Only a known, unacknowledged write from this queue can advance its precondition.
    if expected_revision is not null and expected_revision <> revision
       and (previous_write = any(prior_writes)) is not true then
      raise exception 'Installation changed in another session' using errcode = 'P4091';
    end if;
    update public.projects set job_details = choices || jsonb_build_object(
      '_expectedSiteRevision', case when expected_revision is not null then revision end,
      '_siteWriteId', write_id
    ) where id=pid and business_id=bid returning site_revision into revision;
  end if;
  if pieces is not null then
    delete from public.parts where business_id=bid and project_id=pid;
    insert into public.parts (business_id,project_id,piece_key,label,length_in,width_in,qty,grain,band_long,band_short)
      select bid,pid,p.id,p.label,p."lengthIn",p."widthIn",p.qty,p.grain,p."bandLong",p."bandShort"
      from jsonb_to_recordset(pieces) as p(id text,label text,"lengthIn" numeric,"widthIn" numeric,qty integer,grain boolean,"bandLong" integer,"bandShort" integer);
  end if;
  return revision;
end $$;
revoke all on function public.save_cabinet_parts(bigint,bigint,jsonb,jsonb,bigint,uuid,uuid[]) from public;
grant execute on function public.save_cabinet_parts(bigint,bigint,jsonb,jsonb,bigint,uuid,uuid[]) to authenticated;

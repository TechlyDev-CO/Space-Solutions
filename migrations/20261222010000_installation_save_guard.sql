-- Compare the installation the editor saw under the same lock as the project write.
-- Four-argument clients remain compatible, but cannot overwrite an existing installation.
drop function public.save_cabinet_parts(bigint,bigint,jsonb,jsonb);
create function public.save_cabinet_parts(bid bigint, pid bigint, pieces jsonb, choices jsonb, expected_site jsonb default null)
returns void language plpgsql security invoker set search_path = public as $$
declare current_site jsonb;
begin
  select job_details->'site' into current_site from public.projects where id=pid and business_id=bid for update;
  if not found or not public.is_shop_member(bid) then
    raise exception 'Project unavailable';
  end if;
  if choices is not null then
    -- A retry after a lost response may already have the desired site state.
    if current_site is distinct from expected_site and current_site is distinct from (choices->'site') then
      raise exception 'Installation changed in another session' using errcode = 'P4091';
    end if;
    update public.projects set job_details=choices where id=pid and business_id=bid;
  end if;
  if pieces is not null then
    delete from public.parts where business_id=bid and project_id=pid;
    insert into public.parts (business_id,project_id,piece_key,label,length_in,width_in,qty,grain,band_long,band_short)
      select bid,pid,p.id,p.label,p."lengthIn",p."widthIn",p.qty,p.grain,p."bandLong",p."bandShort"
      from jsonb_to_recordset(pieces) as p(id text,label text,"lengthIn" numeric,"widthIn" numeric,qty integer,grain boolean,"bandLong" integer,"bandShort" integer);
  end if;
end;
$$;
revoke all on function public.save_cabinet_parts(bigint,bigint,jsonb,jsonb,jsonb) from public;
grant execute on function public.save_cabinet_parts(bigint,bigint,jsonb,jsonb,jsonb) to authenticated;

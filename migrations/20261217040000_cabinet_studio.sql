-- Store the project choices under existing shop RLS. Keep part IDs stable across devices.
alter table public.projects add column job_details jsonb;
alter table public.businesses add column catalog jsonb;
alter table public.documents add column image text check (length(image) <= 400000 and image like 'data:image/jpeg;base64,%');
alter table public.parts add column piece_key text;
create unique index parts_project_piece_key on public.parts(project_id, piece_key);

-- Caller privileges and the project row lock keep concurrent replacements atomic.
create function public.save_cabinet_parts(bid bigint, pid bigint, pieces jsonb, choices jsonb)
returns void language plpgsql security invoker set search_path = public as $$
begin
  perform 1 from public.projects where id=pid and business_id=bid for update;
  if not found or not public.is_shop_member(bid) then
    raise exception 'Project unavailable';
  end if;
  if choices is not null then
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
revoke all on function public.save_cabinet_parts(bigint,bigint,jsonb,jsonb) from public;
grant execute on function public.save_cabinet_parts(bigint,bigint,jsonb,jsonb) to authenticated;

-- Use the stored decision if two people follow the link at the same time.
create or replace function public.respond_quote(tok text, decision text, signer text)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if decision not in ('accepted','declined') or decision is null then raise exception 'Invalid decision'; end if;
  if decision='accepted' and coalesce(trim($3),'')='' then raise exception 'Name required'; end if;
  update public.quotes q set status=decision, signer=case when decision='accepted' then trim($3) else '' end
    where q.token=tok and q.status='sent'
      and (decision='declined' or jsonb_typeof(q.snapshot->'quote'->'totalCents')='number');
  return public.customer_quote(tok);
end;
$$;

-- A project has at most one live read-only presentation. Replacing it rotates the token.
alter table public.projects add column view_token uuid unique, add column presentation jsonb;
create function public.cabinet_view(tok uuid) returns jsonb language sql stable
security definer set search_path = public as $$
  select presentation from public.projects where view_token=tok;
$$;
revoke all on function public.cabinet_view(uuid) from public;
grant execute on function public.cabinet_view(uuid) to anon, authenticated;

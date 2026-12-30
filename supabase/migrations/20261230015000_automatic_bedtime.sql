-- Existing messages have no automatic revision. Never scan closed days for mail.
alter table hakeem_private.outbox add column auto_revision integer;

-- Editing or undoing the day before pickup withdraws its automatic recap.
create function hakeem_private.withdraw_bedtime() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  delete from hakeem_private.outbox where id='bedtime-'||old.id
    and auto_revision is not null and state='queued';
  return null;
end $$;
revoke all on function hakeem_private.withdraw_bedtime() from public,anon,authenticated;
create trigger withdraw_bedtime after update or delete on public.hakeem_records
  for each row when (old.id<>'tasks') execute function hakeem_private.withdraw_bedtime();

-- Use the same pending-draft rules as the website. Simultaneous travel, work
-- and breaks are valid. A different waking day covering this one needs review.
create function hakeem_private.bedtime_ready(home uuid, d jsonb) returns boolean
language sql stable set search_path='' as $$
  select d->>'wake'<>'' and left(d->>'wake',10)=d->>'date' and d->>'sleep'>d->>'wake'
    and not exists(select from hakeem_private.drafts where state='pending'
      and (payload->>'kind'='task' or payload->>'date'=d->>'date'))
    and not exists(select from jsonb_array_elements(d->'items') i where
      coalesce(i->>'state','')='In Progress' or
      (coalesce(i->>'start','')='' and coalesce(i->>'state','') not in ('Cancelled','Pending')) or
      (i->>'start'<>'' and (i->>'start'<d->>'wake' or coalesce(i->>'end','')<=i->>'start' or i->>'end'>d->>'sleep')))
    and not exists(select from public.hakeem_records r where r.owner_id=home and r.id not in ('tasks',d->>'date')
      and r.body->>'wake'<>'' and r.body->>'wake'<d->>'sleep'
      and (r.body->>'sleep'>d->>'wake' or (coalesce(r.body->>'sleep','')='' and r.body->>'wake'>=d->>'wake')))
$$;
revoke all on function hakeem_private.bedtime_ready(uuid,jsonb) from public,anon,authenticated;

-- The original dispatcher verifies the owner or scoped key, serializes
-- requests per service, closes timers and checks the revision first.
alter function hakeem_private.dispatch(text,jsonb) rename to smart_dispatch;
revoke all on function hakeem_private.smart_dispatch(text,jsonb) from public,anon,authenticated;
create function hakeem_private.dispatch(op text,p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  result jsonb:=hakeem_private.smart_dispatch(op,p);
  home uuid; day_id text; d jsonb; doc jsonb; prev text; picked jsonb; rev integer;
  tomorrow text; status text;
begin
  if result is null then return null; end if;
  if op in ('pair','revoke','smart') and result->>'ok'='true' and
      (op<>'smart' or p->'enabled'='false'::jsonb) then
    delete from hakeem_private.outbox where auto_revision is not null and state='queued';
  elsif op='record' and p#>>'{draft,kind}'='sleep' and result->>'state'='saved' then
    day_id:=p#>>'{draft,date}';
    select state into status from hakeem_private.outbox where id='bedtime-'||day_id;
    -- A replay has no new revision. It can report status but never enqueue.
    if status is null and result ? 'revision' and p->'autoBedtime'='true'::jsonb then
      select uid into home from public.hakeem_owner where singleton;
      select body into d from public.hakeem_records where owner_id=home and id=day_id
        and revision=(result->>'revision')::integer;
      if hakeem_private.bedtime_ready(home,d) and
          exists(select from hakeem_private.links where service='mail' and seen is not null for share) then
        insert into hakeem_private.outbox(id,auto_revision)
          values ('bedtime-'||day_id,(result->>'revision')::integer) on conflict do nothing;
        select state into status from hakeem_private.outbox where id='bedtime-'||day_id;
      end if;
    end if;
    return result||jsonb_build_object('bedtimeEmail',coalesce(status,'review'));
  elsif op='claim' and result->>'id' like 'bedtime-%' and not (result ? 'message') then
    -- Only a verified mail claim can reach this projection. Never include
    -- private notes, profile, credentials, or the full task document.
    day_id:=right(result->>'id',10);
    select uid into home from public.hakeem_owner where singleton;
    select auto_revision into rev from hakeem_private.outbox where id=result->>'id' and state='claimed';
    select body into d from public.hakeem_records where owner_id=home and id=day_id and revision=rev;
    if d is null or not coalesce(hakeem_private.bedtime_ready(home,d),false)
       or not exists(select from hakeem_private.links where service='hermes' and smart) then
      delete from hakeem_private.outbox where id=result->>'id' and auto_revision is not null;
      return '{"empty":true}';
    end if;
    select body->>'sleep' into prev from public.hakeem_records where owner_id=home
      and id=to_char(day_id::date-1,'YYYY-MM-DD');
    tomorrow:=to_char(day_id::date+1,'YYYY-MM-DD');
    select body into doc from public.hakeem_records where owner_id=home and id='tasks';
    select coalesce(jsonb_agg(jsonb_build_object('name',t->>'name','due',t->>'due',
      'done',t->'done','completedOn',t->>'completedOn','listName',t->>'listName') order by n),'[]')
      into picked from jsonb_array_elements(coalesce(doc->'tasks',doc,'[]')) with ordinality e(t,n)
      where (t->>'done'='true' and t->>'completedOn'=day_id) or
        (t->>'done'='false' and ((t->>'due'<>'' and t->>'due'<=tomorrow) or
          (coalesce(t->>'due','')='' and (doc->'sharedTaskLists') ? (t->>'listName'))));
    return jsonb_build_object('id',result->>'id','bedtime',jsonb_build_object(
      'date',day_id,'wake',d->>'wake','sleep',d->>'sleep','status',d->>'status',
      'items',coalesce((select jsonb_agg(jsonb_build_object('name',i->>'name','start',i->>'start',
        'end',i->>'end','type',i->>'type','state',i->>'state') order by n)
        from jsonb_array_elements(d->'items') with ordinality a(i,n)),'[]')),
      'previousSleep',prev,'recapTasks',picked);
  end if;
  return result;
end $$;
revoke all on function hakeem_private.dispatch(text,jsonb) from public,anon,authenticated;
grant execute on function hakeem_private.dispatch(text,jsonb) to anon,authenticated;
create or replace function public.hakeem_bridge(op text,p jsonb) returns jsonb
language sql security invoker set search_path='' as $$ select hakeem_private.dispatch(op,p) $$;

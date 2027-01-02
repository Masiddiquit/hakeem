-- Advance only a newly completed occurrence. All clients use the same atomic write.
-- Retain the completed row and its ID so a repeated completion cannot advance the next one.
create or replace function hakeem_private.advance_recurring_task()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  items jsonb := new.body->'tasks';
  t jsonb;
  successor jsonb;
  base date;
  d date;
  anchor_day integer;
begin
  if jsonb_typeof(items) is distinct from 'array' or jsonb_typeof(old.body->'tasks') is distinct from 'array' then
    return new;
  end if;
  if exists(select from jsonb_array_elements(items) x
    where (coalesce(x->>'repeat','')<>'' or coalesce(x->>'dueTime','')<>'') and coalesce(x->>'due','')='') then
    raise exception 'Clear the time and repeat schedule before clearing the date.';
  end if;
  for t in
    select n from jsonb_array_elements(items) n
      join jsonb_array_elements(old.body->'tasks') o on o->>'id'=n->>'id'
    where n->>'repeat' in ('daily','weekly','monthly')
      and n->>'done'='true' and o->>'done'='false'
  loop
    if exists (select from jsonb_array_elements(items) x where x->>'previousOccurrence'=t->>'id') then continue; end if;
    base := (t->>'due')::date;
    if base is null then raise exception 'A repeating task needs a date.'; end if;
    successor := (t-'completedOn'-'repeatDay') || jsonb_build_object(
      'id', gen_random_uuid()::text,'done',false,'previousOccurrence',t->>'id');
    if t->>'repeat'='monthly' then
      -- Preserve a 29th/30th/31st anchor through short months.
      anchor_day := coalesce((t->>'repeatDay')::integer,extract(day from base)::integer);
      if anchor_day not between 1 and 31 then raise exception 'Invalid monthly anchor.'; end if;
      d := (date_trunc('month',base::timestamp)+interval '1 month')::date;
      d := least(d+anchor_day-1, (d+interval '1 month')::date-1);
      successor := successor || jsonb_build_object('repeatDay',anchor_day);
    else
      d := base + case when t->>'repeat'='weekly' then 7 else 1 end;
    end if;
    -- A skipped Eastern wall time moves forward by the DST gap for this occurrence.
    if coalesce(t->>'dueTime','')<>'' then
      successor := successor || jsonb_build_object(
        'repeatClock',coalesce(t->>'repeatClock',t->>'dueTime'),'dueTime',to_char(
        ((d+coalesce(t->>'repeatClock',t->>'dueTime')::time) at time zone 'America/New_York') at time zone 'America/New_York','HH24:MI'));
    end if;
    items := items || jsonb_build_array(successor || jsonb_build_object('due',to_char(d,'YYYY-MM-DD')));
  end loop;
  if items is distinct from new.body->'tasks' then
    new.body := jsonb_set(new.body,'{tasks}',items);
    if length(new.body::text)>300000 then raise exception 'Task storage full. Archive old tasks first.'; end if;
  end if;
  return new;
end;
$$;
revoke all on function hakeem_private.advance_recurring_task() from public, anon, authenticated;
create trigger hakeem_advance_recurring_task before update of body on public.hakeem_records
for each row when (new.id='tasks' and old.body is distinct from new.body)
execute function hakeem_private.advance_recurring_task();

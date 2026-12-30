-- One private event per accepted report. A day closing never resets the city.
create table hakeem_private.city_events (
  id bigint generated always as identity primary key,
  owner_id uuid not null references public.hakeem_owner(uid),
  city text not null check (city in ('New York','Philadelphia')),
  reported_at timestamptz not null,
  source text not null check (source in ('website','hermes','initial')),
  ref text not null check (ref ~ '^[a-zA-Z0-9_-]{6,96}$'),
  unique(owner_id,source,ref)
);
create index city_events_latest on hakeem_private.city_events(owner_id,id desc);
alter table hakeem_private.city_events enable row level security;
revoke all on hakeem_private.city_events from public,anon,authenticated;

create function hakeem_private.city_memory(op text,p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  home uuid; who uuid:=auth.uid(); agent boolean:=who is null;
  latest hakeem_private.city_events; prior hakeem_private.city_events;
  source_name text:=case when agent then 'hermes' else 'website' end;
  moment timestamptz; event_text text:=p->>'at'; place text:=p->>'city';
  outcome text:='read'; res jsonb; doc jsonb; shared jsonb;
begin
  if op is null or op not in ('city','check_in') or jsonb_typeof(p) is distinct from 'object' then return null; end if;
  select uid into home from public.hakeem_owner where singleton;
  if home is null then return null; end if;
  if agent then
    if (hakeem_private.review_dispatch('check','{}') #>> '{}') is distinct from 'hermes' then return null; end if;
    if op='check_in' and not exists(select from hakeem_private.links where service='hermes' and smart)
       then return '{"state":"manual"}'; end if;
  elsif who<>home then return null;
  end if;

  -- Serialize arrivals from different clients, including the very first one.
  if op='check_in' then
    if coalesce(place,'') not in ('New York','Philadelphia') or
       coalesce(p->>'ref','') !~ '^[a-zA-Z0-9_-]{6,96}$' then return null; end if;
    perform pg_advisory_xact_lock(hashtextextended('hakeem-city:'||home,0));
  end if;
  select * into latest from hakeem_private.city_events where owner_id=home order by id desc limit 1;
  if op='check_in' then
    if agent then
      -- Original Eastern message time, independent of server/processing time.
      if event_text is null or event_text !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2})?$' then return null; end if;
      if length(event_text)=16 then event_text:=event_text||':00'; end if;
      moment:=event_text::timestamp at time zone 'America/New_York';
      if to_char(moment at time zone 'America/New_York','YYYY-MM-DD"T"HH24:MI:SS')<>event_text
        or (moment-interval '1 hour') at time zone 'America/New_York'=event_text::timestamp
        or moment>clock_timestamp() then return '{"state":"invalid_time"}'; end if;
    else
      moment:=clock_timestamp();
    end if;
    select * into prior from hakeem_private.city_events
      where owner_id=home and source=source_name and ref=p->>'ref';
    if prior.id is not null then
      if prior.city<>place or (agent and prior.reported_at<>moment) then return '{"conflict":true}'; end if;
      outcome:='replayed';
    elsif not agent and (p->>'version') is distinct from coalesce(latest.id,0)::text then
      return '{"conflict":true}';
    elsif moment<=latest.reported_at then
      outcome:='stale';
    else
      insert into hakeem_private.city_events(owner_id,city,reported_at,source,ref)
        values(home,place,moment,source_name,p->>'ref') returning * into latest;
      outcome:='saved';
    end if;
  end if;
  res:=jsonb_build_object('state',outcome,'city',latest.city,'confirmedAt',latest.reported_at);
  if not agent then
    return res||jsonb_build_object('version',coalesce(latest.id,0),
      'history',coalesce((select jsonb_agg(jsonb_build_object('city',e.city,'at',e.reported_at,'source',e.source) order by e.id desc)
        from (select * from hakeem_private.city_events where owner_id=home order by id desc limit 20) e),'[]'));
  end if;
  -- The agent receives no travel history or private list names, notes or task IDs.
  select body into doc from public.hakeem_records where id='tasks' and owner_id=home;
  shared:=coalesce(doc->'sharedTaskLists','[]'::jsonb);
  return res||jsonb_build_object('sharedLists',shared,'openTasks',coalesce((
    select jsonb_agg(jsonb_build_object('name',t->>'name','due',t->>'due','listName',t->>'listName') order by n)
    from jsonb_array_elements(doc->'tasks') with ordinality x(t,n)
    where t->'done'='false'::jsonb and shared ? (t->>'listName')),'[]'));
exception when data_exception then return null;
end $$;
revoke all on function hakeem_private.city_memory(text,jsonb) from public,anon,authenticated;
grant execute on function hakeem_private.city_memory(text,jsonb) to anon,authenticated;
create function public.hakeem_city(op text,p jsonb) returns jsonb
language sql security invoker set search_path='' as $$ select hakeem_private.city_memory(op,p) $$;
revoke all on function public.hakeem_city(text,jsonb) from public;
grant execute on function public.hakeem_city(text,jsonb) to anon,authenticated;

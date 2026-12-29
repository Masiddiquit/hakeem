-- Single-owner integration. No access to the private schema through PostgREST.
create schema hakeem_private;
revoke all on schema hakeem_private from public, anon, authenticated;
grant usage on schema hakeem_private to authenticated, anon;

create table hakeem_private.links (
  service text primary key check(service in ('hermes','mail')),
  digest bytea not null unique, created timestamptz default now(), seen timestamptz
);
create table hakeem_private.drafts (
  id uuid primary key default gen_random_uuid(), ref text unique not null,
  payload jsonb, state text not null default 'pending', created timestamptz default now()
);
create table hakeem_private.outbox (
  id text primary key, message text, state text not null default 'queued',
  created timestamptz default now(), changed timestamptz default now()
);
alter table hakeem_private.links enable row level security;
alter table hakeem_private.drafts enable row level security;
alter table hakeem_private.outbox enable row level security;
revoke all on all tables in schema hakeem_private from public,anon,authenticated;

create function hakeem_private.dispatch(op text, p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  who uuid := auth.uid();
  home uuid;
  service_name text;
  stamp_et timestamp := now() at time zone 'America/New_York';
  today date := stamp_et::date;
  target text;
  draft hakeem_private.drafts;
  letter hakeem_private.outbox;
  cred text;
  result jsonb;
  latest integer;
begin
  select uid into home from public.hakeem_owner where singleton;
  if home is null or op is null or p is null then return null; end if;
  if who = home then
    if op='list' then
      return jsonb_build_object(
        'links',coalesce((select jsonb_object_agg(service,jsonb_build_object('created',created,'seen',seen)) from hakeem_private.links),'{}'),
        'drafts',coalesce((select jsonb_agg(jsonb_build_object('id',id,'draft',payload) order by created,id)
          from hakeem_private.drafts where state='pending'),'[]'),
        'mail',coalesce((select jsonb_agg(to_jsonb(x)) from (select id,state,changed from hakeem_private.outbox order by changed desc limit 12) x),'[]'));
    elsif op in ('pair','revoke') and p->>'service' in ('hermes','mail') then
      if op='pair' then
        if p->>'digest' is null or p->>'digest' !~ '^[0-9a-f]{64}$' then return null; end if;
        insert into hakeem_private.links(service,digest) values (p->>'service',decode(p->>'digest','hex'))
          on conflict(service) do update set digest=excluded.digest,created=now(),seen=null;
      else
        delete from hakeem_private.links where service=p->>'service';
        if p->>'service'='mail' then
          delete from hakeem_private.outbox where state='queued';
        end if;
      end if;
      return '{"ok":true}';
    elsif op in ('discard','approve') then
      select * into draft from hakeem_private.drafts where id=(p->>'id')::uuid and state='pending' for update;
      if not found then return '{"conflict":true}'; end if;
      if op='approve' then
        target := p->>'target';
        if target is distinct from (case when draft.payload->>'kind'='task' then 'tasks' else draft.payload->>'date' end)
          or p->'body' is null then return null; end if;
        if target<>'tasks' then
          select revision into latest from public.hakeem_records where id='tasks' and owner_id=home for update;
          if coalesce(latest,0) is distinct from (p->>'settingsRevision')::int then return '{"conflict":true}'; end if;
        end if;
        if (p->>'revision')::int=0 then
          insert into public.hakeem_records(owner_id,id,body,revision) values(home,target,p->'body',1) on conflict do nothing;
        else
          update public.hakeem_records set body=p->'body',revision=revision+1
           where id=target and owner_id=home and revision=(p->>'revision')::int;
        end if;
        if not found then return '{"conflict":true}'; end if;
      end if;
      update hakeem_private.drafts set state=case when op='approve' then 'saved' else 'discarded' end,payload=null where id=draft.id;
      return '{"ok":true}';
    elsif op='queue' and length(p->>'message') between 1 and 60000 then
      perform 1 from hakeem_private.links where service='mail' and seen is not null for update;
      if not found then return null; end if;
      if coalesce((select revision from public.hakeem_records where id='tasks' and owner_id=home),0) is distinct from (p->>'settingsRevision')::int
        or not exists(select from public.hakeem_records where id=p->>'date' and owner_id=home and revision=(p->>'revision')::int and body->>'sleep'<>'') then
        return '{"conflict":true}';
      end if;
      insert into hakeem_private.outbox(id,message) values ('bedtime-'||(p->>'date'),p->>'message') on conflict do nothing;
      if not found then return '{"duplicate":true}'; end if;
      return '{"ok":true}';
    end if;
    return null;
  end if;

  -- Scoped key holders never enter the owner paths above. No account token is accepted.
  if who is not null then return null; end if;
  cred:=current_setting('request.headers',true)::jsonb->>'x-hakeem-key';
  if cred is null or cred !~ '^hk_[0-9a-f]{64}$' then return null; end if;
  select service into service_name from hakeem_private.links where digest=sha256(convert_to(cred,'UTF8')) for update;
  if not found then return null; end if;
  if op='check' then return to_jsonb(service_name); end if;
  update hakeem_private.links set seen=now() where service=service_name and (seen is null or seen<now()-interval '1 minute');
  if service_name='hermes' then
    if op='ping' then return '{"ok":true}'; end if;
    if op='recent' and (p->>'date')::date between today-6 and today then
      return coalesce((select jsonb_build_object('date',id,'wake',body->>'wake','sleep',body->>'sleep','status',body->>'status',
          'items',coalesce((select jsonb_agg(jsonb_build_object('id',x->>'id','name',x->>'name','start',x->>'start','end',x->>'end','type',x->>'type','state',x->>'state','resumedFrom',x->>'resumedFrom')) from jsonb_array_elements(body->'items') x),'[]'))
        from public.hakeem_records where owner_id=home and id=p->>'date'),'{"missing":true}');
    end if;
    if op='propose' and jsonb_typeof(p->'draft')='object' and octet_length(p::text)<=8192 and p->>'ref' ~ '^[a-zA-Z0-9_-]{6,96}$' then
      select * into draft from hakeem_private.drafts where ref=p->>'ref';
      if found then
        if draft.payload is not null and draft.payload<>p->'draft' then return '{"conflict":true}'; end if;
        return jsonb_build_object('id',draft.id,'state',draft.state);
      end if;
      if (select count(*) from hakeem_private.drafts where created>now()-interval '24 hours')>=500 or
        (select count(*) from hakeem_private.drafts where state='pending')>=80 then return '{"full":true}'; end if;
      insert into hakeem_private.drafts(ref,payload) values(p->>'ref',p->'draft') returning * into draft;
      return jsonb_build_object('id',draft.id,'state',draft.state);
    elsif op='receipt' then
      return (select jsonb_build_object('state',state) from hakeem_private.drafts where id=(p->>'id')::uuid);
    end if;
  elsif service_name='mail' then
    if op='ready' then return '{"ok":true}'; end if;
    if op='claim' then
      if stamp_et::time >= time '07:00' and stamp_et::time < time '12:00' then
        insert into hakeem_private.outbox(id) values ('morning-'||to_char(today,'YYYY-MM-DD')) on conflict do nothing;
      end if;
      select * into letter from hakeem_private.outbox where state='queued' order by created,id limit 1 for update;
      if not found then return '{"empty":true}'; end if;
      update hakeem_private.outbox set state='claimed',changed=now() where id=letter.id;
      if letter.message is not null then return jsonb_build_object('id',letter.id,'message',letter.message); end if;
      select coalesce(jsonb_agg(jsonb_build_object('name',t->>'name','due',t->>'due') order by t->>'due'),'[]')
        into result from public.hakeem_records r cross join lateral jsonb_array_elements(case when r.id='tasks' then coalesce(r.body->'tasks',r.body) else '[]'::jsonb end) t
        where owner_id=home and r.id='tasks' and t->>'done'='false' and t->>'due'<>'' and t->>'due'<=to_char(today,'YYYY-MM-DD');
      return jsonb_build_object('id',letter.id,'tasks',result,'yesterday',(
        select jsonb_build_object('date',id,'wake',body->>'wake','sleep',body->>'sleep','status',body->>'status',
          'items',coalesce((select jsonb_agg(jsonb_build_object('start',x->>'start','end',x->>'end','type',x->>'type','state',x->>'state')) from jsonb_array_elements(body->'items') x),'[]'))
        from public.hakeem_records where owner_id=home and id=to_char(today-1,'YYYY-MM-DD')));
    elsif op='sent' then
      update hakeem_private.outbox set state='submitted',message=null,changed=now() where id=p->>'id' and state='claimed';
      return jsonb_build_object('ok',found);
    end if;
  end if;
  return null;
end $$;
revoke all on function hakeem_private.dispatch(text,jsonb) from public,anon,authenticated;
grant execute on function hakeem_private.dispatch(text,jsonb) to authenticated,anon;
create function public.hakeem_bridge(op text,p jsonb) returns jsonb
language sql security invoker set search_path='' as $$ select hakeem_private.dispatch(op,p) $$;
revoke all on function public.hakeem_bridge(text,jsonb) from public;
grant execute on function public.hakeem_bridge(text,jsonb) to authenticated,anon;

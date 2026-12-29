-- Private, per-pairing permission. Existing keys and future replacements start in review mode.
alter table hakeem_private.links add column smart boolean not null default false;
-- The old Google script understands only morning and bedtime IDs.
alter table hakeem_private.links add column reports boolean not null default false;
create table hakeem_private.requested_reports (
  id uuid primary key default gen_random_uuid(), ref text unique not null,
  message text, fingerprint bytea not null, state text not null default 'queued',
  created timestamptz not null default now(), changed timestamptz not null default now()
);
alter table hakeem_private.requested_reports enable row level security;
revoke all on hakeem_private.requested_reports from public,anon,authenticated;
alter table hakeem_private.drafts add column fingerprint bytea;
create table hakeem_private.actions (
  receipt uuid primary key references hakeem_private.drafts(id),
  target text not null, revision integer not null, summary text not null,
  saved_at timestamptz not null default clock_timestamp(), undone_at timestamptz
);
create table hakeem_private.last_save (
  singleton boolean primary key default true check(singleton),
  receipt uuid not null references hakeem_private.actions(receipt),
  prior jsonb
);
alter table hakeem_private.actions enable row level security;
alter table hakeem_private.last_save enable row level security;
revoke all on hakeem_private.actions,hakeem_private.last_save from public,anon,authenticated;

-- Drop the single undo snapshot if the protected record changes elsewhere.
create function hakeem_private.invalidate_save() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  delete from hakeem_private.last_save s using hakeem_private.actions a
    where s.receipt=a.receipt and a.target=old.id;
  return null;
end $$;
revoke all on function hakeem_private.invalidate_save() from public,anon,authenticated;
create trigger invalidate_save after update or delete on public.hakeem_records
  for each row execute function hakeem_private.invalidate_save();

-- Interpret a narrow action, never a caller-supplied replacement document.
-- Unknown combinations, ambiguous matches and mismatched times require review.
create function hakeem_private.routine(x jsonb, rid text, doc jsonb, et timestamp)
returns jsonb language plpgsql set search_path='' as $$
declare
  k text:=x->>'kind'; t text:=x->>'type'; label text:=x->>'name';
  day_key text:=x->>'date'; a text:=x->>'start'; b text:=x->>'end';
  category text:=x->>'category'; day_start text; now_et text:=to_char(et,'YYYY-MM-DD"T"HH24:MI');
  list_name text:=x->>'listName'; due text;
  entries jsonb; entry jsonb; selected jsonb; row_id text; idx int; n int:=0;
  val text; timed timestamp; summary text;
begin
  if jsonb_typeof(x)<>'object' or exists(
      select from jsonb_each(x) f where jsonb_typeof(f.value)<>case when f.key in ('items','completeIds') then 'array' else 'string' end)
    or length(coalesce(x->>'notes',''))>1500 then return null; end if;
  if k='task' then
    if list_name is null or length(list_name)>80 or list_name<>btrim(list_name) then return null; end if;
    doc:=coalesce(doc,'{"tasks":[],"lists":[],"sharedTaskLists":[],"profile":""}');
    if jsonb_typeof(doc)='array' then doc:=jsonb_build_object('tasks',doc,'lists','[]'::jsonb,'sharedTaskLists','[]'::jsonb,'profile',''); end if;
    entries:=doc->'tasks';
    if jsonb_typeof(entries) is distinct from 'array' then return null; end if;
    if x ? 'completeIds' then
      if x-array['kind','listName','completeIds']<>'{}' or not coalesce((doc->'sharedTaskLists') ? list_name,false)
         or jsonb_array_length(x->'completeIds') not between 1 and 20 then return null; end if;
      for row_id in select jsonb_array_elements_text(x->'completeIds') loop
        select (i-1)::int,v into idx,entry from jsonb_array_elements(entries) with ordinality e(v,i)
          where v->>'id'=row_id and v->>'listName'=list_name and v->'done'='false'::jsonb;
        if not found then return null; end if;
        entries:=jsonb_set(entries,array[idx::text],entry||jsonb_build_object('done',true,'completedOn',left(now_et,10)));
        n:=n+1;
      end loop;
      summary:='Completed '||n||' in '||list_name;
    else
      if x ? 'items' then
        if x-array['kind','listName','items']<>'{}' or list_name='' then return null; end if;
        selected:=x->'items';
      else
        if x-array['kind','listName','name','notes','due']<>'{}' then return null; end if;
        selected:=jsonb_build_array(x-array['kind','listName','notes']);
      end if;
      if jsonb_array_length(selected) not between 1 and 20 then return null; end if;
      for entry in select jsonb_array_elements(selected) loop
        label:=entry->>'name'; due:=entry->>'due';
        if jsonb_typeof(entry->'name') is distinct from 'string' or jsonb_typeof(entry->'due') is distinct from 'string'
           or entry-array['name','due']<>'{}' or label!~'[^[:space:]]' or length(label)>160 or
           (due<>'' and (due!~'^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or to_char(due::date,'YYYY-MM-DD')<>due)) then return null; end if;
        row_id:=case when x ? 'items' then rid||'-'||n else rid end;
        if exists(select from jsonb_array_elements(entries) r where r->>'id'=row_id or
          (lower(btrim(r->>'name'))=lower(btrim(label)) and r->>'due'=due and coalesce(r->>'listName','')=list_name and r->>'done'='false'))
          then return null; end if;
        entries:=entries||jsonb_build_object('name',btrim(label),'due',due,'listName',list_name,
          'id',row_id,'notes',coalesce(x->>'notes',''),'done',false);
        n:=n+1;
      end loop;
      summary:=case when n=1 then 'Added task · '||label else 'Added '||n||' tasks' end||
        case when list_name='' then '' else ' · '||list_name end;
    end if;
    return jsonb_build_object('body',doc||jsonb_build_object('tasks',entries),'summary',summary);
  end if;
  if day_key is null or day_key!~'^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or day_key::date not between et::date-6 and et::date
    or day_key<>to_char(day_key::date,'YYYY-MM-DD') then return null; end if;
  doc:=coalesce(doc,jsonb_build_object('date',day_key,'wake','','sleep','','status','Working','items','[]'::jsonb));
  day_start:=coalesce(nullif(doc->>'wake',''),day_key||'T00:00');
  entries:=doc->'items';
  if doc->>'date' is distinct from day_key or doc->>'sleep' is distinct from '' or jsonb_typeof(entries) is distinct from 'array'
    then return null; end if;
  foreach val in array array[a,b] loop
    if coalesce(val,'')='' then continue; end if;
    if val!~'^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}$' or val<day_start or val>now_et then return null; end if;
    timed:=val::timestamp;
    if to_char(timed,'YYYY-MM-DD"T"HH24:MI')<>val or
       ((timed at time zone 'America/New_York') at time zone 'America/New_York')<>timed or
       (((timed at time zone 'America/New_York')-interval '1 hour') at time zone 'America/New_York')=timed
       then return null; end if;
  end loop;
  if k='activity' then
    if x-array['kind','date','name','type','category','start','end','state','notes']<>'{}'
      or coalesce(a,'')='' or b is null or (b<>'' and b<=a)
      or coalesce(label,'')!~'[^[:space:]]' or length(label)>160
      or coalesce(t,'') not in ('Work','Personal','Break','Delivery','Travel')
      or coalesce(category,'') not in ('Operations','Admin','Marketing','Personal','Break','Travel','Delivery')
      or x->>'state' is distinct from (case when b='' then 'In Progress' else 'Completed' end)
      then return null; end if;
    if exists(select from jsonb_array_elements(entries) r where r->>'id'=rid or
      (r->>'type'=t and (r->>'start'=a or (t in ('Travel','Delivery') and r->>'start'<>'' and
      (b='' or r->>'start'<b) and (coalesce(r->>'end','')='' or r->>'end'>a)))))
      then return null; end if;
    entries:=entries||((x-array['kind','date'])||jsonb_build_object('id',rid,'notes',coalesce(x->>'notes','')));
    summary:=t||' · '||label||' · '||a||case when b='' then ' – running' else ' – '||b end;
  elsif k='wake' then
    if x-array['kind','date','start']<>'{}' or coalesce(a,'')='' or left(a,10)<>day_key or doc->>'wake'<>''
      or exists(select from jsonb_array_elements(entries) r where r->>'start'<>'' and r->>'start'<a) then return null; end if;
    doc:=doc||jsonb_build_object('wake',a); summary:='Wake · '||a;
  elsif k='sleep' then
    if x-array['kind','date','end']<>'{}' or coalesce(b,'')='' or doc->>'wake'='' or b<=day_start
      or exists(select from jsonb_array_elements(entries) r where r->>'start'>=b or r->>'end'>b) then return null; end if;
    select coalesce(jsonb_agg(case when v->>'start'<>'' and coalesce(v->>'end','')='' and coalesce(v->>'state','In Progress')='In Progress'
      then (v-'statusId')||jsonb_build_object('end',b,'state','Completed') else v end order by i),'[]')
      into entries from jsonb_array_elements(entries) with ordinality e(v,i);
    doc:=doc||jsonb_build_object('sleep',b); summary:='Bedtime · '||b;
  elsif k in ('hold','finish','resume') then
    select (i-1)::int,v into idx,entry from jsonb_array_elements(entries) with ordinality e(v,i) where v->>'id'=x->>'target';
    if not found or coalesce(entry->>'start','')='' or entry ? 'statusId' then return null; end if;
    if k='resume' then
      if x-array['kind','date','target','start']<>'{}' or coalesce(a,'')='' or entry->>'state' is distinct from 'On Hold'
        or coalesce(entry->>'end','')='' or a<entry->>'end'
        or exists(select from jsonb_array_elements(entries) r where r->>'resumedFrom'=x->>'target') then return null; end if;
      entries:=entries||(entry||jsonb_build_object('id',rid,'start',a,'end','','state','In Progress','resumedFrom',x->>'target'));
    else
      if x-array['kind','date','target','end']<>'{}' or coalesce(b,'')='' or b<=entry->>'start'
         or coalesce(entry->>'end','')<>'' or coalesce(entry->>'state','In Progress')<>'In Progress' then return null; end if;
      entries:=jsonb_set(entries,array[idx::text],entry||jsonb_build_object('end',b,'state',case when k='hold' then 'On Hold' else 'Completed' end));
    end if;
    summary:=initcap(k)||' · '||(entry->>'name')||' · '||coalesce(a,b);
  else return null; end if;
  return jsonb_build_object('body',doc||jsonb_build_object('items',entries),'summary',summary);
exception when data_exception then return null;
end $$;
revoke all on function hakeem_private.routine(jsonb,text,jsonb,timestamp) from public,anon,authenticated;

-- Keep the existing read projections and owner-only review path. Only the
-- wrapper can reach the original dispatcher after this migration.
alter function hakeem_private.dispatch(text,jsonb) rename to review_dispatch;
revoke all on function hakeem_private.review_dispatch(text,jsonb) from public,anon,authenticated;
create function hakeem_private.dispatch(op text,p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  home uuid; who uuid:=auth.uid(); is_owner boolean; service_name text; enabled boolean;
  et timestamp:=now() at time zone 'America/New_York';
  data jsonb; x jsonb:=p->'draft'; k text:=x->>'kind'; target_id text;
  prior_doc jsonb; current_rev integer; plan jsonb; receipt_id uuid; ref_key text:=p->>'ref';
  report_row hakeem_private.requested_reports;
  previous hakeem_private.drafts; action_row hakeem_private.actions; fingerprint_now bytea;
begin
  select uid into home from public.hakeem_owner where singleton;
  if home is null or op is null or p is null then return null; end if;
  is_owner:=coalesce(who=home,false);
  if is_owner then
    if op='smart' and jsonb_typeof(p->'enabled')='boolean' then
      update hakeem_private.links set smart=(p->>'enabled')::boolean where service='hermes'
        and created=(p->>'paired')::timestamptz;
      if not found then return '{"conflict":true}'; end if;
      if p->>'enabled'='false' then
        update hakeem_private.requested_reports set state='cancelled',message=null,changed=now() where state='queued';
      end if;
      return '{"ok":true}';
    elsif op='undo' then
      select * into action_row from hakeem_private.actions where receipt=(p->>'id')::uuid and undone_at is null;
      if not found then return '{"conflict":true}'; end if;
      perform 1 from public.hakeem_records where owner_id=home and id=action_row.target and revision=action_row.revision for update;
      if not found then return '{"conflict":true}'; end if;
      select prior into prior_doc from hakeem_private.last_save where receipt=action_row.receipt for update;
      if not found then return '{"conflict":true}'; end if;
      if prior_doc is null then
        delete from public.hakeem_records where owner_id=home and id=action_row.target;
      else
        update public.hakeem_records set body=prior_doc,revision=revision+1 where owner_id=home and id=action_row.target;
      end if;
      update hakeem_private.actions set undone_at=clock_timestamp() where receipt=action_row.receipt;
      update hakeem_private.drafts set state='undone' where id=action_row.receipt;
      return '{"ok":true}';
    end if;
    data:=hakeem_private.review_dispatch(op,p);
    if op in ('pair','revoke') and data->>'ok'='true' then
      update hakeem_private.links set smart=false,reports=false where service=p->>'service';
      update hakeem_private.requested_reports set state='cancelled',message=null,changed=now() where state='queued';
    end if;
    if op='list' then
      return data||jsonb_build_object('reports',coalesce((select reports from hakeem_private.links where service='mail'),false),
        'requests',coalesce((select jsonb_agg(to_jsonb(m) order by m.changed desc) from
          (select 'report-'||id as id,state,changed from hakeem_private.requested_reports order by changed desc limit 12) m),'[]'),
        'smart',coalesce((select smart from hakeem_private.links where service='hermes'),false),
        'history',coalesce((select jsonb_agg(to_jsonb(h) order by h.saved_at desc) from (
          select a.receipt as id,a.summary,a.target,a.saved_at,a.undone_at,s.receipt is not null as undoable
          from hakeem_private.actions a left join hakeem_private.last_save s on a.receipt=s.receipt
          order by a.saved_at desc limit 12) h),'[]'));
    end if;
    return data;
  end if;
  if who is not null then return null; end if;
  service_name:=hakeem_private.review_dispatch('check','{}')#>>'{}';
  if service_name is null then return null; end if;
  if service_name='mail' and op in ('ready','claim') then
    update hakeem_private.links set reports=coalesce(p->'reports'='true'::jsonb,false) where service='mail'
      and reports is distinct from coalesce(p->'reports'='true'::jsonb,false);
    data:=hakeem_private.review_dispatch(op,p);
    if op='claim' and data->>'empty'='true' and p->'reports'='true'::jsonb then
      select * into report_row from hakeem_private.requested_reports where state='queued' order by created limit 1 for update;
      if found then
        update hakeem_private.requested_reports set state='claimed',changed=now() where id=report_row.id;
        return jsonb_build_object('id','report-'||report_row.id,'message',report_row.message);
      end if;
    end if;
    return data;
  elsif service_name='mail' and op='sent' and p->>'id' like 'report-%' then
    update hakeem_private.requested_reports set state='submitted',message=null,changed=now()
      where 'report-'||id=p->>'id' and state='claimed';
    return jsonb_build_object('ok',found);
  elsif service_name='hermes' and op='receipt' then
    select * into report_row from hakeem_private.requested_reports where id::text=p->>'id';
    if found then return jsonb_build_object('state',report_row.state); end if;
  elsif service_name='hermes' and op='email_report' then
    if coalesce(ref_key,'')!~'^[a-zA-Z0-9_-]{6,96}$' or jsonb_typeof(p->'message') is distinct from 'string'
       or length(btrim(p->>'message')) not between 1 and 12000 or p-array['message','ref']<>'{}' then return null; end if;
    fingerprint_now:=sha256(convert_to(p->>'message','UTF8'));
    select * into report_row from hakeem_private.requested_reports where ref=ref_key or
      (fingerprint=fingerprint_now and created>now()-interval '24 hours') order by (ref=ref_key) desc limit 1;
    if found then
      if report_row.fingerprint<>fingerprint_now then return '{"conflict":true}'; end if;
      return jsonb_build_object('id',report_row.id,'state',report_row.state);
    end if;
    if not exists(select from hakeem_private.links where service='hermes' and smart)
       or not exists(select from hakeem_private.links where service='mail' and reports and seen>now()-interval '30 minutes' for share)
       then return '{"unavailable":true}'; end if;
    if (select count(*) from hakeem_private.requested_reports where created>now()-interval '24 hours')>=20 then return '{"full":true}'; end if;
    insert into hakeem_private.requested_reports(ref,message,fingerprint)
      values(ref_key,p->>'message',fingerprint_now) returning * into report_row;
    return jsonb_build_object('id',report_row.id,'state',report_row.state);
  end if;
  if service_name<>'hermes' or op not in ('ping','recent','record','propose') then
    return hakeem_private.review_dispatch(op,p);
  end if;
  select smart into enabled from hakeem_private.links where service='hermes';
  if op='ping' then return hakeem_private.review_dispatch(op,p)||jsonb_build_object('smart',enabled,'reportReady',enabled and exists(select from hakeem_private.links where service='mail' and reports and seen>now()-interval '30 minutes')); end if;
  if op='recent' then
    perform 1 from public.hakeem_records where owner_id=home and id=p->>'date' for share;
    data:=hakeem_private.review_dispatch(op,p);
    if data is null then return null; end if;
    return data||jsonb_build_object('revision',case when data ? 'missing' then 0 else
      (select revision from public.hakeem_records where owner_id=home and id=p->>'date') end);
  end if;
  if jsonb_typeof(x) is distinct from 'object' or octet_length(p::text)>8192 or coalesce(ref_key,'')!~'^[a-zA-Z0-9_-]{6,96}$'
    then return null; end if;
  fingerprint_now:=sha256(convert_to(x::text,'UTF8'));
  select * into previous from hakeem_private.drafts where ref=ref_key;
  if found then
    if previous.fingerprint is distinct from fingerprint_now and previous.payload is distinct from x
      then return '{"conflict":true}'; end if;
    return jsonb_build_object('id',previous.id,'state',previous.state);
  end if;
  data:=hakeem_private.review_dispatch('propose',jsonb_build_object('ref',ref_key,'draft',x));
  if data->>'state' is distinct from 'pending' then return data; end if;
  receipt_id:=(data->>'id')::uuid;
  update hakeem_private.drafts set fingerprint=fingerprint_now where id=receipt_id;
  if op='propose' or not enabled then return data; end if;
  target_id:=case when k='task' then 'tasks' else x->>'date' end;
  if k<>'task' and (target_id is null or target_id!~'^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or
      target_id<to_char(et::date-6,'YYYY-MM-DD') or target_id>to_char(et,'YYYY-MM-DD')) then return data; end if;
  select body,revision into prior_doc,current_rev from public.hakeem_records where owner_id=home and id=target_id for update;
  current_rev:=coalesce(current_rev,0);
  if (k<>'task' or x ? 'completeIds') and (p->>'revision') is distinct from current_rev::text then
    return data||'{"review":"Refresh the record before reviewing this draft."}'::jsonb;
  end if;
  if k='wake' and exists(select from public.hakeem_records r cross join lateral jsonb_array_elements(r.body->'items') e
     where r.owner_id=home and r.id<target_id and e->>'start'<>'' and coalesce(e->>'end','')='' and coalesce(e->>'state','In Progress')='In Progress') then return data; end if;
  -- A trip logged against the previous waking date may still cover today.
  if k='activity' and x->>'type' in ('Travel','Delivery') and exists(
    select from public.hakeem_records r cross join lateral jsonb_array_elements(r.body->'items') e
    where r.owner_id=home and r.id<>target_id and r.id<>'tasks' and e->>'type'=x->>'type' and e->>'start'<>''
      and (e->>'start'<coalesce(nullif(x->>'end',''),to_char(et,'YYYY-MM-DD"T"HH24:MI')) or e->>'start'=x->>'start')
      and (e->>'end'>x->>'start' or (coalesce(e->>'end','')='' and coalesce(e->>'state','In Progress')='In Progress'))
  ) then return data; end if;
  if k='sleep' and exists(select from hakeem_private.drafts d where d.state='pending' and d.id<>receipt_id and d.payload->>'date'=target_id)
    then return data; end if;
  plan:=hakeem_private.routine(x,receipt_id::text,prior_doc,et);
  if plan is null or octet_length((plan->'body')::text)>300000 then return data; end if;
  if current_rev=0 then
    insert into public.hakeem_records(owner_id,id,body) values(home,target_id,plan->'body') on conflict do nothing;
  else
    update public.hakeem_records set body=plan->'body',revision=revision+1 where owner_id=home and id=target_id and revision=current_rev;
  end if;
  if not found then return data; end if;
  update hakeem_private.drafts set payload=null,state='saved' where id=receipt_id;
  insert into hakeem_private.actions(receipt,target,revision,summary) values(receipt_id,target_id,current_rev+1,plan->>'summary');
  delete from hakeem_private.actions where receipt in (select receipt from hakeem_private.actions order by saved_at desc offset 12)
    and receipt not in (select receipt from hakeem_private.last_save);
  insert into hakeem_private.last_save(singleton,receipt,prior) values(true,receipt_id,prior_doc)
    on conflict(singleton) do update set receipt=excluded.receipt,prior=excluded.prior;
  return jsonb_build_object('id',receipt_id,'state','saved','revision',current_rev+1);
end $$;
revoke all on function hakeem_private.dispatch(text,jsonb) from public,anon,authenticated;
grant execute on function hakeem_private.dispatch(text,jsonb) to anon,authenticated;
create or replace function public.hakeem_bridge(op text,p jsonb) returns jsonb
language sql security invoker set search_path='' as $$ select hakeem_private.dispatch(op,p) $$;
-- Exact opt-in list membership is stored on the owner's existing tasks record.
-- No notes, personal profile or unshared task names leave this projection.
create or replace function hakeem_private.read_lists(list_name text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  cred text := current_setting('request.headers',true)::jsonb->>'x-hakeem-key';
  saved jsonb; rev integer;
  visible jsonb;
begin
  if auth.uid() is not null or cred is null or cred !~ '^hk_[a-f0-9]{64}$' then return null; end if;
  perform 1 from hakeem_private.links where service='hermes'
    and digest=sha256(convert_to(cred,'UTF8')) for share;
  if not found then return null; end if;
  select r.body,r.revision into saved,rev from public.hakeem_records r join public.hakeem_owner o
    on r.owner_id=o.uid where r.id='tasks' and o.singleton;
  visible := coalesce(saved->'sharedTaskLists','[]'::jsonb);
  if coalesce(list_name,'')='' then return jsonb_build_object('sharedLists',visible); end if;
  if not (visible ? list_name) then return '{"unavailable":true}'; end if;
  return jsonb_build_object('revision',rev,'listName',list_name,'tasks',coalesce((
    select jsonb_agg(jsonb_build_object('id',t->>'id','name',t->>'name','due',t->>'due','done',t->'done') order by n)
    from jsonb_array_elements(saved->'tasks') with ordinality as a(t,n)
    where t->>'listName'=list_name),'[]'::jsonb));
end $$;

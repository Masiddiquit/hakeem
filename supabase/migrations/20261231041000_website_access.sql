-- Owner-delegated website data. No identity switching or service-role token.
alter table hakeem_private.links add column website_access boolean not null default false;
alter function hakeem_private.dispatch(text,jsonb) rename to before_website;
revoke all on function hakeem_private.before_website(text,jsonb) from public,anon,authenticated;
create function hakeem_private.dispatch(op text,p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  home uuid; result jsonb; scope_ok boolean; auto_ok boolean; rid text:=p->>'id';
  doc jsonb; prior_doc jsonb; rev integer; col text; entry jsonb:=p->'entry';
  idx integer; action text:=p->>'action'; receipt_id uuid; previous hakeem_private.drafts;
  fingerprint_now bytea; ref_key text:=p->>'ref'; ev hakeem_private.actions;
begin
  select uid into home from public.hakeem_owner where singleton;
  if home is null or op is null or p is null then return null; end if;
  if op='website_access' then
    if auth.uid() is distinct from home or jsonb_typeof(p->'enabled') is distinct from 'boolean' then return null; end if;
    update hakeem_private.links set website_access=(p->>'enabled')::boolean
      where service='hermes' and created=(p->>'paired')::timestamptz;
    if not found then return '{"conflict":true}'; end if;
    return '{"ok":true}';
  end if;
  if op not in ('website_read','website_write') then
    -- New list/task edits require both permissions for immediate execution.
    if op='record' and p#>>'{draft,kind}'='task' and p#>>'{draft,action}' is not null
       and p#>>'{draft,action}'<>'create_list' then
      if auth.uid() is not null or (hakeem_private.review_dispatch('check','{}')#>>'{}') is distinct from 'hermes' then return null; end if;
      if not exists(select from hakeem_private.links where service='hermes' and website_access) then op:='propose'; end if;
    end if;
    result:=hakeem_private.before_website(op,p);
    if result is null then return null; end if;
    if op='pair' and p->>'service'='hermes' and result->>'ok'='true' then
      update hakeem_private.links set website_access=false where service='hermes';
    end if;
    if op='list' or (op='ping' and result ? 'smart') then
      result:=result||jsonb_build_object('websiteAccess',exists(select from hakeem_private.links where service='hermes' and website_access));
    end if;
    return result;
  end if;
  -- check locks the matched pairing until commit, including during rotation.
  if auth.uid() is not null or (hakeem_private.review_dispatch('check','{}')#>>'{}') is distinct from 'hermes' then return null; end if;
  select website_access,smart into scope_ok,auto_ok from hakeem_private.links where service='hermes';
  if scope_ok is not true then return null; end if;
  if op='website_read' then
    if p->>'view'='assistant' then
      return jsonb_build_object(
        'pending',coalesce((select jsonb_agg(jsonb_build_object('id',id,'draft',payload) order by created) from hakeem_private.drafts where state='pending'),'[]'),
        'saves',coalesce((select jsonb_agg(jsonb_build_object('receipt',a.receipt,'action',a.summary,'target',a.target,'at',a.saved_at,'undone',a.undone_at,'lastSave',s.receipt is not null) order by a.saved_at desc)
          from hakeem_private.actions a left join hakeem_private.last_save s on a.receipt=s.receipt),'[]'),
        'messages',coalesce((select jsonb_agg(to_jsonb(m)) from (select id,state,changed from hakeem_private.outbox union all select 'report-'||id,state,changed from hakeem_private.requested_reports order by changed desc limit 24) m),'[]'),
        'checkIns',coalesce((select jsonb_agg(to_jsonb(c)) from (select city,reported_at from hakeem_private.city_events where owner_id=home order by id desc limit 20) c),'[]'));
    end if;
    if p->>'view'='dates' then
      return jsonb_build_object('dates',coalesce((select jsonb_agg(id order by id) from public.hakeem_records where owner_id=home and id<>'tasks'),'[]'));
    end if;
    if p->>'view'='days' then
      return jsonb_build_object('days',coalesce((select jsonb_agg(to_jsonb(t)) from
        (select id,revision,body from public.hakeem_records where owner_id=home and id<>'tasks' and id between p->>'from' and p->>'to' order by id limit 32) t),'[]'),
        'labels',coalesce((select body->'lists' from public.hakeem_records where owner_id=home and id='tasks'),'[]'));
    end if;
    if rid is null or rid!~'^(tasks|[0-9]{4}-[0-9]{2}-[0-9]{2})$' then return null; end if;
    select body,revision into doc,rev from public.hakeem_records where owner_id=home and id=rid;
    return jsonb_build_object('body',doc,'revision',coalesce(rev,0));
  end if;
  if auto_ok is not true then return '{"blocked":"Enable Smart approval on the website."}'; end if;
  if action='discard_draft' then
    update hakeem_private.drafts set state='discarded',payload=null where id=(p->>'target')::uuid and state='pending';
    if not found then return '{"conflict":true}'; end if;
    return '{"state":"discarded"}';
  elsif action='undo_save' then
    select * into ev from hakeem_private.actions where receipt=(p->>'target')::uuid and undone_at is null;
    if not found then return '{"conflict":true}'; end if;
    perform 1 from public.hakeem_records where owner_id=home and id=ev.target and revision=ev.revision for update;
    if not found then return '{"conflict":true}'; end if;
    select prior into prior_doc from hakeem_private.last_save where receipt=ev.receipt for update;
    if not found then return '{"conflict":true}'; end if;
    if prior_doc is null then delete from public.hakeem_records where owner_id=home and id=ev.target;
    else update public.hakeem_records set body=prior_doc,revision=revision+1 where owner_id=home and id=ev.target; end if;
    update hakeem_private.actions set undone_at=clock_timestamp() where receipt=ev.receipt;
    update hakeem_private.drafts set state='undone' where id=ev.receipt;
    return '{"state":"undone"}';
  end if;
  if action is null or rid is null or rid!~'^(tasks|[0-9]{4}-[0-9]{2}-[0-9]{2})$'
     or coalesce(ref_key,'')!~'^[a-zA-Z0-9_-]{6,96}$' or octet_length(p::text)>32000 then return null; end if;
  fingerprint_now:=sha256(convert_to(p::text,'UTF8'));
  select * into previous from hakeem_private.drafts where ref=ref_key;
  if found then
    if previous.fingerprint is distinct from fingerprint_now then return '{"conflict":true}'; end if;
    return jsonb_build_object('state',previous.state,'id',previous.id);
  end if;
  select body,revision into prior_doc,rev from public.hakeem_records where owner_id=home and id=rid for update;
  rev:=coalesce(rev,0);
  if rev::text is distinct from p->>'revision' then return '{"conflict":true}'; end if;
  if rid='tasks' then
    doc:=coalesce(prior_doc,'{"tasks":[],"lists":[],"profile":"","sharedTaskLists":[],"taskListNames":[]}');
    if jsonb_typeof(doc)='array' then doc:=jsonb_build_object('tasks',doc,'lists','[]'::jsonb,'profile',''); end if;
    if action='profile' and jsonb_typeof(entry)='string' and length(entry#>>'{}') between 1 and 60 then
      doc:=jsonb_set(doc,'{profile}',entry);
    elsif action in ('add_label','edit_label','delete_label') then col:='lists';
    elsif action in ('add_task','edit_task','delete_task') then col:='tasks';
    elsif action in ('rename_list','delete_list') then
      -- Rename even a list excluded from the limited connection. Never promote it.
      if not coalesce(doc->'taskListNames' ? (p->>'target'),false) and not exists(select from jsonb_array_elements(doc->'tasks') t where t->>'listName'=p->>'target') then return null; end if;
      result:=hakeem_private.routine(jsonb_strip_nulls(jsonb_build_object('kind','task','action',action,'listName',p->>'target','revision',rev,'destination',p->>'destination')),'website',doc,now() at time zone 'America/New_York');
      if result is null then return null; end if;
      doc:=result->'body';
    else return null; end if;
  else
    doc:=coalesce(prior_doc,jsonb_build_object('date',rid,'wake','','sleep','','status','Working','items','[]'::jsonb));
    if action='restore_day' and rev=0 and entry->>'date'=rid and jsonb_typeof(entry->'items')='array'
      and entry->>'status' in ('Working','Half day','Day off','Vacation') and jsonb_typeof(entry->'wake')='string' and jsonb_typeof(entry->'sleep')='string' then
      doc:=entry;
    elsif action='day_status' and entry#>>'{}' in ('Working','Half day','Day off','Vacation') then
      doc:=jsonb_set(doc,'{status}',entry);
    elsif action in ('correct_wake','correct_sleep') and jsonb_typeof(entry)='string'
      and coalesce(doc->>substr(action,9),'')<>'' and (entry#>>'{}'='' or entry#>>'{}'~'^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}$') then
      doc:=jsonb_set(doc,array[substr(action,9)],entry);
    elsif action in ('add_activity','edit_activity','delete_activity') then col:='items';
    else return null; end if;
  end if;
  if col is not null then
    if col='tasks' and doc->'taskListNames' is null then
      doc:=jsonb_set(doc,'{taskListNames}',coalesce((select jsonb_agg(distinct t->>'listName') from jsonb_array_elements(doc->'tasks') t where coalesce(t->>'listName','')<>''),'[]')||'[]'::jsonb);
    end if;
    if jsonb_typeof(doc->col) is distinct from 'array' then return null; end if;
    select (i-1)::int into idx from jsonb_array_elements(doc->col) with ordinality a(t,i) where t->>'id'=p->>'target';
    if action like 'delete_%' then
      if idx is null then return '{"conflict":true}'; end if;
      doc:=jsonb_set(doc,array[col],(doc->col)-idx);
    else
      if jsonb_typeof(entry) is distinct from 'object' or coalesce(entry->>'id','')!~'^[a-zA-Z0-9-]{1,60}$'
        or entry->>'id' is distinct from p->>'target' then return null; end if;
      if col='tasks' and (jsonb_typeof(entry->'done') is distinct from 'boolean' or coalesce(entry->>'name','')=''
        or (coalesce(entry->>'listName','')<>'' and not coalesce(doc->'taskListNames' ? (entry->>'listName'),false)
        and not exists(select from jsonb_array_elements(doc->'tasks') t where t->>'listName'=entry->>'listName'))) then return null; end if;
      if col='items' and (coalesce(entry->>'name','')='' or coalesce(entry->>'type','') not in ('Work','Personal','Break','Travel','Delivery')) then return null; end if;
      if col='lists' and (coalesce(entry->>'label','')='' or coalesce(entry->>'kind','') not in ('category','type','status')) then return null; end if;
      if action like 'add_%' and idx is null then doc:=jsonb_set(doc,array[col],(doc->col)||jsonb_build_array(entry));
      elsif action like 'edit_%' and idx is not null then doc:=jsonb_set(doc,array[col,idx::text],entry);
      else return '{"conflict":true}'; end if;
    end if;
  end if;
  if doc is null or doc=prior_doc or octet_length(doc::text)>300000 then return '{"conflict":true}'; end if;
  if (select count(*) from hakeem_private.drafts where created>now()-interval '24 hours')>=500 then return '{"full":true}'; end if;
  if rev=0 then
    insert into public.hakeem_records(owner_id,id,body) values(home,rid,doc) on conflict do nothing;
  else
    update public.hakeem_records set body=doc,revision=rev+1 where owner_id=home and id=rid;
  end if;
  if not found then return '{"conflict":true}'; end if;
  insert into hakeem_private.drafts(ref,fingerprint,state) values(ref_key,fingerprint_now,'saved') returning id into receipt_id;
  insert into hakeem_private.actions(receipt,target,revision,summary) values(receipt_id,rid,rev+1,replace(action,'_',' ')||' · '||left(coalesce(entry->>'name',entry->>'label',p->>'target',rid),160));
  insert into hakeem_private.last_save(singleton,receipt,prior) values(true,receipt_id,prior_doc)
    on conflict(singleton) do update set receipt=excluded.receipt,prior=excluded.prior;
  delete from hakeem_private.actions where receipt in (select receipt from hakeem_private.actions order by saved_at desc offset 12);
  return jsonb_build_object('id',receipt_id,'state','saved','revision',rev+1);
end $$;
revoke all on function hakeem_private.dispatch(text,jsonb) from public,anon,authenticated;
grant execute on function hakeem_private.dispatch(text,jsonb) to anon,authenticated;
create or replace function public.hakeem_bridge(op text,p jsonb) returns jsonb
language sql security invoker set search_path='' as $$ select hakeem_private.dispatch(op,p) $$;

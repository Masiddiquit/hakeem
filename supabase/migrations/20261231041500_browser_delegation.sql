-- One short-lived interactive browser per paired agent. Its HttpOnly
-- cookie is unrelated to the owner's login, and never appears in MCP.
alter table hakeem_private.links add column browser_digest bytea, add column browser_until timestamptz;
create function hakeem_private.reset_browser() returns trigger language plpgsql set search_path='' as $$
begin
  if new.digest is distinct from old.digest or not new.website_access or not new.smart then
    new.browser_digest:=null;
    new.browser_until:=null;
  end if;
  return new;
end $$;
revoke all on function hakeem_private.reset_browser() from public,anon,authenticated;
create trigger reset_browser before update on hakeem_private.links for each row execute function hakeem_private.reset_browser();

alter function hakeem_private.dispatch(text,jsonb) rename to before_browser;
revoke all on function hakeem_private.before_browser(text,jsonb) from public,anon,authenticated;
create function hakeem_private.dispatch(op text,p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  home uuid; cred text; data jsonb; target text; latest integer; draft hakeem_private.drafts;
  action_row hakeem_private.actions; prior_doc jsonb;
  ev hakeem_private.city_events; old_ev hakeem_private.city_events; place text:=p->>'city';
begin
  if op is null or p is null then return null; end if;
  if left(op,8)<>'browser_' then return hakeem_private.before_browser(op,p); end if;
  if auth.uid() is not null then return null; end if;
  select uid into home from public.hakeem_owner where singleton;
  if home is null then return null; end if;
  if op='browser_link' then
    if (hakeem_private.review_dispatch('check','{}')#>>'{}') is distinct from 'hermes'
       or coalesce(p->>'challenge','')!~'^[0-9a-f]{64}$' then return null; end if;
    update hakeem_private.links set browser_digest=decode(p->>'challenge','hex'),browser_until=clock_timestamp()+interval '15 minutes'
      where service='hermes' and website_access and smart;
    if not found then return null; end if;
    return '{"linked":true,"minutes":15}';
  end if;
  cred:=current_setting('request.headers',true)::jsonb->>'x-hakeem-browser';
  if cred is null or cred!~'^[a-f0-9]{64}$' then return null; end if;
  perform 1 from hakeem_private.links where service='hermes' and website_access and smart
    and browser_until>clock_timestamp() and browser_digest=sha256(convert_to(cred,'UTF8')) for update;
  if not found then return null; end if;
  op:=substr(op,9);
  if op='session' then return '{"signedIn":true}'; end if;
  if op='logout' then
    update hakeem_private.links set browser_digest=null,browser_until=null where service='hermes';
    return '{"ok":true}';
  end if;
  if op='page' then
    return coalesce((select jsonb_agg(to_jsonb(r)) from
      (select id,body,revision from public.hakeem_records where owner_id=home order by id limit 50 offset (p->>'offset')::int) r),'[]');
  end if;
  if op='save' then
    target:=p->>'id';
    if jsonb_typeof(p->'body') is distinct from 'object' or octet_length((p->'body')::text)>350000 then return null; end if;
    if target='tasks' then
      if jsonb_typeof(p#>'{body,tasks}') is distinct from 'array' then return null; end if;
    elsif target is distinct from p#>>'{body,date}' or jsonb_typeof(p#>'{body,items}') is distinct from 'array' then return null;
    end if;
    latest:=(p->>'revision')::integer;
    if latest=0 then
      insert into public.hakeem_records(owner_id,id,body) values(home,target,p->'body') on conflict do nothing;
    else
      update public.hakeem_records set body=p->'body',revision=revision+1 where owner_id=home and id=target and revision=latest;
    end if;
    if not found then return '{"conflict":true}'; end if;
    return jsonb_build_object('id',target,'revision',latest+1,'body',p->'body');
  end if;
  if op in ('city','check_in') then
    perform pg_advisory_xact_lock(hashtextextended('hakeem-city:'||home,0));
    select * into ev from hakeem_private.city_events where owner_id=home order by id desc limit 1;
    if op='check_in' then
      if coalesce(place,'') not in ('New York','Philadelphia') or coalesce(p->>'ref','')!~'^[a-zA-Z0-9_-]{6,96}$' then return null; end if;
      select * into old_ev from hakeem_private.city_events where owner_id=home and source='hermes' and ref=p->>'ref';
      if old_ev.id is not null then
        if old_ev.city<>place then return '{"conflict":true}'; end if;
      elsif (p->>'version') is distinct from coalesce(ev.id,0)::text then return '{"conflict":true}';
      else
        insert into hakeem_private.city_events(owner_id,city,reported_at,source,ref) values(home,place,clock_timestamp(),'hermes',p->>'ref') returning * into ev;
      end if;
    end if;
    return jsonb_build_object('state',case when op='city' then 'read' when old_ev.id is null then 'saved' else 'replayed' end,
      'city',ev.city,'confirmedAt',ev.reported_at,'version',coalesce(ev.id,0),
      'history',coalesce((select jsonb_agg(to_jsonb(h)) from (select city,reported_at as at,source from hakeem_private.city_events where owner_id=home order by id desc limit 20) h),'[]'));
  end if;
  -- The delegated session mirrors website review operations without assuming
  -- a Supabase identity. Key rotation resets all grants.
    if op='list' then
      data:=jsonb_build_object(
        'links',coalesce((select jsonb_object_agg(service,jsonb_build_object('created',created,'seen',seen)) from hakeem_private.links),'{}'),
        'drafts',coalesce((select jsonb_agg(jsonb_build_object('id',id,'draft',payload) order by created,id)
          from hakeem_private.drafts where state='pending'),'[]'),
        'mail',coalesce((select jsonb_agg(to_jsonb(x)) from (select id,state,changed from hakeem_private.outbox order by changed desc limit 12) x),'[]'));
      return data||jsonb_build_object('websiteAccess',true,'email',(select email from auth.users where id=home),'reports',coalesce((select reports from hakeem_private.links where service='mail'),false),
        'requests',coalesce((select jsonb_agg(to_jsonb(m) order by m.changed desc) from
          (select 'report-'||id as id,state,changed from hakeem_private.requested_reports order by changed desc limit 12) m),'[]'),
        'smart',coalesce((select smart from hakeem_private.links where service='hermes'),false),
        'history',coalesce((select jsonb_agg(to_jsonb(h) order by h.saved_at desc) from (
          select a.receipt as id,a.summary,a.target,a.saved_at,a.undone_at,s.receipt is not null as undoable
          from hakeem_private.actions a left join hakeem_private.last_save s on a.receipt=s.receipt
          order by a.saved_at desc limit 12) h),'[]'));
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
      update hakeem_private.links set smart=false,reports=false,website_access=false where service=p->>'service';
      update hakeem_private.requested_reports set state='cancelled',message=null,changed=now() where state='queued';
      delete from hakeem_private.outbox where auto_revision is not null and state='queued';
      return jsonb_build_object('ok',true,'email',(select email from auth.users where id=home));
    elsif op in ('website_access','smart') and p->'enabled'='false'::jsonb then
      -- A delegated session can relinquish access but cannot re-enable itself.
      update hakeem_private.links set website_access=website_access and op<>'website_access',
        smart=smart and op<>'smart' where service='hermes' and created=(p->>'paired')::timestamptz;
      if not found then return '{"conflict":true}'; end if;
      if op='smart' then
        update hakeem_private.requested_reports set state='cancelled',message=null,changed=now() where state='queued';
        delete from hakeem_private.outbox where auto_revision is not null and state='queued';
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
end $$;
revoke all on function hakeem_private.dispatch(text,jsonb) from public,anon,authenticated;
grant execute on function hakeem_private.dispatch(text,jsonb) to anon,authenticated;
create or replace function public.hakeem_bridge(op text,p jsonb) returns jsonb
language sql security invoker set search_path='' as $$ select hakeem_private.dispatch(op,p) $$;

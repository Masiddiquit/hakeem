-- Exact opt-in list membership is stored on the owner's existing tasks record.
-- No notes, personal profile or unshared task names leave this projection.
create function hakeem_private.read_lists(list_name text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  cred text := current_setting('request.headers',true)::jsonb->>'x-hakeem-key';
  saved jsonb;
  visible jsonb;
begin
  if auth.uid() is not null or cred is null or cred !~ '^hk_[a-f0-9]{64}$' then return null; end if;
  perform 1 from hakeem_private.links where service='hermes'
    and digest=sha256(convert_to(cred,'UTF8')) for share;
  if not found then return null; end if;
  select r.body into saved from public.hakeem_records r join public.hakeem_owner o
    on r.owner_id=o.uid where r.id='tasks' and o.singleton;
  visible := coalesce(saved->'sharedTaskLists','[]'::jsonb);
  if coalesce(list_name,'')='' then return jsonb_build_object('sharedLists',visible); end if;
  if not (visible ? list_name) then return '{"unavailable":true}'; end if;
  return jsonb_build_object('listName',list_name,'tasks',coalesce((
    select jsonb_agg(jsonb_build_object('id',t->>'id','name',t->>'name','due',t->>'due','done',t->'done') order by n)
    from jsonb_array_elements(saved->'tasks') with ordinality as a(t,n)
    where t->>'listName'=list_name),'[]'::jsonb));
end $$;
revoke all on function hakeem_private.read_lists(text) from public,anon,authenticated;
grant execute on function hakeem_private.read_lists(text) to anon;
create function public.hakeem_shared_tasks(list_name text) returns jsonb
language sql security invoker set search_path='' as $$select hakeem_private.read_lists(list_name)$$;
revoke all on function public.hakeem_shared_tasks(text) from public,authenticated;
grant execute on function public.hakeem_shared_tasks(text) to anon;

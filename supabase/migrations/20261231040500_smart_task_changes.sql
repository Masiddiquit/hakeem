-- Same authenticated, locked, idempotent Smart Approval path as task completion.
-- Exactly one shared list or one current member can change. A rejected
-- request stays in owner review. Keep the prior document for Undo.
alter function hakeem_private.routine(jsonb,text,jsonb,timestamp) rename to routine_with_lists;
create function hakeem_private.routine(x jsonb,rid text,doc jsonb,et timestamp)
returns jsonb language plpgsql set search_path='' as $$
declare
  op text:=x->>'action'; src text:=x->>'listName'; dest text:=x->>'destination';
  entries jsonb:=doc->'tasks'; visible jsonb:=doc->'sharedTaskLists';
  names jsonb; entry jsonb; idx int; summary text; due text:=x->>'due';
  allowed text[]:=array['kind','action','listName','revision'];
begin
  if x->>'kind' is distinct from 'task' or op is null or op='create_list' then
    return hakeem_private.routine_with_lists(x,rid,doc,et);
  end if;
  if jsonb_typeof(entries) is distinct from 'array' or (rid is distinct from 'website' and not coalesce(visible ? src,false))
    or jsonb_typeof(x->'revision') is distinct from 'number'
    or not exists(select from public.hakeem_records r join public.hakeem_owner o on o.uid=r.owner_id
      where o.singleton and r.id='tasks' and r.revision::text=x->>'revision' and r.body=doc)
    or exists(select from jsonb_each(x) f where f.key<>'revision' and jsonb_typeof(f.value)<>'string')
    then return null; end if;
  select coalesce(jsonb_agg(n order by i),'[]') into names from (
    select n,min(pos) i from jsonb_array_elements_text(coalesce(doc->'taskListNames','[]')||
       coalesce((select jsonb_agg(t->>'listName' order by j) from jsonb_array_elements(entries) with ordinality a(t,j)),'[]')||
       visible) with ordinality v(n,pos) where coalesce(n,'')<>'' group by n
  ) all_names;
  if op in ('rename_list','delete_list') then
    if op='rename_list' then
      allowed:=allowed||array['destination'];
      if dest is null or length(dest) not between 1 and 80 or dest=src or dest~'(^[[:space:]]|[[:space:]]$|[[:cntrl:]])'
        or exists(select from jsonb_array_elements_text(names) v(n) where n<>src and lower(n)=lower(dest))
        then return null; end if;
      summary:='Renamed list · '||src||' → '||dest;
    else
      dest:='';
      summary:='Removed list · '||src||' · Tasks kept unfiled';
    end if;
    select coalesce(jsonb_agg(case when n=src then dest else n end order by i),'[]') into names
      from jsonb_array_elements_text(names) with ordinality a(n,i) where n<>src or dest<>'';
    select coalesce(jsonb_agg(case when n=src then dest else n end order by i),'[]') into visible
      from jsonb_array_elements_text(visible) with ordinality a(n,i) where n<>src or dest<>'';
    select coalesce(jsonb_agg(case when t->>'listName'=src then t||jsonb_build_object('listName',dest) else t end order by i),'[]')
      into entries from jsonb_array_elements(entries) with ordinality a(t,i);
  else
    allowed:=allowed||array['target'];
    select t,(i-1)::int into entry,idx from jsonb_array_elements(entries) with ordinality a(t,i)
      where t->>'id'=x->>'target' and t->>'listName'=src;
    if not found then return null; end if;
    if op='delete_task' then
      entries:=entries-idx;
      summary:='Removed task · '||src||' · '||(entry->>'name');
    elsif op='reopen_task' then
      if entry->'done' is distinct from 'true'::jsonb then return null; end if;
      entry:=(entry-'completedOn')||jsonb_build_object('done',false);
      summary:='Reopened task · '||(entry->>'name');
    elsif op='move_task' then
      allowed:=allowed||array['destination'];
      if not coalesce(visible ? dest,false) or src=dest then return null; end if;
      entry:=entry||jsonb_build_object('listName',dest);
      summary:='Moved task · '||(entry->>'name')||' → '||dest;
    elsif op='edit_task' then
      allowed:=allowed||array['name','due'];
      if not (x ? 'name' or x ? 'due') or (x ? 'name' and (length(x->>'name')>200 or (x->>'name')!~'[^[:space:]]'))
        or (coalesce(due,'')<>'' and (due!~'^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or to_char(due::date,'YYYY-MM-DD')<>due)) then return null; end if;
      entry:=entry||jsonb_build_object('name',coalesce(x->>'name',entry->>'name'),'due',coalesce(due,entry->>'due'));
      summary:='Edited task · '||(entry->>'name');
    else return null; end if;
    if op<>'delete_task' then
      entries:=jsonb_set(entries,array[idx::text],entry);
    end if;
  end if;
  if x-allowed<>'{}'::jsonb then return null; end if;
  return jsonb_build_object('body',doc||jsonb_build_object('tasks',entries,'taskListNames',names,'sharedTaskLists',visible),'summary',summary);
exception when data_exception then return null;
end $$;
revoke all on function hakeem_private.routine(jsonb,text,jsonb,timestamp) from public,anon,authenticated;
revoke all on function hakeem_private.routine_with_lists(jsonb,text,jsonb,timestamp) from public,anon,authenticated;

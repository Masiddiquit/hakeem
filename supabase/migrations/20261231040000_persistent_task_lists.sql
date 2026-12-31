-- Keep prior smart validation for timers, task rows, revision checks and undo.
-- Only the private dispatcher calls this function. It already owns the row lock.
alter function hakeem_private.routine(jsonb,text,jsonb,timestamp) rename to routine_before_lists;
create function hakeem_private.routine(x jsonb,rid text,doc jsonb,et timestamp)
returns jsonb language plpgsql set search_path='' as $$
declare
  creating boolean := coalesce(x->>'action'='create_list',false);
  title text;
  names jsonb;
  visible jsonb;
  plan jsonb;
begin
  if x->>'kind' is distinct from 'task' then
    return hakeem_private.routine_before_lists(x,rid,doc,et);
  end if;
  doc:=coalesce(doc,'{"tasks":[],"lists":[],"sharedTaskLists":[],"profile":""}'::jsonb);
  if jsonb_typeof(doc)='array' then
    doc:=jsonb_build_object('tasks',doc,'lists','[]'::jsonb,'sharedTaskLists','[]'::jsonb,'profile','');
  end if;
  visible:=coalesce(doc->'sharedTaskLists','[]'::jsonb);
  -- Backfill old names lazily without changing the previous sharing choices.
  select coalesce(jsonb_agg(n order by first_seen),'[]') into names from (
    select n,min(pos) first_seen from jsonb_array_elements_text(
      coalesce(doc->'taskListNames','[]') ||
      coalesce((select jsonb_agg(t->>'listName' order by i)
                from jsonb_array_elements(doc->'tasks') with ordinality r(t,i)),'[]') ||
      visible) with ordinality v(n,pos)
    where coalesce(n,'')<>'' group by n
  ) old_lists;
  if creating then
    if x-array['kind','action','name']<>'{}'::jsonb or jsonb_typeof(x->'name') is distinct from 'string' then return null; end if;
    title:=x->>'name';
    plan:=jsonb_build_object('body',doc,'summary','Created shared list · '||title);
  else
    if x ? 'action' then return null; end if;
    plan:=hakeem_private.routine_before_lists(x,rid,doc,et);
    if plan is null then return null; end if;
    title:=x->>'listName';
    if coalesce(title,'')='' then return plan; end if;
  end if;
  if length(title) not between 1 and 80 or title~'(^[[:space:]]|[[:space:]]$|[[:cntrl:]])' then return null; end if;
  if names ? title then
    if creating or not (visible ? title) then return null; end if;
  else
    if exists(select from jsonb_array_elements_text(names) as v(n) where lower(n)=lower(title)) then return null; end if;
    names:=names||jsonb_build_array(title);
    visible:=visible||jsonb_build_array(title);
  end if;
  return jsonb_set(plan,'{body}',(plan->'body')||jsonb_build_object('taskListNames',names,'sharedTaskLists',visible));
end $$;
revoke all on function hakeem_private.routine(jsonb,text,jsonb,timestamp) from public,anon,authenticated;
revoke all on function hakeem_private.routine_before_lists(jsonb,text,jsonb,timestamp) from public,anon,authenticated;

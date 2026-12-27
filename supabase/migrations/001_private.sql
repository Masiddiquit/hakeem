-- Run once in a NEW Supabase project. Bind the only permitted user separately.
begin;
create table public.hakeem_owner (
  singleton boolean primary key default true check(singleton),
  uid uuid unique not null references auth.users(id)
);
alter table public.hakeem_owner enable row level security;
revoke all on public.hakeem_owner from public, anon, authenticated;
grant select on public.hakeem_owner to authenticated;
create policy own_identity on public.hakeem_owner for select to authenticated
 using (uid = (select auth.uid()));

create table public.hakeem_records (
  owner_id uuid not null default auth.uid() references public.hakeem_owner(uid),
  id text not null check (id ~ '^([0-9]{4}-[0-9]{2}-[0-9]{2}|tasks)$'),
  revision integer not null default 1 check (revision >= 1),
  body jsonb not null check (pg_column_size(body) <= 400000),
  primary key (owner_id, id)
);
alter table public.hakeem_records enable row level security;
revoke all on public.hakeem_records from public, anon, authenticated;
grant select, insert, update on public.hakeem_records to authenticated;
create policy only_owner on public.hakeem_records to authenticated
 using (owner_id=(select auth.uid()) and exists(select 1 from public.hakeem_owner where uid=(select auth.uid())))
 with check (owner_id=(select auth.uid()) and exists(select 1 from public.hakeem_owner where uid=(select auth.uid())));
commit;
